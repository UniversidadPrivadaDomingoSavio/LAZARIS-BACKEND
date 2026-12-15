-- Paso de transición para las cuentas que todavía tienen id_persona NULL.
-- Copia el nombre actual completo a persona.nombre; no inventa ni divide apellidos.
-- Conserva usuario.nombre, contraseñas, sesiones y roles.
-- Si ya hay personas reales registradas para estas cuentas, vincúlalas por su ID
-- en lugar de crear otra persona con este script.
BEGIN;

DO $vincular$
DECLARE
    cuenta RECORD;
    persona_id INTEGER;
BEGIN
    FOR cuenta IN
        SELECT id, nombre FROM public.usuario
        WHERE id_persona IS NULL ORDER BY id FOR UPDATE
    LOOP
        INSERT INTO public.persona (nombre)
        VALUES (cuenta.nombre)
        RETURNING id INTO persona_id;

        UPDATE public.usuario SET id_persona = persona_id WHERE id = cuenta.id;
    END LOOP;
END;
$vincular$;

COMMIT;

SELECT u.id AS id_usuario, u.nombre, u.id_persona
FROM public.usuario u ORDER BY u.id;
