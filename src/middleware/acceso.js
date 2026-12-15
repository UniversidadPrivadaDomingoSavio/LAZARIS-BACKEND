import { pool } from "../config/db.js";

export async function requiereSesion(req, res, next) {
  res.set("Cache-Control", "no-store");

  //El middleware sesion ya corrió en server.js y adjuntó req.session al objeto req.
  const usuarioId = req.session.usuarioId;

  if (!usuarioId) {
    return res.status(401).json({
      mensaje: "Debes iniciar sesión.",
    });
  }

  const resultado = await pool.query(
    `SELECT
       u.id,
       u.nombre,
       u.correo,
       u.id_persona,
       EXISTS (
         SELECT 1 FROM public.usuario_rol ur_admin
         JOIN public.rol r ON r.id = ur_admin.id_rol
         WHERE ur_admin.id_usuario = u.id AND r.nombre = 'administrador'
       ) AS es_administrador,
       COALESCE(
         array_agg(DISTINCT p.nombre ORDER BY p.nombre)
           FILTER (WHERE p.nombre IS NOT NULL),
         '{}'
       ) AS permisos
     FROM public.usuario AS u
     LEFT JOIN public.usuario_rol AS ur ON ur.id_usuario = u.id
     LEFT JOIN public.rol_permiso AS rp ON rp.id_rol = ur.id_rol
     LEFT JOIN public.permiso AS p ON p.id = rp.id_permiso
     WHERE u.id = $1 AND u.activo
     GROUP BY u.id`,
    [usuarioId],
  );

  const usuario = resultado.rows[0];

  if (!usuario) {
    return res.status(401).json({
      mensaje: "La cuenta ya no está disponible.",
    });
  }

  req.usuario = usuario;
  next();
}

export function requierePermiso(permiso) {
  return (req, res, next) => {
    if (!req.usuario.permisos.includes(permiso)) {
      return res.status(403).json({
        mensaje: "No tienes permiso para esta acción.",
      });
    }

    next();
  };
}
