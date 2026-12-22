import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import {
  permisosPlantilla,
  comprobarAcceso,
  comprobarVisibilidad,
  transaccion,
} from "./plantillas.js";

const columnasEscala = `e.id, e.id_instrumento_plantilla, e.nombre, e.indicador,
  i.id_creador, i.es_visible`;

async function consultarEscala(cliente, id, usuario) {
  const resultado = await cliente.query(
    `SELECT ${columnasEscala}
     FROM public.escala_simple_plantilla e
     JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
     WHERE e.id = $1`,
    [id],
  );
  const escala = resultado.rows[0];
  comprobarAcceso(escala, usuario);
  const opciones = await cliente.query(
    `SELECT id, etiqueta, orden, puntaje::float8 AS puntaje
     FROM public.escala_simple_opcion_plantilla
     WHERE id_escala_simple_plantilla = $1 ORDER BY orden`,
    [id],
  );
  return { ...permisosPlantilla(escala, usuario), opciones: opciones.rows };
}

export async function listarEscalas(usuario) {
  const resultado = await pool.query(
    `SELECT ${columnasEscala},
       (SELECT count(*)::integer FROM public.escala_simple_opcion_plantilla o WHERE o.id_escala_simple_plantilla=e.id) AS cantidad_opciones,
       (SELECT CASE WHEN o.puntaje>0 THEN 'Descendente' ELSE 'Ascendente' END
          FROM public.escala_simple_opcion_plantilla o WHERE o.id_escala_simple_plantilla=e.id ORDER BY o.orden LIMIT 1) AS valoracion
     FROM public.escala_simple_plantilla e
     JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
     WHERE $1::boolean OR i.id_creador = $2 OR i.es_visible
     ORDER BY lower(e.nombre), e.id`,
    [usuario.es_administrador, usuario.id_persona],
  );
  return resultado.rows.map((escala) => permisosPlantilla(escala, usuario));
}

export async function obtenerEscala(id, usuario) {
  return consultarEscala(pool, id, usuario);
}

async function insertarOpcion(cliente, idEscala, opcion) {
  await cliente.query(
    `INSERT INTO public.escala_simple_opcion_plantilla
      (id_escala_simple_plantilla, etiqueta, orden, puntaje)
     VALUES ($1, $2, $3, $4)`,
    [idEscala, opcion.etiqueta, opcion.orden, opcion.puntaje],
  );
}

export async function crearEscala(datos, usuario) {
  if (!usuario.id_persona) {
    throw errorSolicitud(
      409,
      "Tu cuenta todavía no tiene una persona vinculada. Completa el vínculo antes de crear plantillas.",
    );
  }
  const visible = comprobarVisibilidad(datos, usuario);
  if (datos.opciones.some((opcion) => opcion.id !== null)) {
    throw errorSolicitud(
      400,
      "Las opciones de una escala nueva no deben incluir IDs existentes.",
    );
  }

  return transaccion(async (cliente) => {
    const tipo = await cliente.query(
      "SELECT id FROM public.tipo_instrumento WHERE nombre = $1",
      ["Escala simple"],
    );
    if (!tipo.rows[0]) {
      throw errorSolicitud(
        409,
        "Falta registrar el tipo de instrumento «Escala simple» en el catálogo.",
      );
    }
    const instrumento = await cliente.query(
      `INSERT INTO public.instrumento_plantilla (id_tipo_instrumento, id_creador, es_visible)
       VALUES ($1, $2, $3) RETURNING id`,
      [tipo.rows[0].id, usuario.id_persona, visible],
    );
    const resultado = await cliente.query(
      `INSERT INTO public.escala_simple_plantilla (id_instrumento_plantilla, nombre, indicador)
       VALUES ($1, $2, $3) RETURNING id`,
      [instrumento.rows[0].id, datos.nombre, datos.indicador],
    );
    const id = resultado.rows[0].id;
    for (const opcion of datos.opciones)
      await insertarOpcion(cliente, id, opcion);
    return consultarEscala(cliente, id, usuario);
  });
}

export async function actualizarEscala(id, datos, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasEscala}
       FROM public.escala_simple_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const anterior = resultado.rows[0];
    comprobarAcceso(anterior, usuario, true);
    const visible = comprobarVisibilidad(datos, usuario, anterior.es_visible);
    const existentes = await cliente.query(
      `SELECT id, orden FROM public.escala_simple_opcion_plantilla
       WHERE id_escala_simple_plantilla = $1`,
      [id],
    );
    const idsExistentes = new Set(existentes.rows.map((opcion) => opcion.id));
    const idsConservados = datos.opciones
      .filter((opcion) => opcion.id !== null)
      .map((opcion) => opcion.id);
    if (idsConservados.some((opcionId) => !idsExistentes.has(opcionId))) {
      throw errorSolicitud(
        409,
        "Las opciones cambiaron o no pertenecen a esta escala. Vuelve a cargarla antes de guardar.",
      );
    }

    await cliente.query(
      "UPDATE public.instrumento_plantilla SET es_visible = $1 WHERE id = $2",
      [visible, anterior.id_instrumento_plantilla],
    );
    await cliente.query(
      "UPDATE public.escala_simple_plantilla SET nombre = $1, indicador = $2 WHERE id = $3",
      [datos.nombre, datos.indicador, id],
    );
    await cliente.query(
      `DELETE FROM public.escala_simple_opcion_plantilla
       WHERE id_escala_simple_plantilla = $1 AND NOT (id = ANY($2::integer[]))`,
      [id, idsConservados],
    );

    // Reservamos posiciones temporales positivas para no chocar con UNIQUE(escala, orden).
    // Se conservan los IDs de las opciones existentes, incluso al arrastrarlas.
    const desplazamiento =
      Math.max(0, ...existentes.rows.map((opcion) => opcion.orden)) +
      datos.opciones.length;
    await cliente.query(
      `UPDATE public.escala_simple_opcion_plantilla SET orden = orden + $1
       WHERE id_escala_simple_plantilla = $2`,
      [desplazamiento, id],
    );
    for (const opcion of datos.opciones) {
      if (opcion.id === null) {
        await insertarOpcion(cliente, id, opcion);
      } else {
        await cliente.query(
          `UPDATE public.escala_simple_opcion_plantilla SET etiqueta = $1, orden = $2, puntaje = $3
           WHERE id = $4 AND id_escala_simple_plantilla = $5`,
          [opcion.etiqueta, opcion.orden, opcion.puntaje, opcion.id, id],
        );
      }
    }
    return consultarEscala(cliente, id, usuario);
  });
}

export async function eliminarEscala(id, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasEscala}
       FROM public.escala_simple_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const escala = resultado.rows[0];
    comprobarAcceso(escala, usuario, true);
    // Las FK ON DELETE CASCADE eliminan la escala y sus opciones.
    await cliente.query(
      "DELETE FROM public.instrumento_plantilla WHERE id = $1",
      [escala.id_instrumento_plantilla],
    );
  });
}
