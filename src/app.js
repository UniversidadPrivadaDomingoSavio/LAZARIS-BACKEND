import express from "express";
import cors from "cors";

import { sesion } from "./config/sesion.js";
import authRoutes from "./routes/auth.routes.js";
import usuariosRoutes from "./routes/usuarios.routes.js";
import pruebasRoutes from "./routes/pruebas.routes.js";

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  }),
);

app.use(express.json());
app.use(sesion);

// Conectamos cada grupo de rutas con su dirección en la API.
app.use("/api/auth", authRoutes);
app.use("/api/usuarios", usuariosRoutes);

if (process.env.NODE_ENV !== "production") {
  app.use("/api", pruebasRoutes);
}

// Express 5 llega aquí si una ruta asíncrona lanza un error.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const estado = error.status ?? 500;

  if (estado >= 500) {
    console.error("Error de la API:", error.message);
  }

  res.status(estado).json({
    mensaje: "No se pudo procesar la solicitud.",
  });
});

export default app;
