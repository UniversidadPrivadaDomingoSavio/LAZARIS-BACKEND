import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import {
  permisosPlantilla,
  comprobarAcceso,
  comprobarVisibilidad,
  transaccion,
} from "./plantillas.js";

const columnas = `r.id, r.id_instrumento_plantilla, r.nombre, i.id_creador, i.es_visible`;

async function cabecera(cliente, id, usuario, escritura = false) {
  const { rows } = await cliente.query(
    `SELECT ${columnas} FROM public.rubrica_plantilla r
     JOIN public.instrumento_plantilla i ON i.id = r.id_instrumento_plantilla
     WHERE r.id = $1 ${escritura ? "FOR UPDATE OF r, i" : ""}`,
    [id],
  );
  comprobarAcceso(rows[0], usuario, escritura);
  return rows[0];
}

async function consultar(cliente, id, usuario) {
  const rubrica = await cabecera(cliente, id, usuario);
  const niveles = await cliente.query(
    `SELECT id, encabezado, orden FROM public.rubrica_nivel_plantilla
     WHERE id_rubrica_plantilla = $1 ORDER BY orden`,
    [id],
  );
  const filas = await cliente.query(
    `SELECT id, encabezado, orden, puntaje_max::float8 AS puntaje_max FROM public.rubrica_fila_plantilla
     WHERE id_rubrica_plantilla = $1 ORDER BY orden`,
    [id],
  );
  const celdas = await cliente.query(
    `SELECT c.id, c.id_rubrica_fila_plantilla AS id_fila, c.id_rubrica_nivel_plantilla AS id_nivel,
       c.descripcion, c.puntaje::float8 AS puntaje
     FROM public.rubrica_celda_plantilla c
     JOIN public.rubrica_fila_plantilla f ON f.id = c.id_rubrica_fila_plantilla
     JOIN public.rubrica_nivel_plantilla n ON n.id = c.id_rubrica_nivel_plantilla
     WHERE f.id_rubrica_plantilla = $1 AND n.id_rubrica_plantilla = $1
     ORDER BY f.orden, n.orden`,
    [id],
  );
  return {
    ...permisosPlantilla(rubrica, usuario),
    niveles: niveles.rows,
    filas: filas.rows.map((fila) => ({
      ...fila,
      celdas: celdas.rows
        .filter((c) => c.id_fila === fila.id)
        .map(({ id_fila, ...celda }) => celda),
    })),
  };
}

export async function listarRubricas(usuario) {
  const { rows } = await pool.query(
    `SELECT ${columnas},
       (SELECT count(*)::integer FROM public.rubrica_fila_plantilla f WHERE f.id_rubrica_plantilla=r.id) AS cantidad_filas,
       (SELECT count(*)::integer FROM public.rubrica_nivel_plantilla n WHERE n.id_rubrica_plantilla=r.id) AS cantidad_niveles
     FROM public.rubrica_plantilla r
     JOIN public.instrumento_plantilla i ON i.id = r.id_instrumento_plantilla
     WHERE $1::boolean OR i.id_creador = $2 OR i.es_visible ORDER BY lower(r.nombre), r.id`,
    [usuario.es_administrador, usuario.id_persona],
  );
  return rows.map((r) => permisosPlantilla(r, usuario));
}

export async function obtenerRubrica(id, usuario) {
  return consultar(pool, id, usuario);
}

function comprobarIds(datos, anterior) {
  const niveles = new Set(anterior?.niveles.map((n) => n.id) ?? []);
  const filas = new Set(anterior?.filas.map((f) => f.id) ?? []);
  const celdas = new Map(
    anterior?.filas.flatMap((f) =>
      f.celdas.map((c) => [c.id, { fila: f.id, nivel: c.id_nivel }]),
    ) ?? [],
  );
  const fallo = () => {
    throw errorSolicitud(
      anterior ? 409 : 400,
      anterior
        ? "Los registros cambiaron o no pertenecen a esta rúbrica. Vuelve a cargarla antes de guardar."
        : "Una rúbrica nueva no debe incluir IDs existentes.",
    );
  };
  datos.niveles.forEach((n) => {
    if (n.id !== null && !niveles.has(n.id)) fallo();
  });
  datos.filas.forEach((f) => {
    if (f.id !== null && !filas.has(f.id)) fallo();
    f.celdas.forEach((c, ni) => {
      if (c.id === null) return;
      const existente = celdas.get(c.id);
      if (
        !existente ||
        existente.fila !== f.id ||
        existente.nivel !== datos.niveles[ni].id
      )
        fallo();
    });
  });
}

