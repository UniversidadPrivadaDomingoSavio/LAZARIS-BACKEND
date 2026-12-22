import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";
import { validarMapa } from "../utils/modelo.js";
import { comprobarVisibilidad, transaccion } from "./plantillas.js";
import { guardarEstructura, leerEstructura } from "./estructuraModelo.js";

// xmin identifica la última escritura de la cabecera, incluido el guardado del mapa.
// Se devuelve como texto opaco para detectar ediciones desde otra pestaña o equipo.
const columnas = `m.id, m.nombre, m.descripcion, m.id_creador, m.es_visible, m.publicado,
  m.id_facultad, f.nombre AS facultad, m.xmin::text AS revision,
  (m.borrador IS NOT NULL) AS tiene_borrador,
  EXISTS (SELECT 1 FROM public.dimension_modelo d WHERE d.id_modelo_evaluacion=m.id) AS configurado`;
const origen = " FROM public.modelo_evaluacion m LEFT JOIN public.facultad f ON f.id=m.id_facultad ";
function permisos(m, usuario) {
  const propio = m.id_creador === usuario.id_persona;
  const editar = !m.publicado && (propio || usuario.es_administrador);
  return {
    ...m,
    es_propio: propio,
    puede_editar: editar,
    puede_eliminar: editar,
    tiene_borrador: editar && m.tiene_borrador,
    borrador: editar ? (m.borrador ?? null) : null,
  };
}
async function consultar(cliente, id, usuario, bloquear = false) {
  const sql =
    "SELECT " +
    columnas +
    ",m.borrador" +
    origen +
    " WHERE m.id=$1 " +
    (bloquear ? "FOR UPDATE OF m" : "FOR SHARE OF m");
  const m = (await cliente.query(sql, [id])).rows[0];
  if (!m || (!usuario.es_administrador && usuario.id_persona !== m.id_creador && !m.es_visible))
    throw errorSolicitud(404, "El modelo no existe o no está disponible para tu cuenta.");
  return permisos(m, usuario);
}
async function editar(cliente, id, usuario, revision) {
  const m = await consultar(cliente, id, usuario, true);
  if (m.publicado) throw errorSolicitud(409, "El modelo ya está publicado. Solo se puede consultar.");
  if (!m.puede_editar) throw errorSolicitud(403, "Solo puedes modificar tus propios modelos.");
  if (revision !== '"' + m.revision + '"')
    throw errorSolicitud(409, "La versión del modelo cambió. Vuelve a abrirlo antes de guardar.");
  return m;
}
async function comprobarFacultad(cliente, id) {
  if (id == null) return;
  const { rows } = await cliente.query("SELECT id FROM public.facultad WHERE id=$1 FOR KEY SHARE", [id]);
  if (!rows.length) throw errorSolicitud(400, "La facultad elegida no existe.");
}
export async function facultades() {
  return (await pool.query("SELECT id,nombre FROM public.facultad ORDER BY lower(nombre),id")).rows;
}
export async function listar(usuario) {
  const { rows } = await pool.query(
    "SELECT " +
      columnas +
      origen +
      " WHERE $1::boolean OR m.id_creador=$2 OR m.es_visible ORDER BY m.id DESC",
    [usuario.es_administrador, usuario.id_persona],
  );
  return rows.map((m) => permisos(m, usuario));
}
export function obtener(id, usuario) {
  return transaccion(async (cliente) => {
    const m = await consultar(cliente, id, usuario);
    return { ...m, config: m.configurado ? await leerEstructura(cliente, id) : null };
  });
}
export function crear(datos, usuario) {
  if (!usuario.id_persona)
    throw errorSolicitud(409, "Vincula una persona a tu cuenta antes de crear modelos.");
  const visible = comprobarVisibilidad(datos, usuario);
  return transaccion(async (cliente) => {
    await comprobarFacultad(cliente, datos.id_facultad);
    const { rows } = await cliente.query(
      `INSERT INTO public.modelo_evaluacion (id_creador,nombre,descripcion,id_facultad,es_visible)
    VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [usuario.id_persona, datos.nombre, datos.descripcion, datos.id_facultad, visible],
    );
    return consultar(cliente, rows[0].id, usuario);
  });
}
export function actualizar(id, usuario, revision, datos) {
  return transaccion(async (cliente) => {
    const actual = await editar(cliente, id, usuario, revision);
    const visible = comprobarVisibilidad(datos, usuario, actual.es_visible);
    await comprobarFacultad(cliente, datos.id_facultad);
    await cliente.query(
      `UPDATE public.modelo_evaluacion SET nombre=$2,descripcion=$3,id_facultad=$4,es_visible=$5 WHERE id=$1`,
      [id, datos.nombre, datos.descripcion, datos.id_facultad, visible],
    );
    return consultar(cliente, id, usuario);
  });
}
export function guardarMapa(id, usuario, revision, lista, modo) {
  return transaccion(async (cliente) => {
    await editar(cliente, id, usuario, revision);
    let borrador = null;
    if (modo === "completo") await guardarEstructura(cliente, id, validarMapa(lista));
    if (modo === "borrador") borrador = JSON.stringify(validarMapa(lista, true));
    await cliente.query("UPDATE public.modelo_evaluacion SET borrador=$2::jsonb WHERE id=$1", [
      id,
      borrador,
    ]);
    return consultar(cliente, id, usuario);
  });
}
export function eliminar(id, usuario, revision) {
  return transaccion(async (cliente) => {
    await editar(cliente, id, usuario, revision);
    await cliente.query("DELETE FROM public.modelo_evaluacion WHERE id=$1", [id]);
  });
}
