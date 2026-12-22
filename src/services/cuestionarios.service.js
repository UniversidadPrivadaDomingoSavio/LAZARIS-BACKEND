import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import {
  permisosPlantilla,
  comprobarAcceso,
  comprobarVisibilidad,
  transaccion,
} from "./plantillas.js";

const columnas = `c.id, c.id_instrumento_plantilla, c.nombre, c.instrucciones, i.id_creador, i.es_visible`;
async function cabecera(cliente, id, usuario, escritura = false) {
  const { rows } = await cliente.query(
    `SELECT ${columnas} FROM public.cuestionario_plantilla c
     JOIN public.instrumento_plantilla i ON i.id = c.id_instrumento_plantilla
     WHERE c.id = $1 ${escritura ? "FOR UPDATE OF c, i" : ""}`,
    [id],
  );
  comprobarAcceso(rows[0], usuario, escritura);
  return rows[0];
}
async function consultar(cliente, id, usuario) {
  const cuestionario = await cabecera(cliente, id, usuario);
  const preguntas = await cliente.query(
    `SELECT p.id, p.nombre, p.enunciado, p.orden, p.puntaje_maximo::float8 AS puntaje_maximo, t.codigo AS tipo
     FROM public.cuestionario_pregunta_plantilla p JOIN public.tipo_pregunta t ON t.id = p.id_tipo_pregunta
     WHERE p.id_cuestionario_plantilla = $1 ORDER BY p.orden`,
    [id],
  );
  const opciones = await cliente.query(
    `SELECT o.id, o.id_cuestionario_pregunta_plantilla AS id_pregunta, o.texto, o.orden, o.es_correcta, o.puntaje::float8 AS puntaje
     FROM public.cuestionario_opcion_plantilla o JOIN public.cuestionario_pregunta_plantilla p ON p.id = o.id_cuestionario_pregunta_plantilla
     WHERE p.id_cuestionario_plantilla = $1 ORDER BY p.orden, o.orden`,
    [id],
  );
  return {
    ...permisosPlantilla(cuestionario, usuario),
    preguntas: preguntas.rows.map((p) => ({
      ...p,
      opciones: opciones.rows
        .filter((o) => o.id_pregunta === p.id)
        .map(({ id_pregunta, ...o }) => o),
    })),
  };
}
export async function listarCuestionarios(usuario) {
  const { rows } = await pool.query(
    `SELECT ${columnas},
       (SELECT count(*)::integer FROM public.cuestionario_pregunta_plantilla p WHERE p.id_cuestionario_plantilla=c.id) AS cantidad_preguntas,
       (SELECT sum(p.puntaje_maximo)::float8 FROM public.cuestionario_pregunta_plantilla p WHERE p.id_cuestionario_plantilla=c.id) AS total_puntos
     FROM public.cuestionario_plantilla c
     JOIN public.instrumento_plantilla i ON i.id = c.id_instrumento_plantilla
     WHERE $1::boolean OR i.id_creador = $2 OR i.es_visible ORDER BY lower(c.nombre), c.id`,
    [usuario.es_administrador, usuario.id_persona],
  );
  return rows.map((c) => permisosPlantilla(c, usuario));
}
export async function obtenerCuestionario(id, usuario) {
  return consultar(pool, id, usuario);
}