async function guardarMatriz(cliente, id, datos) {
  // Los nombres SQL son constantes internas, nunca valores proporcionados por el navegador.
  const guardarEje = async (tabla, elementos, esFila) => {
    const ids = elementos.filter((e) => e.id !== null).map((e) => e.id);
    await cliente.query(
      `DELETE FROM public.${tabla} WHERE id_rubrica_plantilla = $1 AND NOT (id = ANY($2::integer[]))`,
      [id, ids],
    );
    const anteriores = await cliente.query(
      `SELECT COALESCE(max(orden),0)::int AS maximo FROM public.${tabla} WHERE id_rubrica_plantilla = $1`,
      [id],
    );
    await cliente.query(
      `UPDATE public.${tabla} SET orden = orden + $1 WHERE id_rubrica_plantilla = $2`,
      [anteriores.rows[0].maximo + elementos.length, id],
    );
    const resultado = [];
    for (const elemento of elementos) {
      if (elemento.id === null) {
        const { rows } = await cliente.query(
          `INSERT INTO public.${tabla} (id_rubrica_plantilla, encabezado, orden${esFila ? ", puntaje_max" : ""})
           VALUES ($1, $2, $3${esFila ? ", $4" : ""}) RETURNING id`,
          [
            id,
            elemento.encabezado,
            elemento.orden,
            ...(esFila ? [elemento.puntaje_max] : []),
          ],
        );
        resultado.push(rows[0].id);
      } else {
        await cliente.query(
          `UPDATE public.${tabla} SET encabezado = $1, orden = $2${esFila ? ", puntaje_max = $5" : ""}
           WHERE id = $3 AND id_rubrica_plantilla = $4`,
          [
            elemento.encabezado,
            elemento.orden,
            elemento.id,
            id,
            ...(esFila ? [elemento.puntaje_max] : []),
          ],
        );
        resultado.push(elemento.id);
      }
    }
    return resultado;
  };
  const niveles = await guardarEje(
    "rubrica_nivel_plantilla",
    datos.niveles,
    false,
  );
  const filas = await guardarEje("rubrica_fila_plantilla", datos.filas, true);
  for (let fi = 0; fi < filas.length; fi++) {
    for (let ni = 0; ni < niveles.length; ni++) {
      const celda = datos.filas[fi].celdas[ni];
      // La pareja fila/nivel conserva el ID de la celda aun al reordenar ambos ejes.
      await cliente.query(
        `INSERT INTO public.rubrica_celda_plantilla (id_rubrica_fila_plantilla, id_rubrica_nivel_plantilla, descripcion, puntaje)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id_rubrica_fila_plantilla, id_rubrica_nivel_plantilla)
         DO UPDATE SET descripcion = EXCLUDED.descripcion, puntaje = EXCLUDED.puntaje`,
        [filas[fi], niveles[ni], celda.descripcion, celda.puntaje],
      );
    }
  }
}

export async function crearRubrica(datos, usuario) {
  if (!usuario.id_persona)
    throw errorSolicitud(
      409,
      "Tu cuenta todavía no tiene una persona vinculada. Completa el vínculo antes de crear plantillas.",
    );
  const visible = comprobarVisibilidad(datos, usuario);
  comprobarIds(datos);
  return transaccion(async (cliente) => {
    const tipo = await cliente.query(
      "SELECT id FROM public.tipo_instrumento WHERE nombre = $1",
      ["Rúbrica"],
    );
    if (!tipo.rows[0])
      throw errorSolicitud(
        409,
        "Falta registrar el tipo de instrumento «Rúbrica» en el catálogo.",
      );
    const instrumento = await cliente.query(
      `INSERT INTO public.instrumento_plantilla (id_tipo_instrumento, id_creador, es_visible) VALUES ($1, $2, $3) RETURNING id`,
      [tipo.rows[0].id, usuario.id_persona, visible],
    );
    const { rows } = await cliente.query(
      `INSERT INTO public.rubrica_plantilla (id_instrumento_plantilla, nombre) VALUES ($1, $2) RETURNING id`,
      [instrumento.rows[0].id, datos.nombre],
    );
    await guardarMatriz(cliente, rows[0].id, datos);
    return consultar(cliente, rows[0].id, usuario);
  });
}

export async function actualizarRubrica(id, datos, usuario) {
  return transaccion(async (cliente) => {
    const anterior = await cabecera(cliente, id, usuario, true);
    const visible = comprobarVisibilidad(datos, usuario, anterior.es_visible);
    comprobarIds(datos, await consultar(cliente, id, usuario));
    await cliente.query(
      "UPDATE public.instrumento_plantilla SET es_visible = $1 WHERE id = $2",
      [visible, anterior.id_instrumento_plantilla],
    );
    await cliente.query(
      "UPDATE public.rubrica_plantilla SET nombre = $1 WHERE id = $2",
      [datos.nombre, id],
    );
    await guardarMatriz(cliente, id, datos);
    return consultar(cliente, id, usuario);
  });
}

export async function eliminarRubrica(id, usuario) {
  return transaccion(async (cliente) => {
    const rubrica = await cabecera(cliente, id, usuario, true);
    await cliente.query(
      "DELETE FROM public.instrumento_plantilla WHERE id = $1",
      [rubrica.id_instrumento_plantilla],
    );
  });
}
