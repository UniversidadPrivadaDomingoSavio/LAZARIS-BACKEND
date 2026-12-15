import { errorSolicitud, validarId } from "./escala.js";
export { validarId } from "./escala.js";

export function validarListaCotejo(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos))
    throw errorSolicitud(400, "Debes enviar los datos de la lista de cotejo.");
  const { nombre, indicador, es_visible, opciones } = datos;
  if (
    typeof nombre !== "string" ||
    !nombre.trim() ||
    nombre.trim().length > 150
  )
    throw errorSolicitud(
      400,
      "El nombre es obligatorio y admite hasta 150 caracteres.",
    );
  if (typeof indicador !== "string" || !indicador.trim())
    throw errorSolicitud(
      400,
      "Escribe un indicador o una descripción para la plantilla.",
    );
  if (es_visible !== undefined && typeof es_visible !== "boolean")
    throw errorSolicitud(400, "La visibilidad debe ser un valor booleano.");
  if (!Array.isArray(opciones) || opciones.length !== 2)
    throw errorSolicitud(
      400,
      "La lista de cotejo debe tener exactamente dos opciones.",
    );
  const ids = new Set();
  const finales = opciones.map((o, i) => {
    if (
      typeof o?.etiqueta !== "string" ||
      !o.etiqueta.trim() ||
      o.etiqueta.trim().length > 200
    )
      throw errorSolicitud(
        400,
        `La opción ${i + 1} necesita un texto de hasta 200 caracteres.`,
      );
    if (typeof o.puntaje !== "number" || ![0, 100].includes(o.puntaje))
      throw errorSolicitud(400, "Cada opción debe valer 0 o 100 puntos.");
    const id = o.id == null ? null : validarId(o.id);
    if (id !== null && ids.has(id))
      throw errorSolicitud(400, "Una opción aparece repetida en la solicitud.");
    if (id !== null) ids.add(id);
    return {
      id,
      etiqueta: o.etiqueta.trim(),
      orden: i + 1,
      puntaje: o.puntaje,
    };
  });
  if (
    finales[0].etiqueta.toLocaleLowerCase() ===
    finales[1].etiqueta.toLocaleLowerCase()
  )
    throw errorSolicitud(400, "Las dos opciones deben tener textos distintos.");
  if (finales.filter((o) => o.puntaje === 100).length !== 1)
    throw errorSolicitud(
      400,
      "Selecciona una única opción correcta: una debe valer 100 y la otra 0.",
    );
  return {
    nombre: nombre.trim(),
    indicador: indicador.trim(),
    es_visible,
    opciones: finales,
  };
}
