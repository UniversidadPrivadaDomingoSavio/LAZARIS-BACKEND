import { errorSolicitud, validarId, validarOpciones } from "./escala.js";

export function validarEscalaCompuesta(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw errorSolicitud(400, "Debes enviar los datos de la escala.");
  }
  const { nombre, items, opciones, sentido, es_visible } = datos;
  if (
    typeof nombre !== "string" ||
    !nombre.trim() ||
    nombre.trim().length > 150
  ) {
    throw errorSolicitud(
      400,
      "El nombre es obligatorio y admite hasta 150 caracteres.",
    );
  }
  if (es_visible !== undefined && typeof es_visible !== "boolean") {
    throw errorSolicitud(400, "La visibilidad debe ser un valor booleano.");
  }
  if (!Array.isArray(items) || items.length < 2) {
    throw errorSolicitud(
      400,
      "La escala compuesta necesita al menos dos ítems.",
    );
  }
  const ids = new Set();
  const itemsFinales = items.map((item, indice) => {
    if (!item || typeof item.indicador !== "string" || !item.indicador.trim()) {
      throw errorSolicitud(400, `Escribe el indicador del ítem ${indice + 1}.`);
    }
    const id = item.id == null ? null : validarId(item.id);
    if (id !== null && ids.has(id)) {
      throw errorSolicitud(400, "Un ítem aparece repetido en la solicitud.");
    }
    if (id !== null) ids.add(id);
    return { id, indicador: item.indicador.trim(), orden: indice + 1 };
  });
  return {
    nombre: nombre.trim(),
    es_visible,
    items: itemsFinales,
    opciones: validarOpciones(opciones, sentido),
  };
}
