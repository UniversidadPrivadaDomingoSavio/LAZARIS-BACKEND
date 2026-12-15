import * as servicio from "../services/escalasSimples.service.js";
import { validarEscala, validarId } from "../utils/escalaSimple.js";

export async function listar(req, res) {
  res.json({ escalas: await servicio.listarEscalas(req.usuario) });
}

export async function obtener(req, res) {
  res.json({
    escala: await servicio.obtenerEscala(validarId(req.params.id), req.usuario),
  });
}

export async function crear(req, res) {
  const escala = await servicio.crearEscala(
    validarEscala(req.body),
    req.usuario,
  );
  res.status(201).json({ escala });
}

export async function actualizar(req, res) {
  const escala = await servicio.actualizarEscala(
    validarId(req.params.id),
    validarEscala(req.body),
    req.usuario,
  );
  res.json({ escala });
}

export async function eliminar(req, res) {
  await servicio.eliminarEscala(validarId(req.params.id), req.usuario);
  res.status(204).end();
}
