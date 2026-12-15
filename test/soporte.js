import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { pool } from "../src/config/db.js";

// Motor PostgreSQL embebido para verificar el SQL sin usar la BD del usuario.
// Las pruebas ejecutan solicitudes secuenciales; producción sigue usando pg.Pool.
export async function prepararBase() {
  const bd = new PGlite();
  const leer = (nombre) =>
    readFile(new URL(`../sql/${nombre}`, import.meta.url), "utf8");
  const base = (await leer("01_usuarios.sql")).replace(
    /DO \$comprobar_base\$[\s\S]*?\$comprobar_base\$;/,
    "",
  );
  await bd.exec(base);
  await bd.exec(await leer("02_persona_y_plantillas.sql"));
  await bd.exec(await leer("03_escala_simple.sql"));

  // Evita que los IDs de persona coincidan casualmente con los de usuario.
  await bd.exec("INSERT INTO persona (nombre) VALUES ('Persona de control')");
  pool.query = (texto, valores) => bd.query(texto, valores);
  pool.connect = async () => ({ query: pool.query, release() {} });
  return { bd, leer };
}
