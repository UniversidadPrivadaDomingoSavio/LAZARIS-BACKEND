import * as servicio from "../services/cuestionarios.service.js";
import { validarCuestionario } from "../utils/cuestionario.js";
import { validarId } from "../utils/escala.js";

export async function listar(req, res) {
  res.json({ cuestionarios: await servicio.listarCuestionarios(req.usuario) });
}
export async function obtener(req, res) {
  res.json({
    cuestionario: await servicio.obtenerCuestionario(
      validarId(req.params.id),
      req.usuario,
    ),
  });
}
export async function crear(req, res) {
  res
    .status(201)
    .json({
      cuestionario: await servicio.crearCuestionario(
        validarCuestionario(req.body),
        req.usuario,
      ),
    });
}
export async function actualizar(req, res) {
  res.json({
    cuestionario: await servicio.actualizarCuestionario(
      validarId(req.params.id),
      validarCuestionario(req.body),
      req.usuario,
    ),
  });
}
export async function eliminar(req, res) {
  await servicio.eliminarCuestionario(validarId(req.params.id), req.usuario);
  res.status(204).end();
}
