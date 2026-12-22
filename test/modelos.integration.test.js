import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

const escala = {
  nombre: "Frecuencia",
  indicador: "Presenta el plan",
  sentido: "descendente",
  opciones: [{ etiqueta: "Siempre" }, { etiqueta: "Nunca" }],
};
const contenidos = [
  escala,
  {
    nombre: "Práctica",
    sentido: "ascendente",
    items: [{ indicador: "Primero" }, { indicador: "Segundo" }],
    opciones: [{ etiqueta: "No" }, { etiqueta: "Sí" }],
  },
  {
    nombre: "Exposición",
    niveles: [{ encabezado: "Bajo" }, { encabezado: "Alto" }],
    filas: [60, 40].map((puntaje_max, i) => ({
      encabezado: "Fila " + i,
      puntaje_max,
      celdas: [
        { descripcion: "Incompleto", puntaje: 0 },
        { descripcion: "Completo", puntaje: puntaje_max },
      ],
    })),
  },
  {
    nombre: "Lista",
    indicador: "Participa",
    opciones: [
      { etiqueta: "Sí", puntaje: 100 },
      { etiqueta: "No", puntaje: 0 },
    ],
  },
  {
    nombre: "Conocimientos",
    instrucciones: "Marca las correctas",
    preguntas: [
      {
        nombre: "Selección",
        tipo: "SELECCION_MULTIPLE",
        enunciado: "Elige dos.",
        puntaje_maximo: 50,
        opciones: [70, 30, 0].map((puntaje, i) => ({
          texto: "Opción " + i,
          es_correcta: puntaje > 0,
          puntaje,
        })),
      },
      {
        nombre: "Una",
        tipo: "SELECCION_UNICA",
        enunciado: "Elige una.",
        puntaje_maximo: 30,
        opciones: [100, 0].map((puntaje, i) => ({
          texto: "Única " + i,
          es_correcta: puntaje > 0,
          puntaje,
        })),
      },
      {
        nombre: "VF",
        tipo: "VERDADERO_FALSO",
        enunciado: "Evalúa.",
        puntaje_maximo: 20,
        opciones: [
          { texto: "Verdadero", es_correcta: true, puntaje: 100 },
          { texto: "Falso", es_correcta: false, puntaje: 0 },
        ],
      },
    ],
  },
];
const nodo = (id, nivel, padre, datos) => ({
  id,
  type: "bloque",
  position: { x: nivel * 200 - 15.875, y: nivel * 20.25 },
  data: { nivel, padre, ...datos },
});
function estructura() {
  return [
    nodo("dim", 0, null, { nombre: "Docencia", peso: 100 }),
    nodo("cri", 1, "dim", { nombre: "Criterio", peso: 100 }),
    ...contenidos.flatMap((contenido, i) => [
      nodo("ind" + i, 2, "cri", { descripcion: "Indicador " + i, individual: 75.25, global: 0 }),
      nodo("ins" + i, 3, "ind" + i, {
        tipo: i,
        contenido: structuredClone(contenido),
        peso: 20,
        rol: i === 3 ? "Evaluado" : "Evaluador",
        evidencia: i === 0,
        retro: i === 1,
      }),
    ]),
  ];
}
test("Modelos de evaluación en PostgreSQL embebido y Express", async (t) => {
  process.env.SESSION_SECRET = "prueba-efimera-de-modelos";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  for (const archivo of [
    "04_vincular_usuarios_persona.sql",
    "05_catalogo_instrumentos.sql",
    "06_cuestionario.sql",
    "07_lista_cotejo.sql",
  ])
    await bd.exec(await leer(archivo));
  await bd.exec(await leer("08_facultades.sql"));
  await bd.exec(await leer("08_facultades.sql"));
  const asignadas = (
    await bd.query(
      "SELECT p.nombre, count(*)::int AS total FROM persona p JOIN persona_facultad pf ON pf.id_persona=p.id GROUP BY p.id",
    )
  ).rows;
  assert.deepEqual(asignadas, [{ nombre: "Usuario de prueba", total: 5 }]);
  const ingenieria = (await bd.query("SELECT id FROM facultad WHERE nombre='Ingeniería'")).rows[0].id;
  await t.test("Facultades sin duplicados y pertenencia exclusiva de la persona de prueba", async () => {
    assert.equal((await bd.query("SELECT count(*)::int AS total FROM facultad")).rows[0].total, 5);
    assert.equal(
      (await bd.query("SELECT count(*)::int AS total FROM persona_facultad WHERE es_principal")).rows[0]
        .total,
      0,
    );
    const {
      rows: [{ id_persona }],
    } = await bd.query("SELECT id_persona FROM usuario WHERE correo='usuario@mdg.test'");
    await bd.query("UPDATE persona SET nombre='Usuario Prueba' WHERE id=$1", [id_persona]);
    await bd.query("DELETE FROM persona_facultad WHERE id_persona=$1", [id_persona]);
    await bd.exec(await leer("08_facultades.sql"));
    const vinculos = (await bd.query("SELECT id_persona FROM persona_facultad")).rows;
    assert.equal(vinculos.length, 5);
    assert.ok(vinculos.every((f) => f.id_persona === id_persona));
  });
  const contar = async (tabla) =>
    Number((await bd.query("SELECT count(*) AS total FROM public." + tabla)).rows[0].total);
  const tablas = async () =>
    (await bd.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(
      (t) => t.tablename,
    );
  const antes = await tablas();
  await bd.exec(await leer("09_modelos_evaluacion.sql"));
  const nuevas = (await tablas()).filter((x) => !antes.includes(x));
  assert.equal(nuevas.length, 19);
  const { default: app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    (await import("../src/config/sesion.js")).almacenSesion.close();
    await bd.close();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  async function pedir(method, ruta, cookie, body, rev, status = 200) {
    const r = await fetch(base + ruta, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...(rev ? { "If-Match": '"' + rev + '"' } : {}),
      },
      body: JSON.stringify(body),
    });
    const datos = r.status === 204 ? null : await r.json();
    assert.equal(r.status, status, method + " " + ruta + " " + JSON.stringify(datos)?.slice(0, 200));
    return { datos, cookie: r.headers.get("set-cookie")?.split(";")[0] };
  }
  const admin = (
    await pedir("POST", "/auth/login", null, { correo: "admin@mdg.test", password: "AdminPrueba123!" })
  ).cookie;
  const user = (
    await pedir("POST", "/auth/login", null, {
      correo: "usuario@mdg.test",
      password: "UsuarioPrueba123!",
    })
  ).cookie;
  const crear = async (usuario, datos, status = 201) =>
    (await pedir("POST", "/modelos", usuario, datos, null, status)).datos.modelo;
  const ver = async (id, usuario = user, status = 200) =>
    (await pedir("GET", "/modelos/" + id, usuario, undefined, null, status)).datos.modelo;
  let m, ruta, util;
  await t.test("Sesión, persona, facultad y visibilidad", async () => {
    await pedir("GET", "/modelos", null, undefined, null, 401);
    await crear(user, { nombre: "Otra", es_visible: true }, 403);
    await crear(admin, { nombre: "Publicar", publicado: true }, 400);
    await crear(user, { nombre: "  " }, 400);
    await crear(user, { nombre: "Unidad", id_facultad: 33 }, 400);
    assert.equal((await pedir("GET", "/modelos/facultades", user)).datos.facultades.length, 5);
    m = await crear(user, { nombre: "Evaluación", id_facultad: ingenieria });
    ruta = "/modelos/" + m.id;
    assert.equal(m.publicado, false);
    assert.equal(m.configurado, false);
    assert.equal(m.facultad, "Ingeniería");
    assert.equal(m.id_creador, (await pedir("GET", "/auth/me", user)).datos.usuario.id_persona);
    const ajeno = await crear(admin, { nombre: "Privado" });
    await ver(ajeno.id, user, 404);
    assert.equal((await pedir("GET", "/modelos", user)).datos.modelos.length, 1);
    await pedir("DELETE", "/modelos/" + ajeno.id, admin, undefined, ajeno.revision, 204);
    const plantilla = (
      await pedir(
        "POST",
        "/plantillas/escalas-simples",
        admin,
        { ...escala, es_visible: true },
        null,
        201,
      )
    ).datos.escala;
    util = plantilla.id;
  });
  const guardar = async (
    lista,
    modo = "configuracion",
    status = 200,
    revision = m.revision,
    actor = user,
  ) => (await pedir("PUT", ruta + "/" + modo, actor, { nodos: lista }, revision, status)).datos.modelo;
  await t.test("Borradores parciales, recuperación, descarte y edición simultánea", async () => {
    const rev = m.revision;
    m = await guardar([nodo("temporal", 1, null, { peso: 125 })], "borrador");
    assert.notEqual(m.revision, rev);
    assert.equal((await ver(m.id)).borrador[0].data.peso, 125);
    await guardar([], "borrador", 409, rev);
    m = (await pedir("DELETE", ruta + "/borrador", user, undefined, m.revision)).datos.modelo;
    assert.equal(m.borrador, null);
    assert.equal((await ver(m.id)).config, null);
  });
  await t.test("Validación de vínculos, metas, pesos, roles y los cinco contenidos", async () => {
    for (const alterar of [
      (n) => n.pop(),
      (n) => (n[0].data.peso = 99.99),
      (n) => (n[1].data.peso = 0),
      (n) => (n[3].data.peso = 20.01),
      (n) => (n[2].data.global = 100.01),
      (n) => (n[5].data.padre = "ind0"),
      (n) => (n[1].data.padre = null),
      (n) => (n[9].data.evidencia = true),
      (n) => (n[3].data.rol = "Otro"),
      (n) => n[3].data.contenido.opciones.pop(),
      (n) => n[5].data.contenido.items.pop(),
      (n) => (n[7].data.contenido.filas[0].celdas[1].puntaje = 61),
      (n) => (n[9].data.contenido.opciones[1].puntaje = 100),
      (n) => (n[11].data.contenido.preguntas[0].opciones[0].puntaje = 65),
      (n) => (n[2].id = "dim"),
      (n) => (n[1].position.x = null),
    ]) {
      const n = estructura();
      alterar(n);
      await guardar(n, "configuracion", 400);
    }
    assert.equal(await contar("dimension_modelo"), 0);
  });
  await t.test(
    "Configuración relacional, IDs, coordenadas y cuestionarios con reparto 70/30",
    async () => {
      const lista = estructura();
      m = await guardar(lista, "borrador");
      m = await guardar((await ver(m.id)).borrador);
      m = await ver(m.id);
      for (const tabla of nuevas) assert.ok((await contar(tabla)) > 0, tabla);
      assert.equal(m.configurado, true);
      assert.equal(m.borrador, null);
      assert.deepEqual(
        m.config.map((x) => x.position),
        lista.map((x) => x.position),
      );
      assert.equal(m.config[2].data.individual, 75.25);
      assert.deepEqual(
        m.config[3].data.contenido.opciones.map((x) => x.puntaje),
        [100, 0],
      );
      const pregunta = m.config[11].data.contenido.preguntas[0];
      assert.equal(pregunta.nombre, "Selección");
      assert.deepEqual(
        pregunta.opciones.map((o) => o.puntaje),
        [70, 30, 0],
      );
      const ids = m.config.map((n) => n.id);
      const editada = structuredClone(m.config);
      editada[3].data.contenido.nombre = "Cambio en copia";
      editada[3].data.contenido.opciones.reverse();
      editada[7].data.contenido.filas.reverse();
      editada[11].data.contenido.preguntas.reverse();
      editada[11].data.contenido.preguntas[2].opciones.reverse();
      editada[0].position.y = -22.5;
      editada.splice(2, 0, ...editada.splice(10, 2));
      await guardar(editada);
      const nuevo = await ver(m.id);
      assert.deepEqual(
        nuevo.config.map((x) => x.id),
        editada.map((x) => x.id),
      );
      assert.equal(nuevo.config[0].position.y, -22.5);
      assert.equal(nuevo.config[9].data.contenido.filas[0].id, m.config[7].data.contenido.filas[1].id);
      assert.equal(
        nuevo.config[5].data.contenido.opciones[0].id,
        m.config[3].data.contenido.opciones[1].id,
      );
      assert.equal(nuevo.config[3].data.contenido.preguntas[2].id, pregunta.id);
      assert.equal(nuevo.config[5].id, ids[3]);
      assert.equal(
        (await pedir("GET", "/plantillas/escalas-simples/" + util, admin)).datos.escala.nombre,
        escala.nombre,
      );
      m = nuevo;
    },
  );
  await t.test(
    "Un intercambio de instrumentos mantiene sus IDs y las filas correspondientes",
    async () => {
      const editada = structuredClone(m.config);
      const a = editada[3],
        b = editada[5];
      [a.data.padre, b.data.padre] = [b.data.padre, a.data.padre];
      await guardar(editada);
      const nuevo = await ver(m.id);
      assert.equal(nuevo.config[3].id, b.id);
      assert.equal(nuevo.config[5].id, a.id);
      assert.equal(nuevo.config[3].data.contenido.id, b.data.contenido.id);
      await guardar(m.config, "configuracion", 200, nuevo.revision);
      m = await ver(m.id);
    },
  );
  await t.test("Rollback ante ID ajeno y recuperación del último modelo válido", async () => {
    const rota = structuredClone(m.config);
    rota[0].data.nombre = "Nunca debe quedar";
    rota.at(-1).data.contenido.opciones[1].id = 999999;
    await guardar(rota, "configuracion", 409);
    assert.deepEqual(await ver(m.id), m);
    await guardar([nodo("x", 1, null, {})], "borrador");
    const borrador = await ver(m.id);
    assert.deepEqual(borrador.config, m.config);
    assert.equal(borrador.borrador.length, 1);
    m = borrador;
  });
  await t.test("Cambio de tipo, traslado de ramas y eliminación sin residuos", async () => {
    const datos = structuredClone(m.config);
    datos[5].data.tipo = 3;
    datos[5].data.contenido = structuredClone(contenidos[3]);
    datos[1].data.padre = "nueva";
    datos.shift();
    datos.unshift(nodo("nueva", 0, null, { nombre: "Otra dimensión", peso: 100 }));
    await guardar(datos);
    assert.equal(await contar("escala_simple_modelo"), 0);
    assert.equal(await contar("lista_cotejo_modelo"), 2);
    const editar = await ver(m.id);
    assert.equal(m.config[1].id, editar.config[1].id);
    assert.equal(editar.borrador, null);
    const cambio = (
      await pedir("PUT", ruta, admin, { nombre: "Ajuste", es_visible: true }, editar.revision)
    ).datos.modelo;
    assert.equal(cambio.id_creador, m.id_creador);
    await pedir("DELETE", ruta, user, undefined, cambio.revision, 204);
    for (const tabla of nuevas) assert.equal(await contar(tabla), 0, tabla);
    assert.equal(await contar("escala_simple_plantilla"), 1);
  });
  await t.test(
    "Lectura de modelos compartidos y bloqueo de publicados incluso para administrador",
    async () => {
      m = await crear(admin, { nombre: "Visible", es_visible: true });
      ruta = "/modelos/" + m.id;
      m = await guardar(estructura(), "configuracion", 200, m.revision, admin);
      m = await guardar([], "borrador", 200, m.revision, admin);
      const visible = await ver(m.id);
      assert.equal(visible.puede_editar, false);
      assert.equal(visible.borrador, null);
      assert.equal(visible.tiene_borrador, false);
      assert.equal(visible.config.length, 12);
      await guardar([], "borrador", 403);
      await pedir("DELETE", ruta, user, undefined, m.revision, 403);
      await pedir("PUT", ruta, admin, { nombre: "Visible", publicado: true }, m.revision, 400);
      // Solo en esta BD efímera se simula el estado para probar la inmutabilidad.
      await bd.query("UPDATE modelo_evaluacion SET publicado=true WHERE id=$1", [m.id]);
      m = await ver(m.id, admin);
      assert.equal(m.puede_eliminar, false);
      assert.equal(m.borrador, null);
      for (const [metodo, sufijo] of [
        ["PUT", ""],
        ["DELETE", ""],
        ["PUT", "/configuracion"],
        ["PUT", "/borrador"],
        ["DELETE", "/borrador"],
      ])
        await pedir(
          metodo,
          ruta + sufijo,
          admin,
          { nombre: "Cambiar", nodos: estructura() },
          m.revision,
          409,
        );
    },
  );
});
