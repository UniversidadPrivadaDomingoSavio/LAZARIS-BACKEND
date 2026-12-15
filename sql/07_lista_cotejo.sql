-- LAZARIS: listas de cotejo de plantilla. Ejecutar después de 01 a 06.
-- Una lista evalúa un indicador con dos opciones: una vale 100 y otra 0.
BEGIN;

INSERT INTO public.tipo_instrumento(nombre)
VALUES ('Lista de cotejo') ON CONFLICT (nombre) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.lista_cotejo_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_instrumento_plantilla INTEGER NOT NULL UNIQUE
        REFERENCES public.instrumento_plantilla(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
    indicador TEXT NOT NULL CHECK (btrim(indicador) <> '')
);

CREATE TABLE IF NOT EXISTS public.lista_cotejo_opcion_plantilla (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_lista_cotejo_plantilla INTEGER NOT NULL
        REFERENCES public.lista_cotejo_plantilla(id) ON DELETE CASCADE,
    etiqueta VARCHAR(200) NOT NULL CHECK (btrim(etiqueta) <> ''),
    orden INTEGER NOT NULL CHECK (orden IN (1, 2)),
    puntaje NUMERIC(5,2) NOT NULL CHECK (puntaje IN (0, 100)),
    -- Se verifican al confirmar la transacción para poder intercambiar
    -- posiciones y la opción correcta sin eliminar ni cambiar sus ID.
    CONSTRAINT lista_cotejo_opcion_orden_uq
        UNIQUE (id_lista_cotejo_plantilla, orden) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT lista_cotejo_opcion_puntaje_uq
        UNIQUE (id_lista_cotejo_plantilla, puntaje) DEFERRABLE INITIALLY DEFERRED
);

-- Las restricciones limitan a dos opciones y evitan repetir 0 o 100.
-- La API exige las dos opciones completas al crear/actualizar, en una transacción.
-- No se necesita Es_Correcta: Puntaje = 100 identifica la opción correcta.
-- Las tablas de modelo y respuesta del diagrama se incorporarán con esos módulos.
COMMIT;
