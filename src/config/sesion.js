import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "./db.js";

if (!process.env.SESSION_SECRET) {
  throw new Error("Falta SESSION_SECRET en el archivo .env");
}

const PgSession = connectPgSimple(session);

export const almacenSesion = new PgSession({ pool, tableName: "sesion" });

export const sesion = session({
  store: almacenSesion,
  name: "mdg.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: false, // Usamos HTTP en localhost.
    maxAge: 60 * 60 * 1000, // Una hora en milisegundos.
  },
});
