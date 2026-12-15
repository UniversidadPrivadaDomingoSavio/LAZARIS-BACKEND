import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { prepararBase } from "./soporte.js";

test("Escalas compuestas: catálogo, matriz, permisos y transacciones", async (t) => {
  process.env.SESSION_SECRET = "secreto-local-exclusivo-de-las-pruebas";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const { bd, leer } = await prepararBase();
  const { default: app } = await import("../src/app.js");
  const servidor = app.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const origen = `http://127.0.0.1:${servidor.address().port}`;
  const ruta = "/api/plantillas/escalas-compuestas";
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
    const respuesta = await pedir("POST", "/api/auth/login", {
      correo,
      password,
    });
    assert.equal(respuesta.status, 200);
    return respuesta.cookie;
  }
  const admin = await ingresar("admin@mdg.test", "AdminPrueba123!");
  const usuario = await ingresar("usuario@mdg.test", "UsuarioPrueba123!");
  const nueva = (nombre, extra = {}) => ({
    nombre,
    sentido: "ascendente",
    items: [
      "Inicia la clase puntualmente",
      "Fomenta la participación",
      "Retroalimenta las actividades",
    ].map((indicador) => ({ indicador })),
    opciones: ["Nunca", "A veces", "Muchas veces", "Siempre"].map(
      (etiqueta) => ({ etiqueta }),
    ),
    ...extra,
  });
  const editar = (escala, extra = {}) => ({
    nombre: escala.nombre,
    sentido: "ascendente",
    items: escala.items.map(({ id, indicador }) => ({ id, indicador })),
    opciones: escala.opciones.map(({ id, etiqueta }) => ({ id, etiqueta })),
    ...extra,
  });
  const obtener = async (id, cookie = admin) => {
    const resultado = await pedir("GET", `${ruta}/${id}`, undefined, cookie);
    assert.equal(resultado.status, 200);
    return resultado.datos.escala;
  };
  let publica, privada, propia;

  await t.test(
    "exige sesión, persona vinculada y el tipo en el catálogo",
    async () => {
      assert.equal((await pedir("GET")).status, 401);
      assert.equal(
        (await pedir("POST", ruta, nueva("Sin persona"), admin)).status,
        409,
      );
      await bd.exec(await leer("04_vincular_usuarios_persona.sql"));
      assert.equal(
        (await pedir("POST", ruta, nueva("Sin tipo"), admin)).status,
        409,
      );
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM instrumento_plantilla"))
          .rows[0].n,
        0,
      );
    },
  );

  await t.test(
    "el catálogo se puede ejecutar dos veces y registra los cinco tipos",
    async () => {
      await bd.exec(await leer("05_catalogo_instrumentos.sql"));
      const iniciales = (
        await bd.query("SELECT id, nombre FROM tipo_instrumento ORDER BY id")
      ).rows;
      await bd.exec(await leer("05_catalogo_instrumentos.sql"));
      assert.deepEqual(
        (await bd.query("SELECT id, nombre FROM tipo_instrumento ORDER BY id"))
          .rows,
        iniciales,
      );
      assert.deepEqual(
        new Set(iniciales.map((tipo) => tipo.nombre)),
        new Set([
          "Escala simple",
          "Escala compuesta",
          "Rúbrica",
          "Cuestionario",
          "Lista de cotejo",
        ]),
      );
    },
  );

  await t.test(
    "valida dos ítems, dos opciones, textos, visibilidad e IDs",
    async () => {
      const invalidos = [
        null,
        [],
        nueva(""),
        nueva("a".repeat(151)),
        nueva("X", { items: [] }),
        nueva("X", { items: [{ indicador: "Uno" }] }),
        nueva("X", { items: [{ indicador: "Uno" }, { indicador: "  " }] }),
        nueva("X", { opciones: [{ etiqueta: "Única" }] }),
        nueva("X", {
          opciones: [{ etiqueta: "Uno" }, { etiqueta: "x".repeat(201) }],
        }),
        nueva("X", { sentido: "libre" }),
        nueva("X", { es_visible: "true" }),
        nueva("X", {
          items: [{ id: -1, indicador: "Uno" }, { indicador: "Dos" }],
        }),
        nueva("X", {
          opciones: [{ id: 1, etiqueta: "Uno" }, { etiqueta: "Dos" }],
        }),
      ];
      for (const datos of invalidos)
        assert.equal((await pedir("POST", ruta, datos, admin)).status, 400);
      assert.equal(
        (
          await pedir(
            "POST",
            ruta,
            nueva("Publicar", { es_visible: true }),
            usuario,
          )
        ).status,
        403,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/abc`, undefined, admin)).status,
        400,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/999999`, undefined, admin)).status,
        404,
      );
    },
  );

  await t.test(
    "guarda una matriz con opciones compartidas y calcula los valores en el servidor",
    async () => {
      const datos = nueva("Frecuencia", {
        es_visible: true,
        id_creador: 999999,
      });
      datos.items.forEach((item) => {
        item.orden = 500;
      });
      datos.opciones.forEach((opcion) => {
        opcion.orden = 500;
        opcion.puntaje = 999;
      });
      const respuesta = await pedir("POST", ruta, datos, admin);
      assert.equal(respuesta.status, 201);
      publica = respuesta.datos.escala;
      assert.deepEqual(
        publica.items.map((item) => item.orden),
        [1, 2, 3],
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.orden),
        [1, 2, 3, 4],
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.puntaje),
        [0, 33.33, 66.67, 100],
      );
      assert.equal(
        (
          await bd.query(
            "SELECT count(*)::int AS n FROM escala_compuesta_opcion_plantilla",
          )
        ).rows[0].n,
        4,
      );
      const me = (await pedir("GET", "/api/auth/me", undefined, admin)).datos
        .usuario;
      assert.equal(publica.id_creador, me.id_persona);
      assert.notEqual(publica.id_creador, me.id);
      const tipo = (
        await bd.query(
          "SELECT t.nombre FROM instrumento_plantilla i JOIN tipo_instrumento t ON t.id=i.id_tipo_instrumento WHERE i.id=$1",
          [publica.id_instrumento_plantilla],
        )
      ).rows[0];
      assert.equal(tipo.nombre, "Escala compuesta");
      privada = (await pedir("POST", ruta, nueva("Privada"), admin)).datos
        .escala;
      propia = (await pedir("POST", ruta, nueva("Propia"), usuario)).datos
        .escala;
    },
  );

  await t.test(
    "filtra la lista y protege lectura, edición, eliminación y visibilidad",
    async () => {
      const lista = await pedir("GET", ruta, undefined, usuario);
      assert.deepEqual(
        new Set(lista.datos.escalas.map((escala) => escala.id)),
        new Set([publica.id, propia.id]),
      );
      assert.equal(
        (await pedir("GET", ruta, undefined, admin)).datos.escalas.length,
        3,
      );
      const compartida = await obtener(publica.id, usuario);
      assert.equal(compartida.puede_editar, false);
      assert.equal(compartida.puede_eliminar, false);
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
        (
          await pedir(
            "PUT",
            `${ruta}/${propia.id}`,
            editar(propia, { es_visible: true }),
            usuario,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await pedir(
            "GET",
            "/api/plantillas/escalas-simples",
            undefined,
            admin,
          )
        ).datos.escalas.length,
        0,
      );
    },
  );

  await t.test(
    "reordena ambos ejes conservando IDs y cambia a descendente sin columna sentido",
    async () => {
      const antes = await obtener(publica.id);
      const datos = editar(antes, {
        sentido: "descendente",
        items: [...antes.items].reverse(),
        opciones: [...antes.opciones].reverse(),
      });
      const respuesta = await pedir(
        "PUT",
        `${ruta}/${publica.id}`,
        datos,
        admin,
      );
      assert.equal(respuesta.status, 200);
      publica = await obtener(publica.id);
      assert.deepEqual(
        publica.items.map((item) => item.id),
        antes.items.map((item) => item.id).reverse(),
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.id),
        antes.opciones.map((opcion) => opcion.id).reverse(),
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.puntaje),
        [100, 66.67, 33.33, 0],
      );
      const columnas = await bd.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='escala_compuesta_plantilla'",
      );
      assert.equal(
        columnas.rows.some((columna) => columna.column_name === "sentido"),
        false,
      );
    },
  );

  await t.test(
    "agrega y elimina filas y columnas conservando los elementos restantes",
    async () => {
      const anterior = await obtener(publica.id);
      const datos = editar(anterior, {
        items: [anterior.items[2], { indicador: "Ítem nuevo" }],
        opciones: [
          anterior.opciones[3],
          { etiqueta: "Intermedia" },
          anterior.opciones[0],
        ],
      });
      const resultado = await pedir(
        "PUT",
        `${ruta}/${publica.id}`,
        datos,
        admin,
      );
      assert.equal(resultado.status, 200);
      publica = resultado.datos.escala;
      assert.equal(publica.items[0].id, anterior.items[2].id);
      assert.equal(publica.opciones[2].id, anterior.opciones[0].id);
      assert.deepEqual(
        publica.items.map((item) => item.orden),
        [1, 2],
      );
      assert.deepEqual(
        publica.opciones.map((opcion) => opcion.puntaje),
        [0, 50, 100],
      );
      assert.equal(
        (
          await bd.query(
            "SELECT id FROM escala_compuesta_item_plantilla WHERE id=$1",
            [anterior.items[0].id],
          )
        ).rows.length,
        0,
      );
      assert.equal(
        (
          await bd.query(
            "SELECT id FROM escala_compuesta_opcion_plantilla WHERE id=$1",
            [anterior.opciones[1].id],
          )
        ).rows.length,
        0,
      );
    },
  );

  await t.test(
    "IDs ajenos o duplicados revierten también los cambios del otro eje",
    async () => {
      const anterior = await obtener(publica.id);
      const intentos = [
        {
          datos: editar(anterior, {
            nombre: "No debe persistir",
            items: [{ ...propia.items[0] }, anterior.items[0]],
          }),
          status: 409,
        },
        {
          datos: editar(anterior, {
            nombre: "No debe persistir",
            items: [...anterior.items].reverse(),
            opciones: [propia.opciones[0], anterior.opciones[0]],
          }),
          status: 409,
        },
        {
          datos: editar(anterior, {
            items: [anterior.items[0], anterior.items[0]],
          }),
          status: 400,
        },
        {
          datos: editar(anterior, {
            opciones: [anterior.opciones[0], anterior.opciones[0]],
          }),
          status: 400,
        },
      ];
      for (const intento of intentos) {
        assert.equal(
          (await pedir("PUT", `${ruta}/${publica.id}`, intento.datos, admin))
            .status,
          intento.status,
        );
        assert.deepEqual(await obtener(publica.id), anterior);
      }
    },
  );

  await t.test(
    "un fallo SQL al guardar opciones revierte instrumento, escala e ítems",
    async () => {
      await bd.exec(
        "ALTER TABLE escala_compuesta_opcion_plantilla ADD CONSTRAINT fallo_prueba CHECK (etiqueta <> 'FALLO')",
      );
      const antes = (
        await bd.query("SELECT count(*)::int AS n FROM instrumento_plantilla")
      ).rows[0].n;
      const mala = nueva("No guardar", {
        opciones: [{ etiqueta: "OK" }, { etiqueta: "FALLO" }],
      });
      assert.equal((await pedir("POST", ruta, mala, admin)).status, 500);
      assert.equal(
        (await bd.query("SELECT count(*)::int AS n FROM instrumento_plantilla"))
          .rows[0].n,
        antes,
      );
      const original = await obtener(publica.id);
      const datos = editar(original, {
        nombre: "No actualizar",
        items: [{ indicador: "A" }, { indicador: "B" }],
        opciones: mala.opciones,
      });
      assert.equal(
        (await pedir("PUT", `${ruta}/${publica.id}`, datos, admin)).status,
        500,
      );
      assert.deepEqual(await obtener(publica.id), original);
      await bd.exec(
        "ALTER TABLE escala_compuesta_opcion_plantilla DROP CONSTRAINT fallo_prueba",
      );
    },
  );

  await t.test(
    "administrador edita y publica plantillas ajenas sin cambiar al creador",
    async () => {
      const creador = propia.id_creador;
      const respuesta = await pedir(
        "PUT",
        `${ruta}/${propia.id}`,
        editar(propia, {
          nombre: "Editada por administrador",
          es_visible: true,
        }),
        admin,
      );
      assert.equal(respuesta.status, 200);
      assert.equal(respuesta.datos.escala.id_creador, creador);
      propia = respuesta.datos.escala;
      assert.equal(
        (await pedir("PUT", `${ruta}/${propia.id}`, editar(propia), usuario))
          .status,
        200,
      );
      assert.equal((await obtener(propia.id)).es_visible, true);
    },
  );

  await t.test(
    "elimina en cascada y conserva intactas las demás plantillas",
    async () => {
      assert.equal(
        (await pedir("DELETE", `${ruta}/${propia.id}`, undefined, admin))
          .status,
        204,
      );
      assert.equal(
        (await pedir("GET", `${ruta}/${propia.id}`, undefined, admin)).status,
        404,
      );
      for (const tabla of [
        "escala_compuesta_item_plantilla",
        "escala_compuesta_opcion_plantilla",
      ]) {
        assert.equal(
          (
            await bd.query(
              `SELECT count(*)::int AS n FROM ${tabla} WHERE id_escala_compuesta_plantilla=$1`,
              [propia.id],
            )
          ).rows[0].n,
          0,
        );
      }
      assert.equal(
        (
          await bd.query("SELECT id FROM instrumento_plantilla WHERE id=$1", [
            propia.id_instrumento_plantilla,
          ])
        ).rows.length,
        0,
      );
      assert.equal((await obtener(publica.id)).opciones.length, 3);
      assert.equal((await obtener(privada.id)).items.length, 3);
      const borrar = (
        await pedir("POST", ruta, nueva("Borrar propia"), usuario)
      ).datos.escala;
      assert.equal(
        (await pedir("DELETE", `${ruta}/${borrar.id}`, undefined, usuario))
          .status,
        204,
      );
    },
  );
});
