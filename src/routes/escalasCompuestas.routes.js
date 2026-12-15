import { Router } from "express";
import { requiereSesion } from "../middleware/acceso.js";
import {
  listar,
  obtener,
  crear,
  actualizar,
  eliminar,
} from "../controllers/escalasCompuestas.controller.js";

const router = Router();

router.use(requiereSesion);
router.get("/", listar);
router.get("/:id", obtener);
router.post("/", crear);
router.put("/:id", actualizar);
router.delete("/:id", eliminar);

export default router;
