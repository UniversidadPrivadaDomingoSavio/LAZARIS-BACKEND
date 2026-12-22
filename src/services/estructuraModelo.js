import { tipos, esTemporal } from "../utils/modelo.js";
import { errorSolicitud } from "../utils/escala.js";

// Solo se interpolan nombres de tablas y columnas definidos en este archivo.
// Los valores proporcionados por el usuario se envían como parámetros.
const niveles = ["dimension_modelo", "criterio_modelo", "indicador_modelo", "instrumento_modelo"];
const padres = {
  dimension_modelo: "modelo_evaluacion",
  criterio_modelo: "dimension_modelo",
  indicador_modelo: "criterio_modelo",
  instrumento_modelo: "indicador_modelo",
  escala_simple_modelo: "instrumento_modelo",
  escala_simple_opcion_modelo: "escala_simple_modelo",
  escala_compuesta_modelo: "instrumento_modelo",
  escala_compuesta_item_modelo: "escala_compuesta_modelo",
  escala_compuesta_opcion_modelo: "escala_compuesta_modelo",
  rubrica_modelo: "instrumento_modelo",
  rubrica_fila_modelo: "rubrica_modelo",
  rubrica_nivel_modelo: "rubrica_modelo",
  rubrica_celda_modelo: "rubrica_fila_modelo",
  lista_cotejo_modelo: "instrumento_modelo",
  lista_cotejo_opcion_modelo: "lista_cotejo_modelo",
  cuestionario_modelo: "instrumento_modelo",
  cuestionario_pregunta_modelo: "cuestionario_modelo",
  cuestionario_opcion_modelo: "cuestionario_pregunta_modelo",
};
const fk = (tabla) => "id_" + padres[tabla];
const nombreNodo = (k, id) => "dcit"[k] + "-" + id;
const conflicto = () => {
  throw errorSolicitud(409, "Un registro no pertenece al modelo o ya cambió. Vuelve a abrirlo.");
};

// Se carga por lotes, una consulta por tabla con padres, sin consultar por cada celda.
async function leerTablas(cliente, id) {
  const tablas = { modelo_evaluacion: [{ id }] };
  for (const [tabla, padre] of Object.entries(padres)) {
    const ids = tablas[padre].map((f) => f.id);
    if (!ids.length) {
      tablas[tabla] = [];
      continue;
    }
    const { rows } = await cliente.query(
      "SELECT * FROM public." + tabla + " WHERE " + fk(tabla) + " = ANY($1::int[])",
      [ids],
    );
    tablas[tabla] = rows.sort((a, b) => a.orden - b.orden || a.id - b.id);
  }
  return tablas;
}
async function catalogos(cliente) {
  const instrumentos = (await cliente.query("SELECT id,nombre FROM public.tipo_instrumento")).rows;
  const preguntas = (await cliente.query("SELECT id,codigo FROM public.tipo_pregunta")).rows;
  return { instrumentos, preguntas };
}

