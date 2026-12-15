import { errorSolicitud, validarId } from "./escala.js";

function texto(valor, nombre, maximo) {
  if (
    typeof valor !== "string" ||
    !valor.trim() ||
    (maximo && valor.trim().length > maximo)
  ) {
    throw errorSolicitud(
      400,
      `${nombre} es obligatorio${maximo ? ` y admite hasta ${maximo} caracteres` : ""}.`,
    );
  }
  return valor.trim();
}

function puntaje(valor, nombre) {
  if (
    !["string", "number"].includes(typeof valor) ||
    !/^\d+(\.\d{1,2})?$/.test(String(valor).trim())
  ) {
    throw errorSolicitud(
      400,
      `${nombre} debe ser un número no negativo con hasta dos decimales.`,
    );
  }
  const centesimas = Math.round(Number(valor) * 100);
  if (!Number.isSafeInteger(centesimas) || centesimas > 10000) {
    throw errorSolicitud(400, `${nombre} no puede superar 100 puntos.`);
  }
  return centesimas;
}

function idUnico(valor, usados) {
  const id = valor == null ? null : validarId(valor);
  if (id !== null && usados.has(id))
    throw errorSolicitud(400, "Un registro aparece repetido en la rúbrica.");
  if (id !== null) usados.add(id);
  return id;
}

// La posición en los arreglos determina el orden; cada celda corresponde al nivel de esa columna.
export function validarRubrica(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos))
    throw errorSolicitud(400, "Debes enviar los datos de la rúbrica.");
  const nombre = texto(datos.nombre, "El nombre", 150);
  if (datos.es_visible !== undefined && typeof datos.es_visible !== "boolean")
    throw errorSolicitud(400, "La visibilidad debe ser un valor booleano.");
  if (!Array.isArray(datos.niveles) || datos.niveles.length < 2)
    throw errorSolicitud(400, "Agrega al menos dos niveles de desempeño.");
  if (!Array.isArray(datos.filas) || datos.filas.length < 1)
    throw errorSolicitud(400, "Agrega al menos una fila.");
  const idsNiveles = new Set(),
    idsFilas = new Set(),
    idsCeldas = new Set();
  const niveles = datos.niveles.map((nivel, i) => ({
    id: idUnico(nivel?.id, idsNiveles),
    encabezado: texto(nivel?.encabezado, `El nivel ${i + 1}`, 200),
    orden: i + 1,
  }));
  let total = 0;
  const filas = datos.filas.map((fila, fi) => {
    const encabezado = texto(
      fila?.encabezado,
      `El aspecto de la fila ${fi + 1}`,
      200,
    );
    const maximo = puntaje(fila.puntaje_max, `El máximo de la fila ${fi + 1}`);
    if (!maximo)
      throw errorSolicitud(
        400,
        "El máximo de cada fila debe ser mayor que cero.",
      );
    total += maximo;
    if (!Array.isArray(fila.celdas) || fila.celdas.length !== niveles.length)
      throw errorSolicitud(
        400,
        `La fila ${fi + 1} necesita una celda por nivel.`,
      );
    let anterior = -1;
    const celdas = fila.celdas.map((celda, ni) => {
      const descripcion = texto(
        celda?.descripcion,
        `La descripción de la fila ${fi + 1}, nivel ${ni + 1}`,
      );
      const valor = puntaje(
        celda.puntaje,
        `El puntaje de la fila ${fi + 1}, nivel ${ni + 1}`,
      );
      if (valor > maximo)
        throw errorSolicitud(
          400,
          `Ninguna celda de la fila ${fi + 1} puede superar su máximo de ${maximo / 100} puntos.`,
        );
      if (valor < anterior)
        throw errorSolicitud(
          400,
          `Los puntajes de la fila ${fi + 1} deben ir de menor a mayor.`,
        );
      anterior = valor;
      return {
        id: idUnico(celda.id, idsCeldas),
        descripcion,
        puntaje: valor / 100,
      };
    });
    return {
      id: idUnico(fila.id, idsFilas),
      encabezado,
      orden: fi + 1,
      puntaje_max: maximo / 100,
      celdas,
    };
  });
  if (total !== 10000)
    throw errorSolicitud(
      400,
      "Los máximos de las filas deben sumar exactamente 100 puntos.",
    );
  return { nombre, es_visible: datos.es_visible, niveles, filas };
}
