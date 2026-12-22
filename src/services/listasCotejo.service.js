import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import {
  permisosPlantilla,
  comprobarAcceso,
  comprobarVisibilidad,
  transaccion,
} from "./plantillas.js";

const columnasListaCotejo = `e.id, e.id_instrumento_plantilla, e.nombre, e.indicador,
  i.id_creador, i.es_visible`;

async function consultarListaCotejo(cliente, id, usuario) {
  const resultado = await cliente.query(
    `SELECT ${columnasListaCotejo}
     FROM public.lista_cotejo_plantilla e
     JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
     WHERE e.id = $1`,
    [id],
  );
  const lista = resultado.rows[0];
  comprobarAcceso(lista, usuario);
  const opciones = await cliente.query(
    `SELECT id, etiqueta, orden, puntaje::float8 AS puntaje
     FROM public.lista_cotejo_opcion_plantilla
     WHERE id_lista_cotejo_plantilla = $1 ORDER BY orden`,
    [id],
  );
  return { ...permisosPlantilla(lista, usuario), opciones: opciones.rows };
}

export async function listarListasCotejo(usuario) {
  const resultado = await pool.query(
    `SELECT ${columnasListaCotejo},
       (SELECT count(*)::integer FROM public.lista_cotejo_opcion_plantilla o WHERE o.id_lista_cotejo_plantilla=e.id) AS cantidad_opciones,
       (SELECT o.etiqueta FROM public.lista_cotejo_opcion_plantilla o WHERE o.id_lista_cotejo_plantilla=e.id AND o.puntaje=100 LIMIT 1) AS correcta
     FROM public.lista_cotejo_plantilla e
     JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
     WHERE $1::boolean OR i.id_creador = $2 OR i.es_visible
     ORDER BY lower(e.nombre), e.id`,
    [usuario.es_administrador, usuario.id_persona],
  );
  return resultado.rows.map((lista) => permisosPlantilla(lista, usuario));
}

export async function obtenerListaCotejo(id, usuario) {
  return consultarListaCotejo(pool, id, usuario);
}

async function insertarOpcion(cliente, idListaCotejo, opcion) {
  await cliente.query(
    `INSERT INTO public.lista_cotejo_opcion_plantilla
      (id_lista_cotejo_plantilla, etiqueta, orden, puntaje)
     VALUES ($1, $2, $3, $4)`,
    [idListaCotejo, opcion.etiqueta, opcion.orden, opcion.puntaje],
  );
}

export async function crearListaCotejo(datos, usuario) {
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
      "Las opciones de una lista nueva no deben incluir IDs existentes.",
    );
  }

  return transaccion(async (cliente) => {
    const tipo = await cliente.query(
      "SELECT id FROM public.tipo_instrumento WHERE nombre = $1",
      ["Lista de cotejo"],
    );
    if (!tipo.rows[0]) {
      throw errorSolicitud(
        409,
        "Falta registrar el tipo de instrumento «Lista de cotejo» en el catálogo.",
      );
    }
    const instrumento = await cliente.query(
      `INSERT INTO public.instrumento_plantilla (id_tipo_instrumento, id_creador, es_visible)
       VALUES ($1, $2, $3) RETURNING id`,
      [tipo.rows[0].id, usuario.id_persona, visible],
    );
    const resultado = await cliente.query(
      `INSERT INTO public.lista_cotejo_plantilla (id_instrumento_plantilla, nombre, indicador)
       VALUES ($1, $2, $3) RETURNING id`,
      [instrumento.rows[0].id, datos.nombre, datos.indicador],
    );
    const id = resultado.rows[0].id;
    for (const opcion of datos.opciones)
      await insertarOpcion(cliente, id, opcion);
    return consultarListaCotejo(cliente, id, usuario);
  });
}

export async function actualizarListaCotejo(id, datos, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasListaCotejo}
       FROM public.lista_cotejo_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const anterior = resultado.rows[0];
    comprobarAcceso(anterior, usuario, true);
    const visible = comprobarVisibilidad(datos, usuario, anterior.es_visible);
    const existentes = await cliente.query(
      `SELECT id, orden FROM public.lista_cotejo_opcion_plantilla
       WHERE id_lista_cotejo_plantilla = $1`,
      [id],
    );
    const idsExistentes = new Set(existentes.rows.map((opcion) => opcion.id));
    const idsConservados = datos.opciones
      .filter((opcion) => opcion.id !== null)
      .map((opcion) => opcion.id);
    if (
      idsConservados.length !== 2 ||
      idsExistentes.size !== 2 ||
      idsConservados.some((opcionId) => !idsExistentes.has(opcionId))
    ) {
      throw errorSolicitud(
        409,
        "Las opciones cambiaron o no pertenecen a esta lista. Vuelve a cargarla antes de guardar.",
      );
    }

    await cliente.query(
      "UPDATE public.instrumento_plantilla SET es_visible = $1 WHERE id = $2",
      [visible, anterior.id_instrumento_plantilla],
    );
    await cliente.query(
      "UPDATE public.lista_cotejo_plantilla SET nombre = $1, indicador = $2 WHERE id = $3",
      [datos.nombre, datos.indicador, id],
    );
    // Los índices diferibles comprueban orden y puntaje al confirmar la transacción.
    // Las dos opciones se actualizan conservando sus ID.
    for (const opcion of datos.opciones) {
      await cliente.query(
        `UPDATE public.lista_cotejo_opcion_plantilla SET etiqueta = $1, orden = $2, puntaje = $3
           WHERE id = $4 AND id_lista_cotejo_plantilla = $5`,
        [opcion.etiqueta, opcion.orden, opcion.puntaje, opcion.id, id],
      );
    }
    return consultarListaCotejo(cliente, id, usuario);
  });
}

export async function eliminarListaCotejo(id, usuario) {
  return transaccion(async (cliente) => {
    const resultado = await cliente.query(
      `SELECT ${columnasListaCotejo}
       FROM public.lista_cotejo_plantilla e
       JOIN public.instrumento_plantilla i ON i.id = e.id_instrumento_plantilla
       WHERE e.id = $1 FOR UPDATE OF i, e`,
      [id],
    );
    const lista = resultado.rows[0];
    comprobarAcceso(lista, usuario, true);
    // Las FK ON DELETE CASCADE eliminan la lista y sus opciones.
    await cliente.query(
      "DELETE FROM public.instrumento_plantilla WHERE id = $1",
      [lista.id_instrumento_plantilla],
    );
  });
}