export async function leerEstructura(cliente, id) {
  const tablas = await leerTablas(cliente, id);
  if (!tablas.dimension_modelo.length) return null;
  const { instrumentos, preguntas } = await catalogos(cliente);
  const grupos = {};
  for (const tabla of Object.keys(padres)) {
    const mapa = new Map();
    for (const fila of tablas[tabla]) {
      const { [fk(tabla)]: padre, ...datos } = fila;
      for (const campo of ["puntaje", "puntaje_max", "puntaje_maximo"])
        if (campo in datos) datos[campo] = Number(datos[campo]);
      if (!mapa.has(padre)) mapa.set(padre, []);
      mapa.get(padre).push(datos);
    }
    grupos[tabla] = mapa;
  }
  const hijos = (tabla, padre) => grupos[tabla].get(padre) ?? [];
  function leerContenido(tipo, idInstrumento) {
    const tabla = tipos[tipo]?.tabla;
    if (!tabla) conflicto();
    const [cabecera] = hijos(tabla, idInstrumento);
    if (!cabecera) conflicto();
    const c = {
      ...cabecera,
      puede_editar: true,
      puede_eliminar: false,
      es_visible: false,
      es_propia: false,
    };
    if (tipo === 2) {
      c.niveles = hijos("rubrica_nivel_modelo", c.id);
      c.filas = hijos("rubrica_fila_modelo", c.id).map((f) => {
        const celdas = new Map(
          hijos("rubrica_celda_modelo", f.id).map((x) => [x.id_rubrica_nivel_modelo, x]),
        );
        return {
          ...f,
          celdas: c.niveles.map((n) => {
            const celda = celdas.get(n.id);
            if (!celda) conflicto();
            return {
              id: celda.id,
              id_nivel: n.id,
              descripcion: celda.descripcion,
              puntaje: celda.puntaje,
            };
          }),
        };
      });
    } else if (tipo === 4) {
      c.preguntas = hijos("cuestionario_pregunta_modelo", c.id).map(({ id_tipo_pregunta, ...p }) => ({
        ...p,
        tipo: preguntas.find((t) => t.id === id_tipo_pregunta)?.codigo,
        opciones: hijos("cuestionario_opcion_modelo", p.id),
      }));
    } else {
      c.opciones = hijos(tabla.replace("_modelo", "_opcion_modelo"), c.id);
      if (tipo === 1) c.items = hijos("escala_compuesta_item_modelo", c.id);
      if (tipo < 2)
        c.sentido = c.opciones[0].puntaje > c.opciones.at(-1).puntaje ? "descendente" : "ascendente";
    }
    return c;
  }
  const nodos = [];
  function rama(k, idPadre, padre) {
    for (const fila of hijos(niveles[k], idPadre)) {
      const id = nombreNodo(k, fila.id);
      const data = { nivel: k, padre };
      if (k !== 2) data.peso = Number(fila.ponderacion);
      if (k < 2) data.nombre = fila.nombre;
      if (k < 3) data.descripcion = fila.descripcion;
      if (k === 2) {
        data.individual = Number(fila.min_puntaje_meta_individual);
        data.global = Number(fila.min_puntaje_meta_global);
      }
      if (k === 3) {
        const nombre = instrumentos.find((t) => t.id === fila.id_tipo_instrumento)?.nombre;
        const tipo = tipos.findIndex((t) => t.nombre === nombre);
        const contenido = leerContenido(tipo, fila.id);
        Object.assign(data, {
          tipo,
          contenido,
          nombre: contenido.nombre,
          rol: fila.rol_respondiente,
          evidencia: fila.con_evidencia,
          retro: fila.con_retroalimentacion,
        });
      }
      nodos.push({ id, type: "bloque", position: { x: fila.posicion_x, y: fila.posicion_y }, data });
      if (k < 3) rama(k + 1, fila.id, id);
    }
  }
  rama(0, id, null);
  return nodos;
}

