-- LAZARIS · Facultad y Persona_Facultad. Aplicar sobre la BD de LAZARIS.
-- Requiere las tablas persona y usuario de las entregas previas.
-- No recrea persona, ni modifica usuarios, credenciales, roles o vínculos ya asignados.
BEGIN;

CREATE TABLE IF NOT EXISTS public.facultad (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(150) NOT NULL UNIQUE CHECK (btrim(nombre) <> ''),
    descripcion TEXT
);

CREATE TABLE IF NOT EXISTS public.persona_facultad (
    id_persona INTEGER NOT NULL REFERENCES public.persona(id) ON DELETE CASCADE,
    id_facultad INTEGER NOT NULL REFERENCES public.facultad(id) ON DELETE RESTRICT,
    es_principal BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (id_persona, id_facultad)
);
CREATE INDEX IF NOT EXISTS persona_facultad_facultad_idx ON public.persona_facultad(id_facultad);
CREATE UNIQUE INDEX IF NOT EXISTS persona_facultad_principal_uq
    ON public.persona_facultad(id_persona) WHERE es_principal;

INSERT INTO public.facultad (nombre)
SELECT nombre FROM (VALUES
    ('Ingeniería'), ('Ciencias Empresariales'), ('Ciencias Sociales'),
    ('Ciencias Jurídicas'), ('Ciencias de la Salud')
) AS inicial(nombre)
WHERE NOT EXISTS (
    SELECT 1 FROM public.facultad f WHERE lower(btrim(f.nombre)) = lower(inicial.nombre)
) ON CONFLICT DO NOTHING;

-- Solo la persona de prueba. Si no tiene una cuenta identificable se busca el
-- nombre exacto en persona. No se usa un ID fijo ni se elige entre homónimos.
DO $asignar$
DECLARE
    destino INTEGER;
    candidatos INTEGER[];
BEGIN
    SELECT array_agg(p.id ORDER BY p.id) INTO candidatos
    FROM public.persona p
    WHERE lower(regexp_replace(btrim(concat_ws(' ',p.nombre,p.apellido_paterno,p.apellido_materno)),
                               '[[:space:]]+', ' ', 'g'))
          IN ('usuario prueba', 'usuario de prueba');

    SELECT u.id_persona INTO destino FROM public.usuario u
    WHERE lower(u.correo) = 'usuario@mdg.test'
      AND u.id_persona = ANY(candidatos);

    IF destino IS NULL AND cardinality(candidatos) = 1 THEN
        destino := candidatos[1];
    END IF;
    IF destino IS NULL THEN
        RAISE NOTICE 'No se identificó una única persona de prueba. Revisa la consulta final. No se hicieron asignaciones.';
        RETURN;
    END IF;

    INSERT INTO public.persona_facultad (id_persona,id_facultad)
    SELECT destino, f.id FROM public.facultad f
    ON CONFLICT (id_persona,id_facultad) DO NOTHING;
END
$asignar$;
COMMIT;

-- Verificación. En la base inicial se esperan cinco filas para Usuario de prueba.
SELECT p.id AS id_persona, p.nombre AS persona, u.correo,
       f.id AS id_facultad, f.nombre AS facultad, pf.es_principal
FROM public.persona p
LEFT JOIN public.usuario u ON u.id_persona = p.id
LEFT JOIN public.persona_facultad pf ON pf.id_persona = p.id
LEFT JOIN public.facultad f ON f.id = pf.id_facultad
WHERE lower(u.correo)='usuario@mdg.test' OR lower(btrim(p.nombre)) IN ('usuario prueba','usuario de prueba','usuario')
ORDER BY p.id,f.nombre;