function comprobarIds(datos, anterior) {
  const preguntas = new Map(
    anterior?.preguntas.map((p) => [
      p.id,
      new Set(p.opciones.map((o) => o.id)),
    ]) ?? [],
  );
  for (const p of datos.preguntas) {
    if (
      (p.id !== null && !preguntas.has(p.id)) ||
      p.opciones.some((o) => o.id !== null && !preguntas.get(p.id)?.has(o.id))
    )
      throw errorSolicitud(
        anterior ? 409 : 400,
        anterior
          ? "Las preguntas u opciones cambiaron o no pertenecen a este cuestionario. Vuelve a cargarlo antes de guardar."
          : "Un cuestionario nuevo no debe incluir IDs existentes.",
      );
  }
}
async function guardarPreguntas(cliente, id, datos) {
  const tipos = await cliente.query(
    "SELECT id, codigo FROM public.tipo_pregunta",
  );
  const catalogo = new Map(tipos.rows.map((t) => [t.codigo, t.id]));
  if (datos.preguntas.some((p) => !catalogo.has(p.tipo)))
    throw errorSolicitud(
      409,
      "Faltan tipos de pregunta en el catálogo. Ejecuta el script 06_cuestionario.sql.",
    );
  await cliente.query(
    `DELETE FROM public.cuestionario_pregunta_plantilla WHERE id_cuestionario_plantilla = $1 AND NOT (id = ANY($2::integer[]))`,
    [id, datos.preguntas.filter((p) => p.id !== null).map((p) => p.id)],
  );
  // Aparta las posiciones anteriores para reordenar sin romper los índices UNIQUE.
  await cliente.query(
    `UPDATE public.cuestionario_pregunta_plantilla SET orden = orden +
    (SELECT COALESCE(max(orden), 0) + $2 FROM public.cuestionario_pregunta_plantilla WHERE id_cuestionario_plantilla = $1)
    WHERE id_cuestionario_plantilla = $1`,
    [id, datos.preguntas.length],
  );
  for (const p of datos.preguntas) {
    let idPregunta = p.id;
    const valores = [
      catalogo.get(p.tipo),
      p.nombre,
      p.enunciado,
      p.orden,
      p.puntaje_maximo,
    ];
    if (idPregunta === null) {
      const { rows } = await cliente.query(
        `INSERT INTO public.cuestionario_pregunta_plantilla
        (id_tipo_pregunta, nombre, enunciado, orden, puntaje_maximo, id_cuestionario_plantilla)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [...valores, id],
      );
      idPregunta = rows[0].id;
    } else {
      await cliente.query(
        `UPDATE public.cuestionario_pregunta_plantilla
        SET id_tipo_pregunta=$1, nombre=$2, enunciado=$3, orden=$4, puntaje_maximo=$5
        WHERE id=$6 AND id_cuestionario_plantilla=$7`,
        [...valores, idPregunta, id],
      );
    }
    await cliente.query(
      `DELETE FROM public.cuestionario_opcion_plantilla WHERE id_cuestionario_pregunta_plantilla=$1 AND NOT (id = ANY($2::integer[]))`,
      [idPregunta, p.opciones.filter((o) => o.id !== null).map((o) => o.id)],
    );
    await cliente.query(
      `UPDATE public.cuestionario_opcion_plantilla SET orden = orden +
      (SELECT COALESCE(max(orden), 0) + $2 FROM public.cuestionario_opcion_plantilla WHERE id_cuestionario_pregunta_plantilla=$1)
      WHERE id_cuestionario_pregunta_plantilla=$1`,
      [idPregunta, p.opciones.length],
    );
    for (const o of p.opciones) {
      if (o.id === null) {
        await cliente.query(
          `INSERT INTO public.cuestionario_opcion_plantilla
          (id_cuestionario_pregunta_plantilla, texto, orden, es_correcta, puntaje) VALUES ($1, $2, $3, $4, $5)`,
          [idPregunta, o.texto, o.orden, o.es_correcta, o.puntaje],
        );
      } else {
        await cliente.query(
          `UPDATE public.cuestionario_opcion_plantilla SET texto=$1, orden=$2, es_correcta=$3, puntaje=$4
          WHERE id=$5 AND id_cuestionario_pregunta_plantilla=$6`,
          [o.texto, o.orden, o.es_correcta, o.puntaje, o.id, idPregunta],
        );
      }
    }
  }
}
export async function crearCuestionario(datos, usuario) {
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
      ["Cuestionario"],
    );
    if (!tipo.rows[0])
      throw errorSolicitud(
        409,
        "Falta registrar el tipo de instrumento «Cuestionario» en el catálogo.",
      );
    const instrumento = await cliente.query(
      `INSERT INTO public.instrumento_plantilla (id_tipo_instrumento, id_creador, es_visible) VALUES ($1, $2, $3) RETURNING id`,
      [tipo.rows[0].id, usuario.id_persona, visible],
    );
    const { rows } = await cliente.query(
      `INSERT INTO public.cuestionario_plantilla (id_instrumento_plantilla, nombre, instrucciones) VALUES ($1, $2, $3) RETURNING id`,
      [instrumento.rows[0].id, datos.nombre, datos.instrucciones],
    );
    await guardarPreguntas(cliente, rows[0].id, datos);
    return consultar(cliente, rows[0].id, usuario);
  });
}
export async function actualizarCuestionario(id, datos, usuario) {
  return transaccion(async (cliente) => {
    const anterior = await cabecera(cliente, id, usuario, true);
    const visible = comprobarVisibilidad(datos, usuario, anterior.es_visible);
    comprobarIds(datos, await consultar(cliente, id, usuario));
    await cliente.query(
      "UPDATE public.instrumento_plantilla SET es_visible=$1 WHERE id=$2",
      [visible, anterior.id_instrumento_plantilla],
    );
    await cliente.query(
      "UPDATE public.cuestionario_plantilla SET nombre=$1, instrucciones=$2 WHERE id=$3",
      [datos.nombre, datos.instrucciones, id],
    );
    await guardarPreguntas(cliente, id, datos);
    return consultar(cliente, id, usuario);
  });
}
export async function eliminarCuestionario(id, usuario) {
  return transaccion(async (cliente) => {
    const c = await cabecera(cliente, id, usuario, true);
    await cliente.query(
      "DELETE FROM public.instrumento_plantilla WHERE id=$1",
      [c.id_instrumento_plantilla],
    );
  });
}
