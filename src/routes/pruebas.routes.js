import { Router } from "express";
import { pool } from "../config/db.js";

const router = Router();

router.get("/prueba-sesion", (req, res) => {
  req.session.visitas = (req.session.visitas || 0) + 1;

  res.setHeader("Cache-Control", "no-store");

  res.json({
    mensaje: "La sesión funciona",
    visitas: req.session.visitas,
  });
});

// Ruta de prueba del servidor.
router.get("/prueba", (req, res) => {
  res.json({
    mensaje: "El backend funciona",
  });
});

// Ruta de prueba de la conexión con PostgreSQL.
router.get("/prueba-bd", async (req, res) => {
  try {
    const resultado = await pool.query(`
      SELECT
        current_database() AS base_datos,
        COUNT(*)::integer AS usuarios
      FROM public.usuario
    `);

    res.json(resultado.rows[0]);
  } catch (error) {
    console.error("Error de PostgreSQL:", error.message);

    res.status(500).json({
      mensaje: "No se pudo consultar la base de datos",
    });
  }
});

export default router;
