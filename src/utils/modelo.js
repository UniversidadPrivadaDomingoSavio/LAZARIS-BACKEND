import { errorSolicitud, validarId } from "./escala.js";
import { validarEscala } from "./escalaSimple.js";
import { validarEscalaCompuesta } from "./escalaCompuesta.js";
import { validarRubrica } from "./rubrica.js";
import { validarListaCotejo } from "./listaCotejo.js";
import { validarCuestionario } from "./cuestionario.js";

// El índice identifica el tipo en el editor. El ID SQL se obtiene del catálogo.
export const tipos = [
  { nombre: "Escala simple", tabla: "escala_simple_modelo", validar: validarEscala },
  { nombre: "Escala compuesta", tabla: "escala_compuesta_modelo", validar: validarEscalaCompuesta },
  { nombre: "Rúbrica", tabla: "rubrica_modelo", validar: validarRubrica },
  { nombre: "Lista de cotejo", tabla: "lista_cotejo_modelo", validar: validarListaCotejo },
  { nombre: "Cuestionario", tabla: "cuestionario_modelo", validar: validarCuestionario },
];
const error = (mensaje) => {
  throw errorSolicitud(400, mensaje);
};
function texto(valor, campo, obligatorio, maximo) {
  if (valor == null && !obligatorio) return "";
  if (
    typeof valor !== "string" ||
    valor.includes("\0") ||
    (obligatorio && !valor.trim()) ||
    (maximo && valor.trim().length > maximo)
  )
    error("Revisa " + campo + (maximo ? " (máximo " + maximo + " caracteres)." : "."));
  return valor.trim();
}
function booleano(valor) {
  if (typeof valor !== "boolean") error("La opción debe ser verdadera o falsa.");
  return valor;
}
export function validarCabecera(datos) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) error("Faltan los datos del modelo.");
  if ("publicado" in datos || "id_creador" in datos)
    error("No se puede cambiar el creador ni la publicación desde el editor.");
  return {
    nombre: texto(datos.nombre, "el nombre del modelo", true, 160),
    descripcion: texto(datos.descripcion, "la descripción", false),
    id_facultad: datos.id_facultad == null ? null : validarId(datos.id_facultad),
    es_visible: datos.es_visible === undefined ? undefined : booleano(datos.es_visible),
  };
}

