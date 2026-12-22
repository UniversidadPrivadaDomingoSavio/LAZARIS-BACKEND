import * as servicio from "../services/modelos.service.js";
import { validarId } from "../utils/escala.js";
import { validarCabecera } from "../utils/modelo.js";

const destino = (req) => [validarId(req.params.id), req.usuario, req.get("If-Match")];
export async function listar(req, res) {
  res.json({ modelos: await servicio.listar(req.usuario) });
}
export async function facultades(req, res) {
  res.json({ facultades: await servicio.facultades() });
}
export async function obtener(req, res) {
  res.json({ modelo: await servicio.obtener(validarId(req.params.id), req.usuario) });
}
export async function crear(req, res) {
  const modelo = await servicio.crear(validarCabecera(req.body), req.usuario);
  res.status(201).json({ modelo });
}
export async function actualizar(req, res) {
  res.json({ modelo: await servicio.actualizar(...destino(req), validarCabecera(req.body)) });
}
export function mapa(modo) {
  return async (req, res) => {
    const modelo = await servicio.guardarMapa(...destino(req), req.body?.nodos, modo);
    res.json({ modelo });
  };
}
export async function eliminar(req, res) {
  await servicio.eliminar(...destino(req));
  res.status(204).end();
}
