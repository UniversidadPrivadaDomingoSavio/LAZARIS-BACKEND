import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import {
  permisosPlantilla,
  comprobarAcceso,
  comprobarVisibilidad,
  transaccion,
} from "./plantillas.js";

const columnasEscala = `e.id, e.id_instrumento_plantilla, e.nombre,
  i.id_creador, i.es_visible`;

async function consultarEscala(cliente, id, usuario) {
  const resultado = await cliente.query(
    `SELECT ${columnasEscala}
     FROM public.escala_compuesta_plantilla e
     JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
     WHERE e.id = $1`,
    [id],
  );
  const escala = resultado.rows[0];
  comprobarAcceso(escala, usuario);
  const items = await cliente.query(
    `SELECT id, indicador, orden FROM public.escala_compuesta_item_plantilla
     WHERE id_escala_compuesta_plantilla = $1 ORDER BY orden`,
    [id],
  );
  const opciones = await cliente.query(
    `SELECT id, etiqueta, orden, puntaje::float8 AS puntaje
     FROM public.escala_compuesta_opcion_plantilla
     WHERE id_escala_compuesta_plantilla = $1 ORDER BY orden`,
    [id],
  );
  return {
    ...permisosPlantilla(escala, usuario),
    items: items.rows,
    opciones: opciones.rows,
  };
}