// Al editar, solo admitimos IDs cargados del modelo que se bloqueó en esta transacción.
// Movemos primero las ramas conservadas y al final retiramos los registros sobrantes.
export async function guardarEstructura(cliente, id, nodos) {
  const tablas = await leerTablas(cliente, id);
  const { instrumentos, preguntas } = await catalogos(cliente);
  const pendientes = {};
  for (const tabla of Object.keys(padres))
    pendientes[tabla] = new Map(tablas[tabla].map((f) => [f.id, f]));
  async function fila(tabla, padre, clave, campos) {
    const datos = { [fk(tabla)]: padre, ...campos };
    const columnas = Object.keys(datos),
      valores = Object.values(datos);
    const parametros = columnas.map((_, i) => "$" + (i + 1));
    if (clave != null && !esTemporal(clave)) {
      const original = pendientes[tabla].get(clave);
      if (!original) conflicto();
      if (!niveles.includes(tabla) && original[fk(tabla)] !== padre) conflicto();
      if (
        tabla === "rubrica_celda_modelo" &&
        original.id_rubrica_nivel_modelo !== campos.id_rubrica_nivel_modelo
      )
        conflicto();
      pendientes[tabla].delete(clave);
      const cambios = columnas.map((col, i) => col + "=" + parametros[i]);
      await cliente.query(
        "UPDATE public." + tabla + " SET " + cambios.join(",") + " WHERE id=$" + (valores.length + 1),
        [...valores, clave],
      );
      return clave;
    }
    const sql =
      "INSERT INTO public." +
      tabla +
      " (" +
      columnas.join(",") +
      ") VALUES (" +
      parametros.join(",") +
      ") RETURNING id";
    return (await cliente.query(sql, valores)).rows[0].id;
  }
  async function contenido(idInstrumento, tipo, c) {
    const tabla = tipos[tipo].tabla;
    const datos = { nombre: c.nombre };
    if (tipo === 0 || tipo === 3) datos.indicador = c.indicador;
    if (tipo === 4) datos.instrucciones = c.instrucciones;
    // El encabezado específico se conserva al editar o sustituir por otro del mismo tipo.
    const actual = tablas[tabla].find((r) => r.id_instrumento_modelo === idInstrumento);
    const clave = esTemporal(c.id) ? actual?.id : c.id;
    const base = await fila(tabla, idInstrumento, clave, datos);
    if (tipo === 2) {
      const ids = [];
      for (const n of c.niveles)
        ids.push(
          await fila("rubrica_nivel_modelo", base, n.id, { encabezado: n.encabezado, orden: n.orden }),
        );
      for (const f of c.filas) {
        const idFila = await fila("rubrica_fila_modelo", base, f.id, {
          encabezado: f.encabezado,
          orden: f.orden,
          puntaje_max: f.puntaje_max,
        });
        for (const [i, celda] of f.celdas.entries()) {
          await fila("rubrica_celda_modelo", idFila, celda.id, {
            id_rubrica_nivel_modelo: ids[i],
            descripcion: celda.descripcion,
            puntaje: celda.puntaje,
          });
        }
      }
    } else if (tipo === 4) {
      for (const p of c.preguntas) {
        const idTipo = preguntas.find((t) => t.codigo === p.tipo)?.id;
        if (!idTipo) throw errorSolicitud(409, "Falta el tipo de pregunta en el catálogo.");
        const idPregunta = await fila("cuestionario_pregunta_modelo", base, p.id, {
          id_tipo_pregunta: idTipo,
          nombre: p.nombre,
          enunciado: p.enunciado,
          orden: p.orden,
          puntaje_maximo: p.puntaje_maximo,
        });
        for (const o of p.opciones)
          await fila("cuestionario_opcion_modelo", idPregunta, o.id, {
            texto: o.texto,
            orden: o.orden,
            es_correcta: o.es_correcta,
            puntaje: o.puntaje,
          });
      }
    } else {
      if (tipo === 1)
        for (const x of c.items)
          await fila("escala_compuesta_item_modelo", base, x.id, {
            indicador: x.indicador,
            orden: x.orden,
          });
      const tablaOpcion = tabla.replace("_modelo", "_opcion_modelo");
      for (const o of c.opciones)
        await fila(tablaOpcion, base, o.id, {
          etiqueta: o.etiqueta,
          orden: o.orden,
          puntaje: o.puntaje,
        });
    }
  }
  const guardados = new Map([[null, id]]);
  const orden = new Map();
  for (const [k, tabla] of niveles.entries()) {
    for (const n of nodos.filter((n) => n.data.nivel === k)) {
      const d = n.data;
      const padre = guardados.get(d.padre);
      if (!padre) conflicto();
      const datos = { posicion_x: n.position.x, posicion_y: n.position.y };
      if (k !== 2) datos.ponderacion = d.peso;
      if (k < 2) datos.nombre = d.nombre;
      if (k < 3) {
        datos.descripcion = d.descripcion;
        datos.orden = (orden.get(d.padre) ?? 0) + 1;
        orden.set(d.padre, datos.orden);
      }
      if (k === 2) {
        datos.min_puntaje_meta_individual = d.individual;
        datos.min_puntaje_meta_global = d.global;
      }
      if (k === 3) {
        datos.id_tipo_instrumento = instrumentos.find((t) => t.nombre === tipos[d.tipo].nombre)?.id;
        if (!datos.id_tipo_instrumento)
          throw errorSolicitud(409, "Falta el tipo de instrumento en el catálogo.");
        datos.rol_respondiente = d.rol;
        datos.con_evidencia = d.evidencia;
        datos.con_retroalimentacion = d.retro;
      }
      // Un UUID del editor es nuevo. Los nodos recuperados tienen prefijo de nivel.
      const match = /^([dcit])-(\d+)$/.exec(n.id);
      if (match && match[1] !== "dcit"[k]) conflicto();
      const clave = await fila(tabla, padre, match ? Number(match[2]) : null, datos);
      guardados.set(n.id, clave);
      if (k === 3) await contenido(clave, d.tipo, d.contenido);
    }
  }
  for (const tabla of Object.keys(padres).reverse()) {
    const ids = [...pendientes[tabla].keys()];
    if (ids.length)
      await cliente.query("DELETE FROM public." + tabla + " WHERE id = ANY($1::int[])", [ids]);
  }
}
