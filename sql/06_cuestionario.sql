-- MDG / LAZARIS: cuestionarios de plantilla.
-- Ejecutar después de los scripts 01 a 05. Puede ejecutarse nuevamente.
-- No elimina tablas, preguntas ni opciones existentes.
BEGIN;

INSERT INTO public.tipo_instrumento (nombre)
VALUES ('Cuestionario')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO public.tipo_pregunta (codigo, nombre)
VALUES
    ('VERDADERO_FALSO', 'Verdadero o falso'),
    ('SELECCION_UNICA', 'Selección única'),
    ('SELECCION_MULTIPLE', 'Selección múltiple')
ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre;

-- Nombre interno del banco; enunciado sigue siendo el texto que se responde.
ALTER TABLE public.cuestionario_pregunta_plantilla
    ADD COLUMN IF NOT EXISTS nombre VARCHAR(150);

UPDATE public.cuestionario_pregunta_plantilla
SET nombre = left(btrim(enunciado), 150)
WHERE nombre IS NULL;

ALTER TABLE public.cuestionario_pregunta_plantilla
    ALTER COLUMN nombre SET NOT NULL;

-- Porcentaje de la pregunta, no puntos absolutos del cuestionario.
ALTER TABLE public.cuestionario_opcion_plantilla
    ADD COLUMN IF NOT EXISTS puntaje NUMERIC(5,2);

-- Solo para opciones anteriores sin porcentaje: distribuye el 100 entre
-- las correctas y ajusta el último centésimo. No cambia valores ya configurados.
WITH correctas AS (
    SELECT id,
           count(*) OVER (PARTITION BY id_cuestionario_pregunta_plantilla) AS cantidad,
           row_number() OVER (
               PARTITION BY id_cuestionario_pregunta_plantilla ORDER BY orden, id
           ) AS posicion
    FROM public.cuestionario_opcion_plantilla
    WHERE es_correcta
)
UPDATE public.cuestionario_opcion_plantilla o
SET puntaje = CASE
    WHEN c.posicion = c.cantidad
        THEN 100 - round(100.0 / c.cantidad, 2) * (c.cantidad - 1)
    ELSE round(100.0 / c.cantidad, 2)
END
FROM correctas c
WHERE o.id = c.id AND o.puntaje IS NULL;

UPDATE public.cuestionario_opcion_plantilla
SET puntaje = 0 WHERE puntaje IS NULL;

ALTER TABLE public.cuestionario_opcion_plantilla
    ALTER COLUMN puntaje SET NOT NULL,
    ALTER COLUMN puntaje SET DEFAULT 0;

DO $restricciones$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.cuestionario_pregunta_plantilla'::regclass
          AND conname = 'cuestionario_pregunta_nombre_ck'
    ) THEN
        ALTER TABLE public.cuestionario_pregunta_plantilla
            ADD CONSTRAINT cuestionario_pregunta_nombre_ck CHECK (btrim(nombre) <> '');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.cuestionario_opcion_plantilla'::regclass
          AND conname = 'cuestionario_opcion_puntaje_ck'
    ) THEN
        ALTER TABLE public.cuestionario_opcion_plantilla
            ADD CONSTRAINT cuestionario_opcion_puntaje_ck CHECK (puntaje BETWEEN 0 AND 100);
    END IF;
END
$restricciones$;

COMMENT ON COLUMN public.cuestionario_pregunta_plantilla.nombre
    IS 'Nombre interno para identificar la pregunta en el banco.';
COMMENT ON COLUMN public.cuestionario_opcion_plantilla.puntaje
    IS 'Porcentaje (0 a 100) del puntaje_maximo de la pregunta. Incorrectas: 0. Correctas: suman 100.';

-- El total de preguntas = 100 y las reglas por tipo se validan en la API
-- al guardar el cuestionario completo, dentro de una transacción.
-- SI_NO, si ya existe en el catálogo, se conserva; no se ofrece en este editor.
COMMIT;
