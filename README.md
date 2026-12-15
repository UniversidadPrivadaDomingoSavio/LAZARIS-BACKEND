# LAZARIS · Backend

Conserva tu `.env` y ejecuta `npm install` y `npm run dev`. Consulta `.env.example` si necesitas configurar una instalación nueva.

Si ya tienes las tablas de usuarios y plantillas, ejecuta únicamente `sql/03_escala_simple.sql` y después `sql/04_vincular_usuarios_persona.sql`. No repitas 01 y 02 sobre tablas existentes.

Pruebas: `npm test`. Usan PostgreSQL embebido con PGlite y no se conectan a tu base local. El error SQL intencional de la prueba de rollback demuestra que un guardado incompleto se revierte.

La guía conjunta `LEEME_ESCALA_SIMPLE.md` explica las decisiones, endpoints y estructura del código.
