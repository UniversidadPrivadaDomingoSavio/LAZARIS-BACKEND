import { errorSolicitud, validarId } from "./escala.js";

export const TIPOS_PREGUNTA = [
  "VERDADERO_FALSO",
  "SELECCION_UNICA",
  "SELECCION_MULTIPLE",
];
const rechazar = (mensaje) => {
  throw errorSolicitud(400, mensaje);
};
function texto(valor, campo, maximo) {
  if (
    typeof valor !== "string" ||
    !valor.trim() ||
    (maximo && valor.trim().length > maximo)
  )
    rechazar(
      `${campo} es obligatorio${maximo ? ` y admite hasta ${maximo} caracteres` : ""}.`,
    );
  return valor.trim();
}
function puntos(valor, campo) {
  if (
    !["number", "string"].includes(typeof valor) ||
    !/^\d+(\.\d{1,2})?$/.test(String(valor).trim())
  )
    rechazar(
      `${campo} debe ser un número no negativo con hasta dos decimales.`,
    );
  const n = Math.round(Number(valor) * 100);
  if (!Number.isSafeInteger(n) || n > 10000)
    rechazar(`${campo} no puede superar 100.`);
  return n;
}
function idUnico(valor, usados) {
  const id = valor == null ? null : validarId(valor);
  if (id !== null && usados.has(id))
    rechazar("Un registro aparece repetido en el cuestionario.");
  if (id !== null) usados.add(id);
  return id;
}

export function validarCuestionario(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos))
    rechazar("Debes enviar los datos del cuestionario.");
  const nombre = texto(datos.nombre, "El nombre", 150);
  const instrucciones = texto(datos.instrucciones, "Las instrucciones");
  if (datos.es_visible !== undefined && typeof datos.es_visible !== "boolean")
    rechazar("La visibilidad debe ser un valor booleano.");
  if (!Array.isArray(datos.preguntas) || !datos.preguntas.length)
    rechazar("Agrega al menos una pregunta.");
  const idsPreguntas = new Set(),
    idsOpciones = new Set();
  let total = 0;
  const preguntas = datos.preguntas.map((p, i) => {
    if (!p || !TIPOS_PREGUNTA.includes(p.tipo))
      rechazar(`El tipo de la pregunta ${i + 1} no es válido.`);
    const nombre = texto(p.nombre, `El nombre de la pregunta ${i + 1}`, 150);
    const enunciado = texto(
      p.enunciado,
      `El enunciado de la pregunta ${i + 1}`,
    );
    const maximo = puntos(p.puntaje_maximo, `El valor de la pregunta ${i + 1}`);
    if (!maximo) rechazar("Cada pregunta debe valer más de cero.");
    total += maximo;
    if (!Array.isArray(p.opciones) || p.opciones.length < 2)
      rechazar(`La pregunta ${i + 1} necesita al menos dos opciones.`);
    const opciones = p.opciones.map((o, j) => {
      const etiqueta = texto(
        o?.texto,
        `La opción ${j + 1} de la pregunta ${i + 1}`,
      );
      if (typeof o.es_correcta !== "boolean")
        rechazar("Indica si cada opción es correcta.");
      const valor = puntos(o.puntaje, "El porcentaje de la opción");
      if ((!o.es_correcta && valor !== 0) || (o.es_correcta && valor === 0))
        rechazar(
          "Las opciones correctas deben tener un porcentaje positivo y las incorrectas deben valer cero.",
        );
      return {
        id: idUnico(o.id, idsOpciones),
        texto: etiqueta,
        orden: j + 1,
        es_correcta: o.es_correcta,
        puntaje: valor / 100,
      };
    });
    const correctas = opciones.filter((o) => o.es_correcta);
    if (
      !correctas.length ||
      (p.tipo !== "SELECCION_MULTIPLE" && correctas.length !== 1)
    )
      rechazar(
        p.tipo === "SELECCION_MULTIPLE"
          ? "Selecciona al menos una respuesta correcta."
          : "Selecciona una sola respuesta correcta.",
      );
    if (
      correctas.reduce((s, o) => s + Math.round(o.puntaje * 100), 0) !== 10000
    )
      rechazar(
        "Los porcentajes de las respuestas correctas deben sumar 100 %.",
      );
    if (
      p.tipo === "VERDADERO_FALSO" &&
      (opciones.length !== 2 ||
        opciones[0].texto !== "Verdadero" ||
        opciones[1].texto !== "Falso")
    )
      rechazar(
        "Verdadero o falso debe conservar sus dos opciones: Verdadero y Falso.",
      );
    return {
      id: idUnico(p.id, idsPreguntas),
      tipo: p.tipo,
      nombre,
      enunciado,
      orden: i + 1,
      puntaje_maximo: maximo / 100,
      opciones,
    };
  });
  if (total !== 10000)
    rechazar(
      "Los valores de las preguntas deben sumar exactamente 100 puntos.",
    );
  return { nombre, instrucciones, es_visible: datos.es_visible, preguntas };
}
