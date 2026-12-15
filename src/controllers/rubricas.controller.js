import * as servicio from "../services/rubricas.service.js";
import { validarRubrica } from "../utils/rubrica.js";
import { validarId } from "../utils/escala.js";

export async function listar(req, res) {
  res.json({ rubricas: await servicio.listarRubricas(req.usuario) });
}
export async function obtener(req, res) {
  res.json({
    rubrica: await servicio.obtenerRubrica(
      validarId(req.params.id),
      req.usuario,
    ),
  });
}
export async function crear(req, res) {
  res
    .status(201)
    .json({
      rubrica: await servicio.crearRubrica(
        validarRubrica(req.body),
        req.usuario,
      ),
    });
}
export async function actualizar(req, res) {
  res.json({
    rubrica: await servicio.actualizarRubrica(
      validarId(req.params.id),
      validarRubrica(req.body),
      req.usuario,
    ),
  });
}
export async function eliminar(req, res) {
  await servicio.eliminarRubrica(validarId(req.params.id), req.usuario);
  res.status(204).end();
}
