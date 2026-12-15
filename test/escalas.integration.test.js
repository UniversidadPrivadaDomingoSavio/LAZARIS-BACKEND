import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

test("Sesiones, permisos, migraciones y CRUD de escalas simples", async (t) => {
  process.env.SESSION_SECRET = "secreto-local-exclusivo-de-las-pruebas";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  const { default: app } = await import("../src/app.js");
  const servidor = app.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const origen = `http://127.0.0.1:${servidor.address().port}`;
  const ruta = "/api/plantillas/escalas-simples";
  t.after(async () => {
    servidor.closeAllConnections();
    await new Promise((resolve) => servidor.close(resolve));
    const { almacenSesion } = await import("../src/config/sesion.js");
    almacenSesion.close();
    await bd.close();
  });

  async function pedir(metodo, direccion = ruta, datos, cookie) {
    const respuesta = await fetch(`${origen}${direccion}`, {
      method: metodo,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(datos !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(datos !== undefined ? { body: JSON.stringify(datos) } : {}),
    });
    return {
      status: respuesta.status,
      datos: respuesta.status === 204 ? null : await respuesta.json(),
      cookie: respuesta.headers.get("set-cookie")?.split(";")[0],
    };
  }
  async function ingresar(correo, password) {
    const resultado = await pedir("POST", "/api/auth/login", {
      correo,
      password,
    });
    assert.equal(resultado.status, 200);
    assert.ok(resultado.cookie);
    return resultado.cookie;
  }
  const admin = await ingresar("admin@mdg.test", "AdminPrueba123!");
  const usuario = await ingresar("usuario@mdg.test", "UsuarioPrueba123!");
  const nueva = (nombre, extra = {}) => ({
    nombre,
    indicador: "Plantilla genérica",
    sentido: "ascendente",
    opciones: [
      { etiqueta: "No cumple" },
      { etiqueta: "Cumple parcialmente" },
      { etiqueta: "Cumple" },
    ],
    ...extra,
  });
  let publica, propia, privadaAdmin;

  await t.test(
    "sin sesión se rechaza el listado y sin persona se rechaza crear",
    async () => {
      assert.equal((await pedir("GET")).status, 401);
      const yo = await pedir("GET", "/api/auth/me", undefined, admin);
      assert.equal(yo.datos.usuario.id_persona, null);
      assert.equal(yo.datos.usuario.es_administrador, true);
      assert.equal(
        (await pedir("POST", ruta, nueva("Sin persona"), admin)).status,
        409,
      );
    },
  );

  await t.test(
    "los scripts adicionales se pueden repetir sin duplicar personas ni catálogo",
    async () => {
      await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
      await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
      await bd.exec(await leer("03_escala_simple.sql"));
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM persona")).rows[0].n,
        3,
      );
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM tipo_instrumento"))
          .rows[0].n,
        1,
      );
      const yo = (await pedir("GET", "/api/auth/me", undefined, admin)).datos
        .usuario;
      assert.notEqual(yo.id_persona, yo.id);
      assert.equal(yo.nombre, "Administrador de prueba");
      assert.ok(yo.permisos.includes("usuarios.ver"));
    },
  );

  await t.test(
    "el servidor valida contenido y bloquea publicar a usuarios comunes",
    async () => {
      for (const datos of [
        nueva(" "),
        nueva("x", { opciones: [{ etiqueta: "Una" }] }),
        nueva("x", { sentido: "otro" }),
        nueva("x", { indicador: " " }),
        nueva("x", { es_visible: "true" }),
      ]) {
        assert.equal((await pedir("POST", ruta, datos, usuario)).status, 400);
      }
      assert.equal(
        (
          await pedir(
            "POST",
            ruta,
            nueva("Publicación prohibida", { es_visible: true }),
            usuario,
          )
        ).status,
        403,
      );
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM instrumento_plantilla"))
          .rows[0].n,
        0,
      );
    },
  );

  await t.test(
    "crear calcula puntajes, usa la persona de sesión e ignora datos manipulados",
    async () => {
      const resultado = await pedir(
        "POST",
        ruta,
        nueva("Escala de cumplimiento", {
          es_visible: true,
          id_creador: 999,
          opciones: [
            { etiqueta: "No cumple", puntaje: 999, orden: 8 },
            { etiqueta: "Parcial", puntaje: 999 },
            { etiqueta: "Cumple", puntaje: 999 },
          ],
        }),
        admin,
      );
      assert.equal(resultado.status, 201);
      publica = resultado.datos.escala;
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.puntaje),
        [0, 50, 100],
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.orden),
        [1, 2, 3],
      );
      assert.equal(publica.id_creador, 2);
      propia = (await pedir("POST", ruta, nueva("Mi escala privada"), usuario))
        .datos.escala;
      privadaAdmin = (
        await pedir("POST", ruta, nueva("Privada del administrador"), admin)
      ).datos.escala;
    },
  );

  await t.test(
    "el listado filtra privadas, comparte visibles y permite al administrador ver todas",
    async () => {
      const lista = (await pedir("GET", ruta, undefined, usuario)).datos
        .escalas;
      assert.deepEqual(
        lista.map((escala) => escala.id).sort(),
        [publica.id, propia.id].sort(),
      );
      assert.equal(
        lista.find((escala) => escala.id === publica.id).puede_editar,
        false,
      );
      assert.equal(
        lista.find((escala) => escala.id === propia.id).puede_editar,
        true,
      );
      assert.equal(
        (await pedir("GET", ruta, undefined, admin)).datos.escalas.length,
        3,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/${privadaAdmin.id}`, undefined, usuario))
          .status,
        404,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/${publica.id}`, undefined, usuario))
          .status,
        200,
      );
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, nueva("Intento"), usuario))
          .status,
        403,
      );
      assert.equal(
        (await pedir("DELETE", `${ruta}/${publica.id}`, undefined, usuario))
          .status,
        403,
      );
      assert.equal(
        (
          await pedir(
            "DELETE",
            `${ruta}/${privadaAdmin.id}`,
            undefined,
            usuario,
          )
        ).status,
        404,
      );
    },
  );

  await t.test(
    "reordenar conserva IDs y guarda descendente sin columna sentido",
    async () => {
      const orden = [
        propia.opciones[2],
        propia.opciones[0],
        propia.opciones[1],
      ];
      const resultado = await pedir(
        "PUT",
        `${ruta}/${propia.id}`,
        nueva("Mi escala editada", { sentido: "descendente", opciones: orden }),
        usuario,
      );
      assert.equal(resultado.status, 200);
      propia = resultado.datos.escala;
      assert.deepEqual(
        propia.opciones.map((opcion) => opcion.id),
        orden.map((opcion) => opcion.id),
      );
      assert.deepEqual(
        propia.opciones.map((opcion) => opcion.puntaje),
        [100, 50, 0],
      );
      const cargada = (
        await pedir("GET", `${ruta}/${propia.id}`, undefined, usuario)
      ).datos.escala;
      assert.deepEqual(cargada.opciones, propia.opciones);
      const columnas = await bd.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name IN ('instrumento_plantilla','escala_simple_plantilla','escala_simple_opcion_plantilla')",
      );
      assert.ok(!columnas.rows.some((fila) => fila.column_name === "sentido"));
    },
  );

  await t.test(
    "insertar y quitar opciones recalcula decimales y elimina solo las quitadas",
    async () => {
      const retenidas = propia.opciones.slice(1);
      const quitada = propia.opciones[0].id;
      const resultado = await pedir(
        "PUT",
        `${ruta}/${propia.id}`,
        nueva("Cuatro opciones", {
          opciones: [
            retenidas[0],
            { etiqueta: "Nueva" },
            retenidas[1],
            { etiqueta: "Última" },
          ],
        }),
        usuario,
      );
      assert.equal(resultado.status, 200);
      propia = resultado.datos.escala;
      assert.deepEqual(
        propia.opciones.map((opcion) => opcion.puntaje),
        [0, 33.33, 66.67, 100],
      );
      assert.equal(propia.opciones[0].id, retenidas[0].id);
      assert.equal(propia.opciones[2].id, retenidas[1].id);
      assert.equal(
        (
          await bd.query(
            "SELECT id FROM escala_simple_opcion_plantilla WHERE id=$1",
            [quitada],
          )
        ).rows.length,
        0,
      );
    },
  );

  await t.test(
    "IDs ajenos, IDs duplicados y cambios de visibilidad no alteran datos",
    async () => {
      const antes = JSON.stringify(propia);
      assert.equal(
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            nueva("Intento", {
              opciones: [publica.opciones[0], propia.opciones[0]],
            }),
            usuario,
          )
        ).status,
        409,
      );
      assert.equal(
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            nueva("Intento", {
              opciones: [propia.opciones[0], propia.opciones[0]],
            }),
            usuario,
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            nueva("Intento", { es_visible: true, opciones: propia.opciones }),
            usuario,
          )
        ).status,
        403,
      );
      assert.equal(
        JSON.stringify(
          (await pedir("GET", `${ruta}/${propia.id}`, undefined, usuario)).datos
            .escala,
        ),
        antes,
      );
      for (const id of ["cero", "0", "-1", "2147483648", "1.5"]) {
        assert.equal(
          (await pedir("GET", `${ruta}/${id}`, undefined, admin)).status,
          400,
        );
      }
    },
  );

  await t.test(
    "un error al insertar opciones revierte instrumento, escala y opciones",
    async () => {
      const contar = async () =>
        (
          await bd.query(
            "SELECT (SELECT count(*) FROM instrumento_plantilla)::int i, (SELECT count(*) FROM escala_simple_plantilla)::int e, (SELECT count(*) FROM escala_simple_opcion_plantilla)::int o",
          )
        ).rows[0];
      const antes = await contar();
      await bd.exec(
        "ALTER TABLE escala_simple_opcion_plantilla ADD CONSTRAINT fallo_prueba CHECK (etiqueta <> 'FORZAR_FALLO')",
      );
      const resultado = await pedir(
        "POST",
        ruta,
        nueva("No debe guardarse", {
          opciones: [{ etiqueta: "Primera" }, { etiqueta: "FORZAR_FALLO" }],
        }),
        admin,
      );
      assert.equal(resultado.status, 500);
      assert.deepEqual(await contar(), antes);
      await bd.exec(
        "ALTER TABLE escala_simple_opcion_plantilla DROP CONSTRAINT fallo_prueba",
      );
    },
  );

  await t.test(
    "administradores pueden editar y eliminar plantillas ajenas",
    async () => {
      const resultado = await pedir(
        "PUT",
        `${ruta}/${propia.id}`,
        nueva("Editada por administrador", {
          opciones: propia.opciones,
          es_visible: true,
        }),
        admin,
      );
      assert.equal(resultado.status, 200);
      assert.equal(resultado.datos.escala.id_creador, propia.id_creador);
      assert.equal(resultado.datos.escala.es_visible, true);
      const ids = propia.opciones.map((opcion) => opcion.id);
      assert.equal(
        (await pedir("DELETE", `${ruta}/${propia.id}`, undefined, admin))
          .status,
        204,
      );
      assert.equal(
        (
          await bd.query(
            "SELECT id FROM escala_simple_opcion_plantilla WHERE id = ANY($1::int[])",
            [ids],
          )
        ).rows.length,
        0,
      );
      assert.equal(
        (
          await bd.query("SELECT id FROM instrumento_plantilla WHERE id=$1", [
            propia.id_instrumento_plantilla,
          ])
        ).rows.length,
        0,
      );
    },
  );

  await t.test(
    "el creador puede borrar su escala y la sesión sigue funcionando",
    async () => {
      const creada = (
        await pedir("POST", ruta, nueva("Para eliminar"), usuario)
      ).datos.escala;
      assert.equal(
        (await pedir("DELETE", `${ruta}/${creada.id}`, undefined, usuario))
          .status,
        204,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/${creada.id}`, undefined, usuario)).status,
        404,
      );
      assert.equal(
        (await pedir("POST", "/api/auth/logout", undefined, usuario)).status,
        204,
      );
      assert.equal((await pedir("GET", ruta, undefined, usuario)).status, 401);
    },
  );
});