// Los identificadores provisionales solo se usan en el editor y en el borrador.
// La base asigna el ID de las filas nuevas en el momento del guardado definitivo.
export const esTemporal = (id) => Number.isSafeInteger(id) && id > 2147483647;
function validarContenido(tipo, valor) {
  const objeto = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!objeto(valor)) error("Revisa el contenido del instrumento.");
  const d = structuredClone(valor);
  const colecciones = ["opciones", "items", "filas", "niveles", "celdas", "preguntas"];
  function preparar(item, nivel = 0) {
    if (!objeto(item) || nivel > 2) error("Contenido de instrumento no válido.");
    if (esTemporal(item.id)) delete item.id;
    else if (item.id != null) validarId(item.id);
    for (const campo of colecciones)
      if (Array.isArray(item[campo])) for (const fila of item[campo]) preparar(fila, nivel + 1);
  }
  preparar(d);
  if (tipo === 0 || tipo === 1) {
    d.sentido ??= d.opciones?.[0]?.puntaje > d.opciones?.[1]?.puntaje ? "descendente" : "ascendente";
  }
  const contenido = tipos[tipo].validar(d);
  let provisional = Date.now() * 1000;
  const usados = new Set();
  function completar(item, origen, nombre) {
    item.id = origen.id == null ? ++provisional : Number(origen.id);
    const clave = nombre + "-" + item.id;
    if (usados.has(clave)) error("Se repite un elemento del instrumento.");
    usados.add(clave);
    for (const campo of colecciones)
      if (item[campo]) item[campo].forEach((fila, i) => completar(fila, origen[campo][i], campo));
  }
  completar(contenido, valor, "contenido");
  if (tipo === 2)
    for (const fila of contenido.filas)
      fila.celdas.forEach((c, i) => {
        c.id_nivel = contenido.niveles[i].id;
      });
  if (tipo < 2) contenido.sentido = d.sentido;
  return {
    ...contenido,
    puede_editar: true,
    puede_eliminar: false,
    es_propia: false,
    es_visible: false,
  };
}
function numero(valor, borrador, meta = false) {
  if (valor == null && borrador) return null;
  if (
    typeof valor !== "number" ||
    !Number.isFinite(valor) ||
    valor < 0 ||
    !/^\d+(\.\d{1,2})?$/.test(String(valor)) ||
    !Number.isSafeInteger(Math.round(valor * 100))
  )
    error("Usa valores no negativos con hasta dos decimales.");
  if (meta && valor > 100) error("Las metas deben estar entre 0 y 100.");
  if (!meta && !borrador && (!valor || valor > 100))
    error("Las ponderaciones deben ser mayores que cero y de hasta 100 %.");
  return valor;
}
function validarNodo(n, borrador) {
  const d = n?.data,
    k = d?.nivel;
  if (![0, 1, 2, 3].includes(k) || typeof n.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(n.id))
    error("Hay un elemento sin identificación válida.");
  const { x, y } = n.position ?? {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) error("La posición de una tarjeta no es válida.");
  const dato = { nivel: k, padre: d.padre ?? null };
  if (Number.isSafeInteger(d.numero) && d.numero > 0) dato.numero = d.numero;
  if (k !== 2 && (!borrador || d.peso !== undefined)) dato.peso = numero(d.peso, borrador);
  if (k < 2) dato.nombre = texto(d.nombre, "el nombre de la dimensión o del criterio", !borrador, 160);
  if (k < 3)
    dato.descripcion = texto(d.descripcion, "la descripción del indicador", !borrador && k === 2);
  if (k === 2) {
    dato.individual = numero(d.individual, borrador, true);
    dato.global = numero(d.global, borrador, true);
  }
  if (k === 3) {
    if (d.tipo != null) {
      if (!Number.isInteger(d.tipo) || !tipos[d.tipo])
        error("Selecciona un tipo de instrumento válido.");
      dato.tipo = d.tipo;
    }
    if (d.rol != null) {
      if (!["Evaluador", "Evaluado"].includes(d.rol)) error("El rol de respuesta no es válido.");
      dato.rol = d.rol;
    }
    dato.evidencia = booleano(d.evidencia ?? false);
    dato.retro = booleano(d.retro ?? false);
    if (dato.rol !== "Evaluador" && (dato.evidencia || dato.retro))
      error("Solo el evaluador puede adjuntar evidencia o dar retroalimentación.");
    if (d.contenido != null) {
      if (dato.tipo == null || !dato.rol) error("Completa el tipo y el rol del instrumento.");
      dato.contenido = validarContenido(dato.tipo, d.contenido);
      dato.nombre = dato.contenido.nombre;
      if (d.origen) dato.origen = texto(d.origen, "el origen", false, 150);
    } else if (!borrador) error("Completa todos los instrumentos.");
  }
  return { id: n.id, type: "bloque", position: { x, y }, data: dato };
}
function suma100(lista, grupo) {
  const suma = lista.reduce((total, n) => total + Math.round(n.data.peso * 100), 0);
  if (suma !== 10000) error("Las ponderaciones de " + grupo + " deben sumar 100 %.");
}
export function validarMapa(lista, borrador = false) {
  if (!Array.isArray(lista)) error("Falta la estructura del modelo.");
  const nodos = lista.map((n) => validarNodo(n, borrador));
  const porId = new Map(nodos.map((n) => [n.id, n]));
  if (porId.size !== nodos.length) error("Se repite un identificador del mapa.");
  const hijos = new Map([[null, []], ...nodos.map((n) => [n.id, []])]);
  for (const n of nodos) {
    const { padre, nivel } = n.data;
    if (nivel === 0) {
      if (padre !== null) error("Una dimensión no admite un vínculo de entrada.");
    } else if (!(borrador && padre === null) && porId.get(padre)?.data.nivel !== nivel - 1)
      error("Vincula cada elemento con el nivel anterior.");
    const grupo = hijos.get(padre);
    if (nivel === 3 && padre !== null && grupo.length)
      error("Cada indicador admite un solo instrumento.");
    grupo.push(n);
  }
  if (borrador) return nodos;
  suma100(hijos.get(null), "las dimensiones");
  for (const n of nodos) {
    const grupo = hijos.get(n.id);
    switch (n.data.nivel) {
      case 0:
        suma100(grupo, "los criterios de «" + n.data.nombre + "»");
        break;
      case 1:
        suma100(
          grupo.flatMap((ind) => hijos.get(ind.id)),
          "los instrumentos de «" + n.data.nombre + "»",
        );
        break;
      case 2:
        if (grupo.length !== 1) error("Cada indicador necesita un instrumento.");
        break;
    }
  }
  return nodos;
}
