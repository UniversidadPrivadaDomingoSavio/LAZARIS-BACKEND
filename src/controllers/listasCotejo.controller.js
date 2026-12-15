import * as servicio from "../services/listasCotejo.service.js";
import { validarListaCotejo, validarId } from "../utils/listaCotejo.js";

export async function listar(req, res) {
  res.json({ listas: await servicio.listarListasCotejo(req.usuario) });
}

export async function obtener(req, res) {
  res.json({
    lista: await servicio.obtenerListaCotejo(
      validarId(req.params.id),
      req.usuario,
    ),
  });
}

export async function crear(req, res) {
  const lista = await servicio.crearListaCotejo(
    validarListaCotejo(req.body),
    req.usuario,
  );
  res.status(201).json({ lista });
}

export async function actualizar(req, res) {
  const lista = await servicio.actualizarListaCotejo(
    validarId(req.params.id),
    validarListaCotejo(req.body),
    req.usuario,
  );
  res.json({ lista });
}

export async function eliminar(req, res) {
  await servicio.eliminarListaCotejo(validarId(req.params.id), req.usuario);
  res.status(204).end();
}
