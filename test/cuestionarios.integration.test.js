import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

const nueva = (nombre = "Cuestionario", es_visible = false) => ({
  nombre,
  instrucciones: "Selecciona las respuestas que correspondan.",
  es_visible,
  preguntas: [
    {
      tipo: "VERDADERO_FALSO",
      nombre: "Pregunta binaria",
      enunciado: "La evaluación admite instrumentos.",
      puntaje_maximo: 40,
      opciones: ["Verdadero", "Falso"].map((texto, i) => ({
        texto,
        es_correcta: i === 0,
        puntaje: i === 0 ? 100 : 0,
      })),
    },
    {
      tipo: "SELECCION_UNICA",
      nombre: "Una respuesta",
      enunciado: "Selecciona una.",
      puntaje_maximo: 20,
      opciones: ["A", "B", "C", "D"].map((texto, i) => ({
        texto,
        es_correcta: i === 1,
        puntaje: i === 1 ? 100 : 0,
      })),
    },
    {
      tipo: "SELECCION_MULTIPLE",
      nombre: "Varias respuestas",
      enunciado: "Selecciona varias.",
      puntaje_maximo: 40,
      opciones: ["Primera", "Segunda", "Tercera", "Cuarta"].map((texto, i) => ({
        texto,
        es_correcta: i < 2,
        puntaje: [70, 30, 0, 0][i],
      })),
    },
  ],
});

