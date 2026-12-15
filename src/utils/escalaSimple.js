import { errorSolicitud, validarOpciones } from "./escala.js";
export { calcularPuntaje, errorSolicitud, validarId } from "./escala.js";

export function validarEscala(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw errorSolicitud(400, "Debes enviar los datos de la escala.");
  }

  const { nombre, indicador, sentido, opciones, es_visible } = datos;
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
  if (typeof indicador !== "string" || !indicador.trim()) {
    throw errorSolicitud(
      400,
      "Escribe un indicador o una descripción para la plantilla.",
    );
  }
  if (es_visible !== undefined && typeof es_visible !== "boolean") {
    throw errorSolicitud(400, "La visibilidad debe ser un valor booleano.");
  }

  const finales = validarOpciones(opciones, sentido);

  return {
    nombre: nombre.trim(),
    indicador: indicador.trim(),
    es_visible,
    opciones: finales,
  };
}
