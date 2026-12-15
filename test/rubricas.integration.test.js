import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

test("Rúbricas: matriz, puntajes, permisos y persistencia transaccional", async (t) => {
  process.env.SESSION_SECRET = "secreto-local-exclusivo-de-las-pruebas";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  const { default: app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origen = `http://127.0.0.1:${server.address().port}`,
    ruta = "/api/plantillas/rubricas";
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    (await import("../src/config/sesion.js")).almacenSesion.close();
    await bd.close();
  });
  async function pedir(metodo, url = ruta, datos, cookie) {
    const res = await fetch(`${origen}${url}`, {
      method: metodo,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(datos === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(datos === undefined ? {} : { body: JSON.stringify(datos) }),
    });
    return {
      status: res.status,
      datos: res.status === 204 ? null : await res.json(),
      cookie: res.headers.get("set-cookie")?.split(";")[0],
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
  const nueva = (nombre = "Rúbrica de prueba", visible = false) => ({
    nombre,
    es_visible: visible,
    niveles: ["Inicial", "Regular", "Destacado"].map((encabezado) => ({
      encabezado,
    })),
    filas: [40, 60].map((max, i) => ({
      encabezado: `Aspecto ${i + 1}`,
      puntaje_max: max,
      celdas: [0, max / 2, max].map((puntaje, j) => ({
        descripcion: `Descripción ${i + 1}.${j + 1}`,
        puntaje,
      })),
    })),
  });
  const editar = (r) => ({
    nombre: r.nombre,
    niveles: r.niveles.map(({ id, encabezado }) => ({ id, encabezado })),
    filas: r.filas.map((f) => ({
      id: f.id,
      encabezado: f.encabezado,
      puntaje_max: f.puntaje_max,
      celdas: r.niveles.map((n) => {
        const c = f.celdas.find((c) => c.id_nivel === n.id);
        return { id: c.id, descripcion: c.descripcion, puntaje: c.puntaje };
      }),
    })),
  });
  const obtener = async (id, quien = admin) => {
    const r = await pedir("GET", `${ruta}/${id}`, undefined, quien);
    assert.equal(r.status, 200);
    return r.datos.rubrica;
  };
  let publica, privada, propia;
  await t.test("sesión, vínculo de persona y catálogo", async () => {
    assert.equal((await pedir("GET")).status, 401);
    assert.equal((await pedir("POST", ruta, nueva(), admin)).status, 409);
    await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
    assert.equal((await pedir("POST", ruta, nueva(), admin)).status, 409);
    await bd.exec(await leer("05_catalogo_instrumentos.sql"));
  });
  await t.test(
    "rechaza estructura incompleta y puntajes inválidos; admite sumas de celdas mayores al máximo",
    async () => {
      const cambios = [
        (d) => {
          d.nombre = "";
        },
        (d) => {
          d.nombre = "x".repeat(151);
        },
        (d) => {
          d.niveles = d.niveles.slice(0, 1);
        },
        (d) => {
          d.filas = [];
        },
        (d) => {
          d.niveles[0].encabezado = " ";
        },
        (d) => {
          d.filas[0].encabezado = "x".repeat(201);
        },
        (d) => {
          d.filas[0].celdas.pop();
        },
        (d) => {
          d.filas[0].celdas[0].descripcion = "";
        },
        (d) => {
          d.filas[0].puntaje_max = 0;
        },
        (d) => {
          d.filas[0].puntaje_max = 41;
        },
        (d) => {
          d.filas[0].celdas[2].puntaje = 41;
        },
        (d) => {
          d.filas[0].celdas[1].puntaje = -1;
        },
        (d) => {
          d.filas[0].celdas[1].puntaje = 1.001;
        },
        (d) => {
          d.filas[0].celdas[1].puntaje = true;
        },
        (d) => {
          d.filas[0].celdas[0].puntaje = 21;
        },
        (d) => {
          d.es_visible = "true";
        },
        (d) => {
          d.filas[0].id = 1;
        },
        (d) => {
          d.niveles[0].id = -1;
        },
        (d) => {
          d.filas[0].celdas[0].id = 100;
        },
      ];
      for (const cambiar of cambios) {
        const d = nueva();
        cambiar(d);
        assert.equal((await pedir("POST", ruta, d, admin)).status, 400);
      }
      assert.equal((await pedir("POST", ruta, [], admin)).status, 400);
      assert.equal((await pedir("POST", ruta, null, admin)).status, 400);
      const d = nueva("Compartida", true);
      d.id_creador = 99999;
      d.filas.forEach((f) => {
        f.orden = 999;
      });
      d.niveles.forEach((n) => {
        n.orden = 999;
      });
      const r = await pedir("POST", ruta, d, admin);
      assert.equal(r.status, 201);
      publica = r.datos.rubrica;
      assert.deepEqual(
        publica.filas.map((f) => f.orden),
        [1, 2],
      );
      assert.deepEqual(
        publica.niveles.map((n) => n.orden),
        [1, 2, 3],
      );
      assert.deepEqual(
        publica.filas[0].celdas.map((c) => c.puntaje),
        [0, 20, 40],
      );
      const me = (await pedir("GET", "/api/auth/me", undefined, admin)).datos
        .usuario;
      assert.equal(publica.id_creador, me.id_persona);
      assert.notEqual(publica.id_creador, me.id);
      privada = (await pedir("POST", ruta, nueva("Privada"), admin)).datos
        .rubrica;
      propia = (await pedir("POST", ruta, nueva("Propia"), usuario)).datos
        .rubrica;
    },
  );
  await t.test(
    "listado exclusivo y permisos por creador, visibilidad y administrador",
    async () => {
      assert.deepEqual(
        new Set(
          (await pedir("GET", ruta, undefined, usuario)).datos.rubricas.map(
            (r) => r.id,
          ),
        ),
        new Set([publica.id, propia.id]),
      );
      assert.equal(
        (await pedir("GET", ruta, undefined, admin)).datos.rubricas.length,
        3,
      );
      assert.equal((await obtener(publica.id, usuario)).puede_editar, false);
      assert.equal(
        (await pedir("GET", `${ruta}/${privada.id}`, undefined, usuario))
          .status,
        404,
      );
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, editar(publica), usuario))
          .status,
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
            { ...editar(propia), es_visible: true },
            usuario,
          )
        ).status,
        403,
      );
      const administrada = await pedir(
        "PUT",
        `${ruta}/${propia.id}`,
        { ...editar(propia), nombre: "Editada por administrador" },
        admin,
      );
      assert.equal(administrada.status, 200);
      assert.equal(administrada.datos.rubrica.id_creador, propia.id_creador);
      for (const escala of ["escalas-simples", "escalas-compuestas"])
        assert.deepEqual(
          (await pedir("GET", `/api/plantillas/${escala}`, undefined, admin))
            .datos.escalas,
          [],
        );
      assert.equal(
        (await pedir("GET", `${ruta}/abc`, undefined, admin)).status,
        400,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/9999`, undefined, admin)).status,
        404,
      );
    },
  );
  await t.test(
    "conserva IDs de filas, niveles y celdas al reordenar",
    async () => {
      const d = editar(publica);
      d.filas.reverse();
      d.niveles.reverse();
      d.filas.forEach((f) => {
        f.celdas.reverse();
        f.celdas.forEach((c, i) => {
          c.puntaje = (i * f.puntaje_max) / 2;
        });
      });
      const r = await pedir("PUT", `${ruta}/${publica.id}`, d, admin);
      assert.equal(r.status, 200);
      const nueva = r.datos.rubrica;
      assert.deepEqual(
        nueva.niveles.map((n) => n.id),
        publica.niveles.map((n) => n.id).reverse(),
      );
      assert.deepEqual(
        nueva.filas.map((f) => f.id),
        publica.filas.map((f) => f.id).reverse(),
      );
      for (const f of nueva.filas)
        for (const c of f.celdas) {
          const anterior = publica.filas
            .find((a) => a.id === f.id)
            .celdas.find((a) => a.id_nivel === c.id_nivel);
          assert.equal(c.id, anterior.id);
          assert.equal(c.descripcion, anterior.descripcion);
        }
      publica = nueva;
    },
  );
  await t.test(
    "rechaza IDs ajenos o una celda de otra intersección y revierte cambios",
    async () => {
      for (const alterar of [
        (d) => {
          d.niveles[0].id = privada.niveles[0].id;
        },
        (d) => {
          d.filas[0].id = privada.filas[0].id;
        },
        (d) => {
          d.filas[0].celdas[0].id = privada.filas[0].celdas[0].id;
        },
        (d) => {
          const cs = d.filas[0].celdas;
          [cs[0].id, cs[1].id] = [cs[1].id, cs[0].id];
        },
      ]) {
        const d = editar(publica);
        d.nombre = "No debe guardarse";
        alterar(d);
        assert.equal(
          (await pedir("PUT", `${ruta}/${publica.id}`, d, admin)).status,
          409,
        );
        assert.deepEqual(await obtener(publica.id), publica);
      }
      const duplicada = editar(publica);
      duplicada.niveles[1].id = duplicada.niveles[0].id;
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, duplicada, admin)).status,
        400,
      );
      await bd.exec(
        `CREATE FUNCTION rechazar_prueba_celda() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.descripcion = 'FALLAR' THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END $$; CREATE TRIGGER prueba_celda BEFORE UPDATE ON rubrica_celda_plantilla FOR EACH ROW EXECUTE FUNCTION rechazar_prueba_celda();`,
      );
      const falla = editar(publica);
      falla.nombre = "Revertir";
      falla.filas[1].celdas[2].descripcion = "FALLAR";
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, falla, admin)).status,
        500,
      );
      assert.deepEqual(await obtener(publica.id), publica);
      await bd.exec(
        "DROP TRIGGER prueba_celda ON rubrica_celda_plantilla; DROP FUNCTION rechazar_prueba_celda();",
      );
    },
  );
  await t.test(
    "inserta y elimina niveles, mantiene la matriz completa y acepta decimales",
    async () => {
      const d = editar(publica);
      d.niveles.splice(1, 0, { encabezado: "En desarrollo" });
      d.filas.forEach((f) =>
        f.celdas.splice(1, 0, { descripcion: "Nuevo nivel", puntaje: 10.25 }),
      );
      let r = await pedir("PUT", `${ruta}/${publica.id}`, d, admin);
      assert.equal(r.status, 200);
      assert.equal(r.datos.rubrica.niveles.length, 4);
      assert.ok(r.datos.rubrica.filas.every((f) => f.celdas.length === 4));
      assert.equal(r.datos.rubrica.filas[0].celdas[1].puntaje, 10.25);
      const reducida = editar(r.datos.rubrica);
      reducida.niveles.splice(1, 1);
      reducida.filas.forEach((f) => f.celdas.splice(1, 1));
      r = await pedir("PUT", `${ruta}/${publica.id}`, reducida, admin);
      assert.equal(r.status, 200);
      publica = r.datos.rubrica;
      assert.equal(publica.niveles.length, 3);
    },
  );
  await t.test("eliminación por administrador y cascada completa", async () => {
    for (const r of [publica, privada, propia])
      assert.equal(
        (await pedir("DELETE", `${ruta}/${r.id}`, undefined, admin)).status,
        204,
      );
    for (const tabla of [
      "instrumento_plantilla",
      "rubrica_plantilla",
      "rubrica_fila_plantilla",
      "rubrica_nivel_plantilla",
      "rubrica_celda_plantilla",
    ])
      assert.equal(
        (await bd.query(`SELECT count(*)::int AS n FROM ${tabla}`)).rows[0].n,
        0,
      );
  });
});
