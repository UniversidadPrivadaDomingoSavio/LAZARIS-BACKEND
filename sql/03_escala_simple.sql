-- Ejecutar después de los scripts de usuarios y persona/plantillas.
-- No agrega una columna para ascendente/descendente.
BEGIN;

ALTER TABLE public.instrumento_plantilla
    ADD COLUMN IF NOT EXISTS es_visible BOOLEAN NOT NULL DEFAULT FALSE;

-- Catálogo mínimo necesario. El backend consulta el ID; no supone que sea 1.
INSERT INTO public.tipo_instrumento (nombre)
VALUES ('Escala simple')
ON CONFLICT (nombre) DO NOTHING;

COMMIT;
