import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

const nueva = (nombre = "Lista de cotejo", es_visible = false) => ({
  nombre,
  indicador: "Cumple con las actividades planificadas.",
  es_visible,
  opciones: [
    { etiqueta: "Cumple", puntaje: 100 },
    { etiqueta: "No cumple", puntaje: 0 },
  ],
});

test("Lista de cotejo: binaria, permisos, orden e integridad", async (t) => {
  process.env.SESSION_SECRET = "secreto-local-exclusivo-de-las-pruebas";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  const { default: app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origen = `http://127.0.0.1:${server.address().port}`,
    ruta = "/api/plantillas/listas-cotejo";
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    (await import("../src/config/sesion.js")).almacenSesion.close();
    await bd.close();
  });
  async function pedir(method, url = ruta, datos, cookie) {
    const r = await fetch(origen + url, {
      method,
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
  const comun = (
    await pedir("POST", "/api/auth/login", {
      correo: "usuario@mdg.test",
      password: "UsuarioPrueba123!",
    })
  ).cookie;
  const obtener = async (id, usuario = admin) => {
    const r = await pedir("GET", `${ruta}/${id}`, undefined, usuario);
    assert.equal(r.status, 200);
    return r.datos.lista;
  };
  let publica, privada, propia;
  await t.test("sesión, persona, catálogo y migración repetible", async () => {
    assert.equal((await pedir("GET")).status, 401);
    assert.equal((await pedir("POST", ruta, nueva(), admin)).status, 409);
    await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
    assert.equal((await pedir("POST", ruta, nueva(), admin)).status, 409);
    const sql = await leer("07_lista_cotejo.sql");
    await bd.exec(sql);
    await bd.exec(sql);
    assert.equal(
      (
        await bd.query(
          "SELECT count(*)::int n FROM tipo_instrumento WHERE nombre='Lista de cotejo'",
        )
      ).rows[0].n,
      1,
    );
  });
  await t.test("exige dos etiquetas distintas y puntajes 100/0", async () => {
    const cambios = [
      (d) => (d.nombre = ""),
      (d) => (d.indicador = ""),
      (d) => (d.nombre = "a".repeat(151)),
      (d) => (d.es_visible = "true"),
      (d) => (d.opciones = []),
      (d) => d.opciones.pop(),
      (d) => d.opciones.push({ etiqueta: "Tal vez", puntaje: 50 }),
      (d) => (d.opciones[0].etiqueta = " "),
      (d) => (d.opciones[0].etiqueta = "a".repeat(201)),
      (d) => (d.opciones[1].etiqueta = " CUMPLE "),
      (d) => (d.opciones[0].puntaje = 50),
      (d) => (d.opciones[0].puntaje = true),
      (d) => (d.opciones[0].puntaje = "100"),
      (d) => (d.opciones[1].puntaje = 100),
      (d) => (d.opciones[0].puntaje = 0),
      (d) => (d.opciones[0].id = 999),
      (d) => (d.opciones[0].id = -1),
      (d) => (d.opciones[0].puntaje = 100.01),
    ];
    for (const cambiar of cambios) {
      const d = nueva();
      cambiar(d);
      assert.equal((await pedir("POST", ruta, d, admin)).status, 400);
    }
    const d = nueva("Pública", true);
    d.id_creador = 999;
    d.opciones.forEach((o) => (o.orden = 5));
    const r = await pedir("POST", ruta, d, admin);
    assert.equal(r.status, 201);
    publica = r.datos.lista;
    assert.equal(publica.id_creador, 2);
    assert.deepEqual(
      publica.opciones.map((o) => o.orden),
      [1, 2],
    );
    privada = (await pedir("POST", ruta, nueva("Privada"), admin)).datos.lista;
    propia = (await pedir("POST", ruta, nueva("Propia"), comun)).datos.lista;
  });
  await t.test("permisos, visibilidad y listado separado", async () => {
    assert.deepEqual(
      new Set(
        (await pedir("GET", ruta, undefined, comun)).datos.listas.map(
          (l) => l.id,
        ),
      ),
      new Set([publica.id, propia.id]),
    );
    assert.equal((await obtener(publica.id, comun)).puede_editar, false);
    assert.equal(
      (await pedir("GET", `${ruta}/${privada.id}`, undefined, comun)).status,
      404,
    );
    assert.equal(
      (await pedir("PUT", `${ruta}/${publica.id}`, publica, comun)).status,
      403,
    );
    assert.equal(
      (await pedir("DELETE", `${ruta}/${publica.id}`, undefined, comun)).status,
      403,
    );
    assert.equal(
      (await pedir("POST", ruta, nueva("Publicar", true), comun)).status,
      403,
    );
    assert.equal(
      (
        await pedir(
          "PUT",
          `${ruta}/${propia.id}`,
          { ...propia, es_visible: true },
          comun,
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
      (await pedir("GET", "/api/plantillas/escalas-simples", undefined, admin))
        .datos.escalas,
      [],
    );
    assert.deepEqual(
      (await pedir("GET", "/api/plantillas/cuestionarios", undefined, admin))
        .datos.cuestionarios,
      [],
    );
  });
  await t.test(
    "reordena y cambia la correcta sin cambiar los ID ni perder etiquetas",
    async () => {
      const d = structuredClone(publica);
      d.opciones.reverse();
      let r = await pedir("PUT", `${ruta}/${d.id}`, d, admin);
      assert.equal(r.status, 200);
      assert.deepEqual(
        r.datos.lista.opciones.map((o) => o.id),
        d.opciones.map((o) => o.id),
      );
      assert.deepEqual(
        r.datos.lista.opciones.map((o) => o.puntaje),
        [0, 100],
      );
      publica = r.datos.lista;
      const cambio = structuredClone(publica);
      cambio.opciones[0].puntaje = 100;
      cambio.opciones[1].puntaje = 0;
      r = await pedir("PUT", `${ruta}/${cambio.id}`, cambio, admin);
      assert.equal(r.status, 200);
      assert.deepEqual(
        r.datos.lista.opciones.map((o) => o.id),
        cambio.opciones.map((o) => o.id),
      );
      assert.deepEqual(
        r.datos.lista.opciones.map((o) => o.puntaje),
        [100, 0],
      );
      publica = r.datos.lista;
    },
  );
  await t.test(
    "rechaza reemplazar, duplicar o tomar opciones de otra lista",
    async () => {
      for (const cambiar of [
        (d) => (d.opciones[0].id = privada.opciones[0].id),
        (d) => delete d.opciones[0].id,
        (d) => (d.opciones[1].id = d.opciones[0].id),
      ]) {
        const d = structuredClone(publica);
        cambiar(d);
        d.nombre = "No guardar";
        assert.ok(
          [400, 409].includes(
            (await pedir("PUT", `${ruta}/${d.id}`, d, admin)).status,
          ),
        );
        assert.deepEqual(await obtener(publica.id), publica);
      }
    },
  );
  await t.test("restricciones SQL y reversión transaccional", async () => {
    await assert.rejects(
      bd.query(
        "UPDATE lista_cotejo_opcion_plantilla SET puntaje=50 WHERE id=$1",
        [publica.opciones[0].id],
      ),
    );
    await assert.rejects(
      bd.query("UPDATE lista_cotejo_opcion_plantilla SET orden=3 WHERE id=$1", [
        publica.opciones[0].id,
      ]),
    );
    await assert.rejects(
      bd.query(
        "UPDATE lista_cotejo_opcion_plantilla SET puntaje=100 WHERE id_lista_cotejo_plantilla=$1",
        [publica.id],
      ),
    );
    await bd.exec(`CREATE FUNCTION fallo_cotejo() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.etiqueta='FALLAR' THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fallo_cotejo BEFORE UPDATE ON lista_cotejo_opcion_plantilla FOR EACH ROW EXECUTE FUNCTION fallo_cotejo();`);
    const d = structuredClone(publica);
    d.nombre = "Revertir";
    d.opciones[1].etiqueta = "FALLAR";
    assert.equal((await pedir("PUT", `${ruta}/${d.id}`, d, admin)).status, 500);
    assert.deepEqual(await obtener(publica.id), publica);
    await bd.exec(
      "DROP TRIGGER fallo_cotejo ON lista_cotejo_opcion_plantilla; DROP FUNCTION fallo_cotejo()",
    );
  });
  await t.test("eliminación y cascada por administrador", async () => {
    for (const l of [publica, privada, propia])
      assert.equal(
        (await pedir("DELETE", `${ruta}/${l.id}`, undefined, admin)).status,
        204,
      );
    for (const tabla of [
      "instrumento_plantilla",
      "lista_cotejo_plantilla",
      "lista_cotejo_opcion_plantilla",
    ])
      assert.equal(
        (await bd.query(`SELECT count(*)::int n FROM ${tabla}`)).rows[0].n,
        0,
      );
  });
});
