-- MDG: PERSONA Y PLANTILLAS - SOLO ESTRUCTURA
-- Ejecutar una sola vez, despues del script original, en BD_USUARIO_PRUEBA.
-- Crea 16 tablas: Persona y las 15 del bloque de plantillas.
-- Incluye PK, FK, NOT NULL, UNIQUE y CHECK basicos.
-- Los catalogos quedan vacios: sus datos se insertaran en otro paso.
-- Las validaciones de plantillas completas y totales se implementaran despues.
-- usuario.id_persona admite NULL mientras se vinculan las cuentas existentes.

BEGIN;


-- 1. PERSONA
CREATE TABLE public.persona (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    apellido_paterno VARCHAR(100) CHECK (btrim(apellido_paterno) <> ''),
    apellido_materno VARCHAR(100) CHECK (btrim(apellido_materno) <> '')
);


-- Vinculo estructural con la tabla usuario que ya existe.
-- No modifica los datos actuales ni asigna personas automaticamente.
ALTER TABLE public.usuario
    ADD COLUMN id_persona INTEGER,
    ADD CONSTRAINT usuario_persona_uq UNIQUE (id_persona),
    ADD CONSTRAINT usuario_persona_fk FOREIGN KEY (id_persona)
        REFERENCES public.persona(id) ON DELETE RESTRICT;


-- 2. TIPO_INSTRUMENTO
CREATE TABLE public.tipo_instrumento (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL UNIQUE CHECK (btrim(nombre) <> '')
);


-- 3. INSTRUMENTO_PLANTILLA
CREATE TABLE public.instrumento_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_tipo_instrumento INTEGER NOT NULL
        REFERENCES public.tipo_instrumento(id) ON DELETE RESTRICT,
    id_creador INTEGER NOT NULL
        REFERENCES public.persona(id) ON DELETE RESTRICT
);


-- 4. ESCALA_SIMPLE_PLANTILLA
CREATE TABLE public.escala_simple_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_plantilla INTEGER NOT NULL UNIQUE
        REFERENCES public.instrumento_plantilla(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> '')
);


-- 5. ESCALA_SIMPLE_OPCION_PLANTILLA
CREATE TABLE public.escala_simple_opcion_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_simple_plantilla INTEGER NOT NULL
        REFERENCES public.escala_simple_plantilla(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje NUMERIC(10,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 99999999.99),
    CONSTRAINT escala_simple_opcion_orden_uq
        UNIQUE (id_escala_simple_plantilla, orden)
);


-- 6. ESCALA_COMPUESTA_PLANTILLA
CREATE TABLE public.escala_compuesta_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_plantilla INTEGER NOT NULL UNIQUE
        REFERENCES public.instrumento_plantilla(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> '')
);


-- 7. ESCALA_COMPUESTA_ITEM_PLANTILLA
CREATE TABLE public.escala_compuesta_item_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_compuesta_plantilla INTEGER NOT NULL
        REFERENCES public.escala_compuesta_plantilla(id) ON DELETE CASCADE,
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    CONSTRAINT escala_compuesta_item_orden_uq
        UNIQUE (id_escala_compuesta_plantilla, orden)
);


-- 8. ESCALA_COMPUESTA_OPCION_PLANTILLA
CREATE TABLE public.escala_compuesta_opcion_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_compuesta_plantilla INTEGER NOT NULL
        REFERENCES public.escala_compuesta_plantilla(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje NUMERIC(10,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 99999999.99),
    CONSTRAINT escala_compuesta_opcion_orden_uq
        UNIQUE (id_escala_compuesta_plantilla, orden)
);


-- 9. RUBRICA_PLANTILLA
CREATE TABLE public.rubrica_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_plantilla INTEGER NOT NULL UNIQUE
        REFERENCES public.instrumento_plantilla(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> '')
);


-- 10. RUBRICA_FILA_PLANTILLA
CREATE TABLE public.rubrica_fila_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_plantilla INTEGER NOT NULL
        REFERENCES public.rubrica_plantilla(id) ON DELETE CASCADE,
    encabezado VARCHAR(200) NOT NULL CHECK (btrim(encabezado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje_max NUMERIC(10,2) NOT NULL CHECK (puntaje_max > 0 AND puntaje_max <= 99999999.99),
    CONSTRAINT rubrica_fila_orden_uq
        UNIQUE (id_rubrica_plantilla, orden)
);


-- 11. RUBRICA_NIVEL_PLANTILLA
CREATE TABLE public.rubrica_nivel_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_plantilla INTEGER NOT NULL
        REFERENCES public.rubrica_plantilla(id) ON DELETE CASCADE,
    encabezado VARCHAR(200) NOT NULL CHECK (btrim(encabezado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    CONSTRAINT rubrica_nivel_orden_uq
        UNIQUE (id_rubrica_plantilla, orden)
);


-- 12. RUBRICA_CELDA_PLANTILLA
CREATE TABLE public.rubrica_celda_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_nivel_plantilla INTEGER NOT NULL
        REFERENCES public.rubrica_nivel_plantilla(id) ON DELETE CASCADE,
    id_rubrica_fila_plantilla INTEGER NOT NULL
        REFERENCES public.rubrica_fila_plantilla(id) ON DELETE CASCADE,
    descripcion TEXT NOT NULL CHECK (btrim(descripcion) <> ''),
    puntaje NUMERIC(10,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 99999999.99),
    CONSTRAINT rubrica_celda_fila_nivel_uq
        UNIQUE (id_rubrica_fila_plantilla, id_rubrica_nivel_plantilla)
);


-- 13. TIPO_PREGUNTA
CREATE TABLE public.tipo_pregunta (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo VARCHAR(40) NOT NULL UNIQUE
        CHECK (codigo IN ('SELECCION_UNICA', 'SELECCION_MULTIPLE', 'VERDADERO_FALSO', 'SI_NO')),
    nombre VARCHAR(80) NOT NULL CHECK (btrim(nombre) <> '')
);


-- 14. CUESTIONARIO_PLANTILLA
CREATE TABLE public.cuestionario_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_plantilla INTEGER NOT NULL UNIQUE
        REFERENCES public.instrumento_plantilla(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    instrucciones TEXT NOT NULL CHECK (btrim(instrucciones) <> '')
);


-- 15. CUESTIONARIO_PREGUNTA_PLANTILLA
CREATE TABLE public.cuestionario_pregunta_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_cuestionario_plantilla INTEGER NOT NULL
        REFERENCES public.cuestionario_plantilla(id) ON DELETE CASCADE,
    id_tipo_pregunta INTEGER NOT NULL
        REFERENCES public.tipo_pregunta(id) ON DELETE RESTRICT,
    enunciado TEXT NOT NULL CHECK (btrim(enunciado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje_maximo NUMERIC(10,2) NOT NULL
        CHECK (puntaje_maximo > 0 AND puntaje_maximo <= 99999999.99),
    CONSTRAINT cuestionario_pregunta_orden_uq
        UNIQUE (id_cuestionario_plantilla, orden)
);


-- 16. CUESTIONARIO_OPCION_PLANTILLA
CREATE TABLE public.cuestionario_opcion_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_cuestionario_pregunta_plantilla INTEGER NOT NULL
        REFERENCES public.cuestionario_pregunta_plantilla(id) ON DELETE CASCADE,
    texto TEXT NOT NULL CHECK (btrim(texto) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    es_correcta BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT cuestionario_opcion_orden_uq
        UNIQUE (id_cuestionario_pregunta_plantilla, orden)
);


COMMIT;
