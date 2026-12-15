-- MDG: usuarios, roles, permisos y sesiones para aprender en local.
--
-- PASO 1: en una ventana conectada a "postgres", ejecutar SOLO esta sentencia
-- quitando los dos guiones iniciales. No ejecutarla dentro de BEGIN/COMMIT.
-- CREATE DATABASE "BD_USUARIO_PRUEBA";
--
-- PASO 2: abrir OTRA ventana de consultas conectada a BD_USUARIO_PRUEBA
-- y ejecutar este archivo completo. Las tablas se crean en el esquema public.
-- Este script es de instalacion inicial: ejecutar una sola vez en una base vacia.
-- No elimina ni reemplaza tablas existentes. Si ocurre un error, ejecutar ROLLBACK;
-- antes de corregirlo y volver a intentar.
--
-- Cuentas DEMO para esta practica local:
--   admin@mdg.test   / AdminPrueba123!
--   usuario@mdg.test / UsuarioPrueba123!
-- Las contrasenas insertadas en usuario.password_hash son hashes Argon2id.
-- Estas claves conocidas son solo de practica; no usarlas en un despliegue real.

BEGIN;

-- Evita crear accidentalmente las tablas en otra base, por ejemplo "postgres".
DO $comprobar_base$
BEGIN
    IF current_database() <> 'BD_USUARIO_PRUEBA' THEN
        RAISE EXCEPTION 'Abre una consulta conectada a BD_USUARIO_PRUEBA. Base actual: %', current_database();
    END IF;
END;
$comprobar_base$;

-- 1. USUARIO: datos de la cuenta. El rol se asigna mediante usuario_rol.
CREATE TABLE public.usuario (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL CHECK (btrim(nombre) <> ''),
    correo VARCHAR(254) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL CHECK (password_hash <> ''),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    fecha_creacion TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT usuario_correo_normalizado
        CHECK (correo <> '' AND correo = lower(btrim(correo)))
);

-- 2. ROL: conjunto de permisos. Son roles de la aplicacion, no de PostgreSQL.
CREATE TABLE public.rol (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL UNIQUE CHECK (btrim(nombre) <> ''),
    descripcion TEXT
);

-- 3. PERMISO: una accion concreta que el backend podra autorizar.
CREATE TABLE public.permiso (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL UNIQUE CHECK (btrim(nombre) <> ''),
    descripcion TEXT
);

-- 4. USUARIO_ROL: un usuario puede tener varios roles.
-- La PK compuesta impide asignarle dos veces el mismo rol.
-- Cada columna es tambien una FK hacia su tabla correspondiente.
CREATE TABLE public.usuario_rol (
    id_usuario INTEGER NOT NULL REFERENCES public.usuario(id) ON DELETE CASCADE,
    id_rol INTEGER NOT NULL REFERENCES public.rol(id) ON DELETE CASCADE,
    PRIMARY KEY (id_usuario, id_rol)
);

-- 5. ROL_PERMISO: un rol puede agrupar varios permisos.
-- La PK compuesta impide repetir el mismo permiso dentro del mismo rol.
CREATE TABLE public.rol_permiso (
    id_rol INTEGER NOT NULL REFERENCES public.rol(id) ON DELETE CASCADE,
    id_permiso INTEGER NOT NULL REFERENCES public.permiso(id) ON DELETE CASCADE,
    PRIMARY KEY (id_rol, id_permiso)
);

-- Indices que complementan las PK al buscar las relaciones en sentido inverso.
CREATE INDEX idx_usuario_rol_rol ON public.usuario_rol (id_rol);
CREATE INDEX idx_rol_permiso_permiso ON public.rol_permiso (id_permiso);

-- 6. SESION: estructura compatible con express-session + connect-pg-simple.
-- En Express se configurara tableName: 'sesion'.
-- sid: identificador de sesion (la cookie contiene su version firmada).
-- sess: datos JSON de la sesion; alli guardaremos usuarioId y datos de la cookie.
-- expire: fecha y hora de vencimiento, con el tipo que espera el adaptador.
-- No hay FK id_usuario: el identificador estara dentro de sess.
-- El backend debera comprobar que ese usuario siga existiendo y este activo.
-- La libreria escribe y elimina estas filas; NO insertamos sesiones de ejemplo.
CREATE TABLE public.sesion (
    sid VARCHAR NOT NULL PRIMARY KEY,
    sess JSON NOT NULL,
    expire TIMESTAMP(6) WITHOUT TIME ZONE NOT NULL
);

