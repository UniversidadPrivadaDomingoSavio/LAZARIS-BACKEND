-- LAZARIS · Modelos de evaluación. Ejecutar una sola vez después de 01–08.
-- Requiere public.facultad(id, nombre). El catálogo se instala por separado.
-- El bloque contiene 5 tablas de estructura y 14 de contenido.
-- Las restricciones de orden se verifican al confirmar para poder intercambiar filas.
BEGIN;

-- 1. Cabecera. Publicado se reserva para la futura creación de instancias.
CREATE TABLE public.modelo_evaluacion (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_creador INTEGER NOT NULL REFERENCES public.persona(id) ON DELETE RESTRICT,
    id_facultad INTEGER REFERENCES public.facultad(id) ON DELETE RESTRICT,
    nombre VARCHAR(160) NOT NULL CHECK (btrim(nombre) <> ''),
    descripcion TEXT NOT NULL DEFAULT '',
    publicado BOOLEAN NOT NULL DEFAULT FALSE,
    es_visible BOOLEAN NOT NULL DEFAULT FALSE,
    borrador JSONB CHECK (jsonb_typeof(borrador) = 'array')
);
CREATE INDEX modelo_creador_idx ON public.modelo_evaluacion(id_creador);
CREATE INDEX modelo_facultad_idx ON public.modelo_evaluacion(id_facultad);
COMMENT ON COLUMN public.modelo_evaluacion.id_facultad IS 'NULL significa todas las facultades.';
COMMENT ON COLUMN public.modelo_evaluacion.borrador IS 'Estructura parcial del editor. No contiene respuestas ni reemplaza la configuración definitiva.';

