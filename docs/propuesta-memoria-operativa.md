# Propuesta portable para memoria global

Solo propuesta en el workspace: la escritura externa no está autorizada. No se aplicó nada fuera del repositorio. Revisar si existe una nota equivalente antes de adoptar el texto.

## Nota propuesta: `memory/verificacion-operativa.md`

- **2026-11-23 — Señal:** la app y el runner SQL parecen locales, pero usan vías de conexión independientes. **Acción:** comprobar la configuración efectiva del proceso/build y contrastar el backend de la app con la conexión SQL mediante una sonda local no mutante antes de crear fixtures; limpiar por UUID propios. **Evidencia:** la revisión estática encontró una comprobación de `baseURL` y una conexión SQL separada; el runner puede reutilizar un servidor web ya iniciado. **Límite:** esas comprobaciones no identifican el backend efectivo del servidor reutilizado ni prueban una coincidencia en ejecución.
- **2026-11-22 — Señal:** un despliegue tiene exportación parcial y smoke público. **Acción:** separar cobertura del respaldo, ensayo de restore, publicación por alias y smoke privado al registrar evidencia. **Evidencia:** el registro de la operación documenta una exportación parcial sin restore y respuestas HTTP 200 sin sesión tras publicar. **Límite:** no demuestra restaurabilidad, identidad total de filas ni acceso o mutaciones de administrador.

## Entrada propuesta en `MEMORY.md` · Notas verificadas

```md
- [Verificación operativa](memory/verificacion-operativa.md): valida el backend efectivo antes de escribir fixtures y distingue respaldo, restauración y alcance de smoke.
```
