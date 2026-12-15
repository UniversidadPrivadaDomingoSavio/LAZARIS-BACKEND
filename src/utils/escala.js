// El sentido se usa durante el guardado; no se almacena en una columna.
export function calcularPuntaje(indice, total, sentido) {
  const valor = (indice / (total - 1)) * 100;
  return (
    Math.round((sentido === "ascendente" ? valor : 100 - valor) * 100) / 100
  );
}

export function errorSolicitud(estado, mensaje) {
  return Object.assign(new Error(mensaje), { status: estado, expose: true });
}

export function validarId(valor) {
  const id = Number(valor);
  if (
    !/^\d+$/.test(String(valor)) ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    id > 2147483647
  ) {
    throw errorSolicitud(400, "El identificador no es válido.");
  }
  return id;
}

export function validarOpciones(opciones, sentido) {
  if (!["ascendente", "descendente"].includes(sentido)) {
    throw errorSolicitud(
      400,
      "Selecciona una valoración ascendente o descendente.",
    );
  }
  if (!Array.isArray(opciones) || opciones.length < 2) {
    throw errorSolicitud(400, "La escala necesita al menos dos opciones.");
  }

  const ids = new Set();
  return opciones.map((opcion, indice) => {
    if (
      !opcion ||
      typeof opcion.etiqueta !== "string" ||
      !opcion.etiqueta.trim() ||
      opcion.etiqueta.trim().length > 200
    ) {
      throw errorSolicitud(
        400,
        `La opción ${indice + 1} necesita un texto de hasta 200 caracteres.`,
      );
    }
    const id = opcion.id == null ? null : validarId(opcion.id);
    if (id !== null && ids.has(id)) {
      throw errorSolicitud(400, "Una opción aparece repetida en la solicitud.");
    }
    if (id !== null) ids.add(id);
    return {
      id,
      etiqueta: opcion.etiqueta.trim(),
      orden: indice + 1,
      // Nunca confiamos en un puntaje o un orden calculado por el navegador.
      puntaje: calcularPuntaje(indice, opciones.length, sentido),
    };
  });
}
