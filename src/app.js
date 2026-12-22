import express from "express";
import cors from "cors";

import { sesion } from "./config/sesion.js";
import authRoutes from "./routes/auth.routes.js";
import usuariosRoutes from "./routes/usuarios.routes.js";
import pruebasRoutes from "./routes/pruebas.routes.js";
import escalasSimplesRoutes from "./routes/escalasSimples.routes.js";
import escalasCompuestasRoutes from "./routes/escalasCompuestas.routes.js";
import rubricasRoutes from "./routes/rubricas.routes.js";
import cuestionariosRoutes from "./routes/cuestionarios.routes.js";

import listasCotejoRoutes from "./routes/listasCotejo.routes.js";

import modelosRoutes from "./routes/modelos.routes.js";

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  }),
);

app.use(sesion);
// Un modelo puede reunir muchos instrumentos en una sola petición.
app.use("/api/modelos", express.json({ limit: "5mb" }), modelosRoutes);
app.use(express.json());

// Conectamos cada grupo de rutas con su dirección en la API.
app.use("/api/auth", authRoutes);
app.use("/api/usuarios", usuariosRoutes);
app.use("/api/plantillas/escalas-simples", escalasSimplesRoutes);
app.use("/api/plantillas/escalas-compuestas", escalasCompuestasRoutes);
app.use("/api/plantillas/rubricas", rubricasRoutes);
app.use("/api/plantillas/cuestionarios", cuestionariosRoutes);
app.use("/api/plantillas/listas-cotejo", listasCotejoRoutes);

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
    mensaje:
      estado === 413
        ? "El contenido supera el tamaño permitido."
        : error.expose && estado < 500
          ? error.message
          : "No se pudo procesar la solicitud.",
  });
});

export default app;
