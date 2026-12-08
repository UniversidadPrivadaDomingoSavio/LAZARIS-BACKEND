import { Router } from "express";
import { pool } from "../config/db.js";
import { requiereSesion, requierePermiso } from "../middleware/acceso.js";

const router = Router();

router.get(
  "/",
  requiereSesion,
  requierePermiso("usuarios.ver"),
  async (req, res) => {
    const resultado = await pool.query(
      `SELECT id, nombre, correo
       FROM public.usuario
       ORDER BY nombre, id`,
    );

    res.json({ usuarios: resultado.rows });
  },
);

export default router;