CREATE INDEX idx_sesion_expire ON public.sesion (expire);

-- DATOS INICIALES
INSERT INTO public.rol (nombre, descripcion) VALUES
    ('administrador', 'Administra usuarios, roles y permisos de esta practica.'),
    ('usuario', 'Cuenta de prueba con acceso limitado a su propio perfil.');

INSERT INTO public.permiso (nombre, descripcion) VALUES
    ('perfil.ver', 'Consultar el perfil del propio usuario autenticado.'),
    ('usuarios.ver', 'Consultar el listado de usuarios.'),
    ('usuarios.crear', 'Crear cuentas de usuario.'),
    ('usuarios.editar', 'Modificar datos y activar o desactivar cuentas.'),
    ('roles.gestionar', 'Gestionar roles y asignarlos a usuarios.'),
    ('permisos.gestionar', 'Gestionar permisos y asignarlos a roles.');

INSERT INTO public.usuario (nombre, correo, password_hash) VALUES
    ('Administrador de prueba', 'admin@mdg.test', '$argon2id$v=19$m=65536,t=3,p=4$qNNo3VXmxTjWhtH3aauzFQ$PQxTErd/H9S5iRC74PeqA4mTeGU3eCNSEytVkjh7g8Q'),
    ('Usuario de prueba', 'usuario@mdg.test', '$argon2id$v=19$m=65536,t=3,p=4$HLIYahnsYPx5ku5DnCcBYw$jfyf7t+GndzcODl2bcAV+VDLcxk90DBzfUZ0CrDPY38');

-- Asignar roles consultando sus IDs; no dependemos de valores escritos a mano.
INSERT INTO public.usuario_rol (id_usuario, id_rol)
SELECT u.id, r.id
FROM public.usuario AS u
CROSS JOIN public.rol AS r
WHERE u.correo = 'admin@mdg.test' AND r.nombre = 'administrador';

INSERT INTO public.usuario_rol (id_usuario, id_rol)
SELECT u.id, r.id
FROM public.usuario AS u
CROSS JOIN public.rol AS r
WHERE u.correo = 'usuario@mdg.test' AND r.nombre = 'usuario';

-- El administrador recibe los seis permisos definidos arriba.
-- Los permisos que se creen en el futuro tambien deberan asignarse a este rol.
INSERT INTO public.rol_permiso (id_rol, id_permiso)
SELECT r.id, p.id
FROM public.rol AS r
CROSS JOIN public.permiso AS p
WHERE r.nombre = 'administrador';

-- El usuario de prueba solo recibe permiso para ver su propio perfil.
INSERT INTO public.rol_permiso (id_rol, id_permiso)
SELECT r.id, p.id
FROM public.rol AS r
CROSS JOIN public.permiso AS p
WHERE r.nombre = 'usuario' AND p.nombre = 'perfil.ver';

COMMIT;

-- COMPROBACION: debe mostrar dos cuentas, cada una con su rol.
SELECT u.id, u.nombre, u.correo, u.activo, r.nombre AS rol
FROM public.usuario AS u
JOIN public.usuario_rol AS ur ON ur.id_usuario = u.id
JOIN public.rol AS r ON r.id = ur.id_rol
ORDER BY u.id;

-- CONSULTAS OPCIONALES para ejecutar luego, por separado:
-- SELECT * FROM public.permiso ORDER BY id;
-- SELECT * FROM public.rol_permiso ORDER BY id_rol, id_permiso;
-- SELECT * FROM public.sesion; -- Al principio no devolvera filas.
--
-- Permisos efectivos de una cuenta; DISTINCT evita repeticiones si tiene varios roles:
-- SELECT DISTINCT p.nombre
-- FROM public.usuario AS u
-- JOIN public.usuario_rol AS ur ON ur.id_usuario = u.id
-- JOIN public.rol_permiso AS rp ON rp.id_rol = ur.id_rol
-- JOIN public.permiso AS p ON p.id = rp.id_permiso
-- WHERE u.correo = 'usuario@mdg.test' AND u.activo = TRUE
-- ORDER BY p.nombre;