test("Cuestionarios: migración, reglas, permisos y persistencia", async (t) => {
  process.env.SESSION_SECRET = "secreto-local-exclusivo-de-las-pruebas";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  const { default: app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origen = `http://127.0.0.1:${server.address().port}`,
    ruta = "/api/plantillas/cuestionarios";
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    (await import("../src/config/sesion.js")).almacenSesion.close();
    await bd.close();
  });
  async function pedir(metodo, url = ruta, datos, cookie) {
    const r = await fetch(origen + url, {
      method: metodo,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(datos === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(datos === undefined ? {} : { body: JSON.stringify(datos) }),
    });
    return {
      status: r.status,
      datos: r.status === 204 ? null : await r.json(),
      cookie: r.headers.get("set-cookie")?.split(";")[0],
    };
  }
  const admin = (
    await pedir("POST", "/api/auth/login", {
      correo: "admin@mdg.test",
      password: "AdminPrueba123!",
    })
  ).cookie;
  const usuario = (
    await pedir("POST", "/api/auth/login", {
      correo: "usuario@mdg.test",
      password: "UsuarioPrueba123!",
    })
  ).cookie;
  let publica, privada, propia;
  const obtener = async (id, cookie = admin) => {
    const r = await pedir("GET", `${ruta}/${id}`, undefined, cookie);
    assert.equal(r.status, 200);
    return r.datos.cuestionario;
  };

  await t.test(
    "migración repetible con preguntas anteriores y porcentajes exactos",
    async () => {
      assert.equal((await pedir("GET")).status, 401);
      assert.equal((await pedir("POST", ruta, nueva(), admin)).status, 409);
      await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
      await bd.exec(await leer("05_catalogo_instrumentos.sql"));
      await bd.exec(`INSERT INTO tipo_pregunta(codigo,nombre) VALUES('SELECCION_MULTIPLE','Anterior');
      INSERT INTO instrumento_plantilla(id_tipo_instrumento,id_creador) SELECT id,2 FROM tipo_instrumento WHERE nombre='Cuestionario';
      INSERT INTO cuestionario_plantilla(id_instrumento_plantilla,nombre,instrucciones) SELECT id,'Anterior','Instrucciones' FROM instrumento_plantilla;
      INSERT INTO cuestionario_pregunta_plantilla(id_cuestionario_plantilla,id_tipo_pregunta,enunciado,orden,puntaje_maximo) SELECT c.id,t.id,'Enunciado existente',1,100 FROM cuestionario_plantilla c CROSS JOIN tipo_pregunta t;
      INSERT INTO cuestionario_opcion_plantilla(id_cuestionario_pregunta_plantilla,texto,orden,es_correcta) SELECT p.id,'Opción ' || n,n,n<=3 FROM cuestionario_pregunta_plantilla p CROSS JOIN generate_series(1,4) n;`);
      const sql = await leer("06_cuestionario.sql");
      await bd.exec(sql);
      await bd.exec(sql);
      const p = (
        await bd.query("SELECT nombre FROM cuestionario_pregunta_plantilla")
      ).rows[0];
      assert.equal(p.nombre, "Enunciado existente");
      assert.deepEqual(
        (
          await bd.query(
            "SELECT puntaje::float8 FROM cuestionario_opcion_plantilla ORDER BY orden",
          )
        ).rows.map((o) => o.puntaje),
        [33.33, 33.33, 33.34, 0],
      );
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM tipo_pregunta")).rows[0]
          .n,
        3,
      );
      await bd.exec("DELETE FROM instrumento_plantilla");
    },
  );
  await t.test(
    "creación y validaciones del cuestionario completo",
    async () => {
      const cambios = [
        (d) => (d.nombre = ""),
        (d) => (d.instrucciones = ""),
        (d) => (d.preguntas = []),
        (d) => (d.preguntas[0].nombre = ""),
        (d) => (d.preguntas[0].tipo = "SI_NO"),
        (d) => (d.preguntas[0].opciones[0].texto = "Sí"),
        (d) => d.preguntas[0].opciones.pop(),
        (d) => (d.preguntas[0].puntaje_maximo = 41),
        (d) => (d.preguntas[0].puntaje_maximo = 39),
        (d) => (d.preguntas[0].puntaje_maximo = -1),
        (d) => (d.preguntas[0].puntaje_maximo = true),
        (d) => (d.preguntas[0].puntaje_maximo = 40.001),
        (d) => (d.preguntas[0].id = 999),
        (d) => (d.preguntas[0].opciones[0].id = 999),
        (d) => (d.preguntas[1].opciones[0].es_correcta = true),
        (d) => (d.preguntas[2].opciones[0].puntaje = 71),
        (d) => (d.preguntas[2].opciones[0].puntaje = "70.001"),
        (d) => (d.preguntas[2].opciones[3].puntaje = 10),
        (d) => (d.preguntas[2].opciones[0].es_correcta = "true"),
      ];
      for (const cambiar of cambios) {
        const d = nueva();
        cambiar(d);
        const r = await pedir("POST", ruta, d, admin);
        assert.equal(r.status, 400, r.datos.mensaje);
      }
      const d = nueva("Pública", true);
      d.id_creador = 9999;
      let r = await pedir("POST", ruta, d, admin);
      assert.equal(r.status, 201);
      publica = r.datos.cuestionario;
      assert.equal(publica.id_creador, 2);
      assert.deepEqual(
        publica.preguntas.map((p) => p.tipo),
        ["VERDADERO_FALSO", "SELECCION_UNICA", "SELECCION_MULTIPLE"],
      );
      assert.deepEqual(
        publica.preguntas[2].opciones.map((o) => o.puntaje),
        [70, 30, 0, 0],
      );
      privada = (await pedir("POST", ruta, nueva("Privada"), admin)).datos
        .cuestionario;
      propia = (await pedir("POST", ruta, nueva("Propia"), usuario)).datos
        .cuestionario;
      const decimal = nueva("Decimal");
      decimal.preguntas[0].puntaje_maximo = "40.01";
      decimal.preguntas[2].puntaje_maximo = "39.99";
      r = await pedir("POST", ruta, decimal, admin);
      assert.equal(r.status, 201);
      await pedir(
        "DELETE",
        `${ruta}/${r.datos.cuestionario.id}`,
        undefined,
        admin,
      );
    },
  );
  await t.test(
    "listados separados, lectura, propietario, administración y visibilidad",
    async () => {
      assert.deepEqual(
        new Set(
          (
            await pedir("GET", ruta, undefined, usuario)
          ).datos.cuestionarios.map((c) => c.id),
        ),
        new Set([publica.id, propia.id]),
      );
      assert.equal((await obtener(publica.id, usuario)).puede_editar, false);
      assert.equal(
        (await pedir("GET", `${ruta}/${privada.id}`, undefined, usuario))
          .status,
        404,
      );
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, publica, usuario)).status,
        403,
      );
      assert.equal(
        (await pedir("DELETE", `${ruta}/${publica.id}`, undefined, usuario))
          .status,
        403,
      );
      assert.equal(
        (await pedir("POST", ruta, nueva("Publicar", true), usuario)).status,
        403,
      );
      assert.equal(
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            { ...propia, es_visible: true },
            usuario,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            { ...propia, nombre: "Administrada" },
            admin,
          )
        ).status,
        200,
      );
      assert.equal((await obtener(propia.id)).id_creador, propia.id_creador);
      assert.deepEqual(
        (await pedir("GET", "/api/plantillas/rubricas", undefined, admin)).datos
          .rubricas,
        [],
      );
      assert.equal(
        (await pedir("GET", `${ruta}/abc`, undefined, admin)).status,
        400,
      );
    },
  );
  await t.test(
    "reordena sin cambiar IDs, inserta y elimina opciones y preguntas",
    async () => {
      const d = structuredClone(publica);
      d.preguntas.reverse();
      d.preguntas[0].opciones.reverse();
      let r = await pedir("PUT", `${ruta}/${publica.id}`, d, admin);
      assert.equal(r.status, 200);
      assert.deepEqual(
        r.datos.cuestionario.preguntas.map((p) => p.id),
        d.preguntas.map((p) => p.id),
      );
      assert.deepEqual(
        r.datos.cuestionario.preguntas[0].opciones.map((o) => o.id),
        d.preguntas[0].opciones.map((o) => o.id),
      );
      publica = r.datos.cuestionario;
      const nuevaOpcion = {
        texto: "Otra incorrecta",
        es_correcta: false,
        puntaje: 0,
      };
      d.preguntas[0].opciones.splice(1, 0, nuevaOpcion);
      r = await pedir("PUT", `${ruta}/${publica.id}`, d, admin);
      assert.equal(r.status, 200);
      assert.equal(r.datos.cuestionario.preguntas[0].opciones.length, 5);
      publica = r.datos.cuestionario;
      const reducida = structuredClone(publica);
      reducida.preguntas.pop();
      reducida.preguntas[0].puntaje_maximo = 80;
      reducida.preguntas[0].opciones.splice(1, 1);
      r = await pedir("PUT", `${ruta}/${publica.id}`, reducida, admin);
      assert.equal(r.status, 200);
      publica = r.datos.cuestionario;
      assert.equal(publica.preguntas.length, 2);
    },
  );
  await t.test(
    "rechaza IDs ajenos y revierte escrituras fallidas",
    async () => {
      for (const cambiar of [
        (d) => (d.preguntas[0].id = privada.preguntas[0].id),
        (d) =>
          (d.preguntas[0].opciones[0].id = privada.preguntas[0].opciones[0].id),
        (d) => (d.preguntas[0].opciones[0].id = d.preguntas[1].opciones[0].id),
      ]) {
        const d = structuredClone(publica);
        d.nombre = "No guardar";
        cambiar(d);
        const r = await pedir("PUT", `${ruta}/${publica.id}`, d, admin);
        assert.ok([400, 409].includes(r.status));
        assert.deepEqual(await obtener(publica.id), publica);
      }
      await bd.exec(`CREATE FUNCTION fallo_opcion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.texto='FALLAR' THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fallo_opcion BEFORE UPDATE ON cuestionario_opcion_plantilla FOR EACH ROW EXECUTE FUNCTION fallo_opcion();`);
      const d = structuredClone(publica);
      d.nombre = "Revertir";
      d.preguntas[1].opciones[2].texto = "FALLAR";
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, d, admin)).status,
        500,
      );
      assert.deepEqual(await obtener(publica.id), publica);
      await bd.exec(
        "DROP TRIGGER fallo_opcion ON cuestionario_opcion_plantilla; DROP FUNCTION fallo_opcion()",
      );
    },
  );
  await t.test("eliminación en cascada por administrador", async () => {
    for (const c of [publica, privada, propia])
      assert.equal(
        (await pedir("DELETE", `${ruta}/${c.id}`, undefined, admin)).status,
        204,
      );
    for (const tabla of [
      "instrumento_plantilla",
      "cuestionario_plantilla",
      "cuestionario_pregunta_plantilla",
      "cuestionario_opcion_plantilla",
    ])
      assert.equal(
        (await bd.query(`SELECT count(*)::int AS n FROM ${tabla}`)).rows[0].n,
        0,
      );
  });
});
