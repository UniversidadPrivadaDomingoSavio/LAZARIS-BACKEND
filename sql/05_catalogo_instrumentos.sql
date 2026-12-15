-- Ejecutar después de los scripts 01 a 04 de la entrega de Escala Simple.
-- Registra tipos; no crea plantillas ni vuelve a crear tablas existentes.
BEGIN;

INSERT INTO public.tipo_instrumento (nombre)
VALUES
    ('Escala compuesta'),
    ('Rúbrica'),
    ('Cuestionario'),
    ('Lista de cotejo')
ON CONFLICT (nombre) DO NOTHING;

COMMIT;
