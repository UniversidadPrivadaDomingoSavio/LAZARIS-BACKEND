import { Router } from "express";
import { requiereSesion } from "../middleware/acceso.js";
import * as controlador from "../controllers/modelos.controller.js";

const router = Router();
router.use(requiereSesion);
router.get("/", controlador.listar);
router.get("/facultades", controlador.facultades);
router.post("/", controlador.crear);
router.get("/:id", controlador.obtener);
router.put("/:id", controlador.actualizar);
router.put("/:id/borrador", controlador.mapa("borrador"));
router.delete("/:id/borrador", controlador.mapa("descartar"));
router.put("/:id/configuracion", controlador.mapa("completo"));
router.delete("/:id", controlador.eliminar);
export default router;