export async function listarEscalas(usuario) {
  const resultado = await pool.query(
    `SELECT ${columnasEscala},
       (SELECT count(*)::integer FROM public.escala_compuesta_item_plantilla x WHERE x.id_escala_compuesta_plantilla=e.id) AS cantidad_items,
       (SELECT count(*)::integer FROM public.escala_compuesta_opcion_plantilla o WHERE o.id_escala_compuesta_plantilla=e.id) AS cantidad_opciones
     FROM public.escala_compuesta_plantilla e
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

async function insertarItem(cliente, idEscala, item) {
  await cliente.query(
    `INSERT INTO public.escala_compuesta_item_plantilla
     (id_escala_compuesta_plantilla, indicador, orden) VALUES ($1, $2, $3)`,
    [idEscala, item.indicador, item.orden],
  );
}

async function insertarOpcion(cliente, idEscala, opcion) {
  await cliente.query(
    `INSERT INTO public.escala_compuesta_opcion_plantilla
     (id_escala_compuesta_plantilla, etiqueta, orden, puntaje) VALUES ($1, $2, $3, $4)`,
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
  if (
    [...datos.items, ...datos.opciones].some((elemento) => elemento.id !== null)
  ) {
    throw errorSolicitud(
      400,
      "Los ítems y las opciones de una escala nueva no deben incluir IDs existentes.",
    );
  }
  return transaccion(async (cliente) => {
    const tipo = await cliente.query(
      "SELECT id FROM public.tipo_instrumento WHERE nombre = $1",
      ["Escala compuesta"],
    );
    if (!tipo.rows[0]) {
      throw errorSolicitud(
        409,
        "Falta registrar el tipo de instrumento «Escala compuesta» en el catálogo.",
      );
    }
    const instrumento = await cliente.query(
      `INSERT INTO public.instrumento_plantilla (id_tipo_instrumento, id_creador, es_visible)
       VALUES ($1, $2, $3) RETURNING id`,
      [tipo.rows[0].id, usuario.id_persona, visible],
    );
    const resultado = await cliente.query(
      `INSERT INTO public.escala_compuesta_plantilla (id_instrumento_plantilla, nombre)
       VALUES ($1, $2) RETURNING id`,
      [instrumento.rows[0].id, datos.nombre],
    );
    const id = resultado.rows[0].id;
    for (const item of datos.items) await insertarItem(cliente, id, item);
    for (const opcion of datos.opciones)
      await insertarOpcion(cliente, id, opcion);
    return consultarEscala(cliente, id, usuario);
  });
}

function idsConservados(elementos, existentes, nombre) {
  const idsExistentes = new Set(existentes.map((elemento) => elemento.id));
  const ids = elementos
    .filter((elemento) => elemento.id !== null)
    .map((elemento) => elemento.id);
  if (ids.some((id) => !idsExistentes.has(id))) {
    throw errorSolicitud(
      409,
      `Los ${nombre} cambiaron o no pertenecen a esta escala. Vuelve a cargarla antes de guardar.`,
    );
  }
  return ids;
}

async function actualizarItems(cliente, idEscala, items) {
  const existentes = await cliente.query(
    `SELECT id, orden FROM public.escala_compuesta_item_plantilla
     WHERE id_escala_compuesta_plantilla = $1`,
    [idEscala],
  );
  const ids = idsConservados(items, existentes.rows, "ítems");
  await cliente.query(
    `DELETE FROM public.escala_compuesta_item_plantilla
     WHERE id_escala_compuesta_plantilla = $1 AND NOT (id = ANY($2::integer[]))`,
    [idEscala, ids],
  );
  // Posiciones temporales positivas evitan colisiones con UNIQUE(escala, orden).
  const desplazamiento =
    Math.max(0, ...existentes.rows.map((item) => item.orden)) + items.length;
  await cliente.query(
    `UPDATE public.escala_compuesta_item_plantilla SET orden = orden + $1
     WHERE id_escala_compuesta_plantilla = $2`,
    [desplazamiento, idEscala],
  );
  for (const item of items) {
    if (item.id === null) {
      await insertarItem(cliente, idEscala, item);
    } else {
      await cliente.query(
        `UPDATE public.escala_compuesta_item_plantilla SET indicador = $1, orden = $2
         WHERE id = $3 AND id_escala_compuesta_plantilla = $4`,
        [item.indicador, item.orden, item.id, idEscala],
      );
    }
  }
}

async function actualizarOpciones(cliente, idEscala, opciones) {
  const existentes = await cliente.query(
    `SELECT id, orden FROM public.escala_compuesta_opcion_plantilla
     WHERE id_escala_compuesta_plantilla = $1`,
    [idEscala],
  );
  const ids = idsConservados(
    opciones,
    existentes.rows,
    "registros de opciones",
  );
  await cliente.query(
    `DELETE FROM public.escala_compuesta_opcion_plantilla
     WHERE id_escala_compuesta_plantilla = $1 AND NOT (id = ANY($2::integer[]))`,
    [idEscala, ids],
  );
  const desplazamiento =
    Math.max(0, ...existentes.rows.map((opcion) => opcion.orden)) +
    opciones.length;
  await cliente.query(
    `UPDATE public.escala_compuesta_opcion_plantilla SET orden = orden + $1
     WHERE id_escala_compuesta_plantilla = $2`,
    [desplazamiento, idEscala],
  );
  for (const opcion of opciones) {
    if (opcion.id === null) {
      await insertarOpcion(cliente, idEscala, opcion);
    } else {
      await cliente.query(
        `UPDATE public.escala_compuesta_opcion_plantilla SET etiqueta = $1, orden = $2, puntaje = $3
         WHERE id = $4 AND id_escala_compuesta_plantilla = $5`,
        [opcion.etiqueta, opcion.orden, opcion.puntaje, opcion.id, idEscala],
      );
    }
  }
}

export async function actualizarEscala(id, datos, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasEscala}
       FROM public.escala_compuesta_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const anterior = resultado.rows[0];
    comprobarAcceso(anterior, usuario, true);
    const visible = comprobarVisibilidad(datos, usuario, anterior.es_visible);
    await cliente.query(
      "UPDATE public.instrumento_plantilla SET es_visible = $1 WHERE id = $2",
      [visible, anterior.id_instrumento_plantilla],
    );
    await cliente.query(
      "UPDATE public.escala_compuesta_plantilla SET nombre = $1 WHERE id = $2",
      [datos.nombre, id],
    );
    await actualizarItems(cliente, id, datos.items);
    await actualizarOpciones(cliente, id, datos.opciones);
    return consultarEscala(cliente, id, usuario);
  });
}

export async function eliminarEscala(id, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasEscala}
       FROM public.escala_compuesta_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const escala = resultado.rows[0];
    comprobarAcceso(escala, usuario, true);
    // Las FK eliminan en cascada la escala, sus ítems y sus opciones.
    await cliente.query(
      "DELETE FROM public.instrumento_plantilla WHERE id = $1",
      [escala.id_instrumento_plantilla],
    );
  });
}
