# LAZARIS · Backend

Usa Node.js 24 y PostgreSQL. Conserva tu archivo `.env` o configura uno a partir de `.env.example`.

Si ya aplicaste los scripts 01 a 07, ejecuta `sql/08_facultades.sql`, revisa las cinco vinculaciones y ejecuta una vez `sql/09_modelos_evaluacion.sql`. Solo para una base vacía, sigue las instrucciones del script 01 y ejecuta los nueve archivos en orden.

Ejecuta `npm ci` para instalar dependencias y `npm run dev` para iniciar la API. Las pruebas de `npm test` usan una base temporal de PGlite.

Consulta la [guía de modelos](../LEEME_MODELOS.md) para revisar el funcionamiento y las migraciones.
