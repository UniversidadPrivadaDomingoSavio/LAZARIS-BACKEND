import { pool } from "../config/db.js";
import { errorSolicitud } from "../utils/escala.js";

export function permisosPlantilla(escala, usuario) {
  const esPropia = escala.id_creador === usuario.id_persona;
  const puedeEditar = usuario.es_administrador || esPropia;
  return {
    ...escala,
    es_propia: esPropia,
    puede_editar: puedeEditar,
    puede_eliminar: puedeEditar,
  };
}

export function comprobarAcceso(escala, usuario, escritura = false) {
  // La misma comprobación protege las URLs directas y las peticiones manuales.
  if (
    !escala ||
    (!usuario.es_administrador &&
      escala.id_creador !== usuario.id_persona &&
      !escala.es_visible)
  ) {
    throw errorSolicitud(
      404,
      "La plantilla no existe o no está disponible para tu cuenta.",
    );
  }
  if (
    escritura &&
    !usuario.es_administrador &&
    escala.id_creador !== usuario.id_persona
  ) {
    throw errorSolicitud(403, "Solo puedes modificar tus propias plantillas.");
  }
}

export function comprobarVisibilidad(datos, usuario, anterior = false) {
  const visible = datos.es_visible ?? anterior;
  if (!usuario.es_administrador && visible !== anterior) {
    throw errorSolicitud(
      403,
      "Solo un administrador puede cambiar la visibilidad.",
    );
  }
  return visible;
}

// BEGIN/COMMIT siempre utilizan la misma conexión; un error revierte todo.
export async function transaccion(operacion) {
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    const resultado = await operacion(cliente);
    await cliente.query("COMMIT");
    return resultado;
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
}
