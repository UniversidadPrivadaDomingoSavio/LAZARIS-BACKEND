import { Router } from "express";
import argon2 from "argon2";
import { pool } from "../config/db.js";
import { requiereSesion } from "../middleware/acceso.js";

const router = Router();

//Ruta para el LOGIN
//Devuelve en 400 en body: mensaje: "Debes enviar un correo y una contraseña."
//Devuelve en 401 en body: mensaje: "Usuario no existe o esta inactivo."
//Devuelve en 401 en body: mensaje: "Correo o contraseña incorrectos."
//Devuelve en 500 en body: mensaje: "No se pudo iniciar sesión.",

router.post("/login", async (req, res) => {
  // 1. Recibimos los datos enviados.
  const { correo, password } = req.body ?? {};

  // 2. Comprobamos que sean textos y que no estén vacíos.
  if (
    typeof correo !== "string" ||
    typeof password !== "string" ||
    !correo.trim() ||
    !password
  ) {
    return res.status(400).json({
      mensaje: "Debes enviar un correo y una contraseña.",
    });
  }

  try {
    // 3. Buscamos al usuario por su correo.
    const resultado = await pool.query(
      `SELECT id, nombre, correo, password_hash, activo
       FROM public.usuario
       WHERE correo = $1`,
      [correo.trim().toLowerCase()],
    );

    const usuario = resultado.rows[0];

    // 4. Comprobamos que exista y esté activo.
    if (!usuario || !usuario.activo) {
      return res.status(401).json({
        mensaje: "Usuario no existe o esta inactivo",
      });
    }

    // 5. Comprobamos la contraseña contra el hash.
    const passwordCorrecta = await argon2.verify(
      usuario.password_hash,
      password,
    );

    if (!passwordCorrecta) {
      return res.status(401).json({
        mensaje: "Correo o contraseña incorrectos.",
      });
    }

    // 6. Creamos un identificador de sesión nuevo es decir el id de session.
    req.session.regenerate((error) => {
      if (error) {
        console.error("Error al renovar la sesión:", error.message);

        return res.status(500).json({
          mensaje: "No se pudo iniciar sesión.",
        });
      }

      // 7. Asociamos la sesión con el usuario encontrado en la base.
      req.session.usuarioId = usuario.id;

      // 8. Esperamos a que se guarde antes de responder aqui guardamos en Postgre.
      req.session.save((error) => {
        if (error) {
          req.session = null;

          console.error("Error al guardar la sesión:", error.message);

          return res.status(500).json({
            mensaje: "No se pudo iniciar sesión.",
          });
        }

        // 9. Devolvemos únicamente los datos necesarios.
        res.json({
          mensaje: "Inicio de sesión correcto",
          usuario: {
            id: usuario.id,
            nombre: usuario.nombre,
            correo: usuario.correo,
          },
        });
      });
    });
  } catch (error) {
    console.error("Error en el login:", error.message);

    res.status(500).json({
      mensaje: "No se pudo iniciar sesión.",
    });
  }
});

//Ruta para el /me obtener datos del usuario apartir del login y el inicio de sesión

router.get("/me", requiereSesion, (req, res) => {
  res.json({ usuario: req.usuario });
});

router.post("/logout", (req, res, next) => {
  res.set("Cache-Control", "no-store");

  req.session.destroy((error) => {
    if (error) {
      return next(error);
    }

    res.clearCookie("mdg.sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
    });

    return res.status(204).end();
  });
});

export default router;