-- 2. Dimensiones
CREATE TABLE public.dimension_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_modelo_evaluacion INTEGER NOT NULL REFERENCES public.modelo_evaluacion(id) ON DELETE CASCADE,
    nombre VARCHAR(160) NOT NULL CHECK (btrim(nombre) <> ''),
    descripcion TEXT NOT NULL DEFAULT '',
    ponderacion NUMERIC(5,2) NOT NULL CHECK (ponderacion > 0 AND ponderacion <= 100),
    orden INTEGER NOT NULL CHECK (orden > 0),
    posicion_x DOUBLE PRECISION NOT NULL,
    posicion_y DOUBLE PRECISION NOT NULL,
    UNIQUE (id_modelo_evaluacion, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 3. Criterios
CREATE TABLE public.criterio_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_dimension_modelo INTEGER NOT NULL REFERENCES public.dimension_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(160) NOT NULL CHECK (btrim(nombre) <> ''),
    descripcion TEXT NOT NULL DEFAULT '',
    ponderacion NUMERIC(5,2) NOT NULL CHECK (ponderacion > 0 AND ponderacion <= 100),
    orden INTEGER NOT NULL CHECK (orden > 0),
    posicion_x DOUBLE PRECISION NOT NULL,
    posicion_y DOUBLE PRECISION NOT NULL,
    UNIQUE (id_dimension_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 4. Indicadores. Las metas no participan en el reparto de ponderaciones.
CREATE TABLE public.indicador_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_criterio_modelo INTEGER NOT NULL REFERENCES public.criterio_modelo(id) ON DELETE CASCADE,
    descripcion TEXT NOT NULL CHECK (btrim(descripcion) <> ''),
    min_puntaje_meta_individual NUMERIC(5,2) NOT NULL CHECK (min_puntaje_meta_individual BETWEEN 0 AND 100),
    min_puntaje_meta_global NUMERIC(5,2) NOT NULL CHECK (min_puntaje_meta_global BETWEEN 0 AND 100),
    orden INTEGER NOT NULL CHECK (orden > 0),
    posicion_x DOUBLE PRECISION NOT NULL,
    posicion_y DOUBLE PRECISION NOT NULL,
    UNIQUE (id_criterio_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 5. Un instrumento por indicador. El orden está determinado por su indicador.
CREATE TABLE public.instrumento_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_indicador_modelo INTEGER NOT NULL REFERENCES public.indicador_modelo(id) ON DELETE CASCADE,
    id_tipo_instrumento INTEGER NOT NULL REFERENCES public.tipo_instrumento(id) ON DELETE RESTRICT,
    rol_respondiente VARCHAR(9) NOT NULL CHECK (rol_respondiente IN ('Evaluado','Evaluador')),
    ponderacion NUMERIC(5,2) NOT NULL CHECK (ponderacion > 0 AND ponderacion <= 100),
    con_evidencia BOOLEAN NOT NULL DEFAULT FALSE,
    con_retroalimentacion BOOLEAN NOT NULL DEFAULT FALSE,
    posicion_x DOUBLE PRECISION NOT NULL,
    posicion_y DOUBLE PRECISION NOT NULL,
    UNIQUE (id_indicador_modelo) DEFERRABLE INITIALLY DEFERRED,
    CHECK (rol_respondiente = 'Evaluador' OR (NOT con_evidencia AND NOT con_retroalimentacion))
);

-- 6–7. Escala simple
CREATE TABLE public.escala_simple_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_modelo INTEGER NOT NULL UNIQUE REFERENCES public.instrumento_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> '')
);
CREATE TABLE public.escala_simple_opcion_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_simple_modelo INTEGER NOT NULL REFERENCES public.escala_simple_modelo(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 100),
    UNIQUE (id_escala_simple_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 8–10. Escala compuesta
CREATE TABLE public.escala_compuesta_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_modelo INTEGER NOT NULL UNIQUE REFERENCES public.instrumento_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> '')
);
CREATE TABLE public.escala_compuesta_item_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_compuesta_modelo INTEGER NOT NULL REFERENCES public.escala_compuesta_modelo(id) ON DELETE CASCADE,
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    UNIQUE (id_escala_compuesta_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.escala_compuesta_opcion_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_escala_compuesta_modelo INTEGER NOT NULL REFERENCES public.escala_compuesta_modelo(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 100),
    UNIQUE (id_escala_compuesta_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 11–14. Rúbrica. El orden de filas y columnas se almacena una sola vez.
CREATE TABLE public.rubrica_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_modelo INTEGER NOT NULL UNIQUE REFERENCES public.instrumento_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> '')
);
CREATE TABLE public.rubrica_fila_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_modelo INTEGER NOT NULL REFERENCES public.rubrica_modelo(id) ON DELETE CASCADE,
    encabezado VARCHAR(200) NOT NULL CHECK (btrim(encabezado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje_max NUMERIC(5,2) NOT NULL CHECK (puntaje_max > 0 AND puntaje_max <= 100),
    UNIQUE (id_rubrica_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.rubrica_nivel_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_modelo INTEGER NOT NULL REFERENCES public.rubrica_modelo(id) ON DELETE CASCADE,
    encabezado VARCHAR(200) NOT NULL CHECK (btrim(encabezado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    UNIQUE (id_rubrica_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.rubrica_celda_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rubrica_nivel_modelo INTEGER NOT NULL REFERENCES public.rubrica_nivel_modelo(id) ON DELETE CASCADE,
    id_rubrica_fila_modelo INTEGER NOT NULL REFERENCES public.rubrica_fila_modelo(id) ON DELETE CASCADE,
    descripcion TEXT NOT NULL CHECK (btrim(descripcion) <> ''),
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 100),
    UNIQUE (id_rubrica_fila_modelo, id_rubrica_nivel_modelo) DEFERRABLE INITIALLY DEFERRED
);

-- 15–17. Cuestionario. Se conserva el reparto porcentual de cada pregunta.
CREATE TABLE public.cuestionario_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_modelo INTEGER NOT NULL UNIQUE REFERENCES public.instrumento_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    instrucciones TEXT NOT NULL CHECK (btrim(instrucciones) <> '')
);
CREATE TABLE public.cuestionario_pregunta_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_cuestionario_modelo INTEGER NOT NULL REFERENCES public.cuestionario_modelo(id) ON DELETE CASCADE,
    id_tipo_pregunta INTEGER NOT NULL REFERENCES public.tipo_pregunta(id) ON DELETE RESTRICT,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    enunciado TEXT NOT NULL CHECK (btrim(enunciado) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    puntaje_maximo NUMERIC(5,2) NOT NULL CHECK (puntaje_maximo > 0 AND puntaje_maximo <= 100),
    UNIQUE (id_cuestionario_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.cuestionario_opcion_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_cuestionario_pregunta_modelo INTEGER NOT NULL REFERENCES public.cuestionario_pregunta_modelo(id) ON DELETE CASCADE,
    texto TEXT NOT NULL CHECK (btrim(texto) <> ''),
    orden INTEGER NOT NULL CHECK (orden > 0),
    es_correcta BOOLEAN NOT NULL DEFAULT FALSE,
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje BETWEEN 0 AND 100),
    CHECK (es_correcta = (puntaje > 0)),
    UNIQUE (id_cuestionario_pregunta_modelo, orden) DEFERRABLE INITIALLY DEFERRED
);

-- 18–19. Lista de cotejo
CREATE TABLE public.lista_cotejo_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_modelo INTEGER NOT NULL UNIQUE REFERENCES public.instrumento_modelo(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> '')
);
CREATE TABLE public.lista_cotejo_opcion_modelo (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_lista_cotejo_modelo INTEGER NOT NULL REFERENCES public.lista_cotejo_modelo(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden IN (1,2)),
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje IN (0,100)),
    UNIQUE (id_lista_cotejo_modelo, orden) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE (id_lista_cotejo_modelo, puntaje) DEFERRABLE INITIALLY DEFERRED
);
COMMIT;
