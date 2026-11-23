# Despliegue · Supabase Free + Vercel Hobby

Guía operativa canónica. Separa la **primera instalación** de una **actualización incremental**. Los comandos remotos son referencias para una operación autorizada, no pasos de QA local. El historial de ejecuciones está en [Verificación](verification.md).

## 1. Confirmar destino y permiso

- Confirma con el responsable el proyecto y entorno de Supabase, el equipo/proyecto y entorno de Vercel, y el alias de producción. Contrasta esos destinos con la vinculación efectiva de ambas CLI y con el backend que utilizará el build de producción. Una sesión iniciada, una CLI vinculada o un alias público no son autorización.
- Solicita por el flujo normal el permiso explícito y delimitado para inspección remota, exportación de datos, aplicación del plan SQL, publicación y verificaciones. Si hay discrepancias, dudas o falta permiso para el siguiente paso, detente y escálalo. No cambies vínculos ni variables para forzar una coincidencia.
- Maneja la vinculación y las credenciales por canales privados. En documentos, chat de relevo e informes deja solo estado, versiones y resultados redactados: sin identificadores reales, enlaces, nombres, credenciales, cuerpos de respuesta ni archivos de datos.

## 2. Primera instalación (proyectos nuevos)

1. Crea un proyecto Supabase **Free** y verifica que sea nuevo. En Authentication deja Email habilitado y desactiva el registro público (*Allow new users to sign up*). Haz el login de Supabase CLI y la vinculación al destino autorizado desde tu terminal.
2. Revisa el listado y el dry-run de la sección siguiente. En una base nueva el plan debe contener todas las migraciones versionadas de [`supabase/migrations/`](../supabase/migrations/) en orden, sin seed ni roles. Aplica solo ese plan aprobado y confirma el historial resultante.
3. En Authentication → Users → Add user, crea y confirma el usuario del primer organizador. Con su identificador de Auth, añade la fila correspondiente a `public.organizers` desde SQL Editor bajo autorización; un usuario Auth sin esa fila no tiene permisos administrativos. No uses una cuenta de demostración.
4. Vincula un proyecto Vercel **Hobby** para uso personal/no comercial, con esta carpeta como raíz, framework Next.js, Node.js **22.x**, `npm ci` y `npm run build`. Se puede publicar por CLI sin publicar un repositorio Git.
5. En Vercel → Project Settings → Environment Variables, configura `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` para **Production**, ambas del mismo proyecto Supabase confirmado. No uses destinos ni claves locales, credenciales privilegiadas ni `TEST_DATABASE_URL`. Si hay Preview, confirma su backend por separado; no ejecutes pruebas automatizadas contra producción.
6. Publica y verifica según la sección 4. Configura el alias HTTPS de producción como **Site URL** en Supabase Auth. El acceso por contraseña no necesita SMTP ni enlaces mágicos. Crea el padrón y el partido reales solo como parte de la puesta en marcha autorizada: no se copian automáticamente desde local.

## 3. Actualización incremental (base con datos)

Desde la raíz y **solo tras confirmar destino y permiso**:

```sh
npx supabase migration list --linked
npx supabase db push --linked --dry-run
```

- Compara historial local/remoto y plan contra la entrega aprobada. Para el despliegue del **22 de noviembre de 2026**, el remoto debía tener 001–004 y el dry-run listar **solo** [005](../supabase/migrations/202611130005_promote_confirmed_sub.sql) → [006](../supabase/migrations/202611130006_demote_confirmed_starter.sql) → [007](../supabase/migrations/202611130007_guard_legacy_companion_demotion.sql), en ese orden, sin seed ni roles. Es una expectativa de esa entrega, no un listado fijo para futuras versiones. Si el historial diverge o aparece una migración extra, faltante o fuera de orden, no apliques el plan.
- Antes del push, genera los respaldos autorizados en almacenamiento privado fuera del repositorio y del envío a Vercel. Sustituye los marcadores por rutas privadas; mantén separados esquema y datos:

  ```sh
  npx supabase db dump --linked --schema public --file RUTA_PRIVADA_ESQUEMA
  npx supabase db dump --linked --schema public --data-only --file RUTA_PRIVADA_DATOS
  ```

  Esto es un **respaldo parcial de `public`**, no una copia integral: no incluye Auth, roles ni otros esquemas. Comprueba que ambas salidas terminaron correctamente y que los archivos existen, sin divulgar su contenido. En la entrega documentada **no se ensayó la restauración**. Si se exige un restore verificado para proceder, detente hasta que se autorice y se demuestre en un destino aislado; nunca lo ensayes en producción.
- Si el plan no cambió y se autorizó aplicarlo, ejecuta `npx supabase db push --linked` y confirma con `npx supabase migration list --linked` que las versiones previstas están registradas. En esa entrega, **005→006→007 completas antes de publicar la app** que consume las RPC. Un registro ausente, fallo o resultado incierto bloquea la publicación: vuelve a comprobar el estado antes de reintentar.
- No uses `--include-seed`, `--include-roles` ni `db reset`, ni ejecutes `seed.sql`, restaures datos o cargues fixtures como parte del despliegue.

## 4. Publicación por alias, smoke y reversión

1. Con el esquema confirmado y el build apuntando al backend autorizado, publica la app con el procedimiento aprobado (por CLI, `npx vercel --prod`). Antes de publicar, identifica la versión anterior que podría recibir el alias si falla la nueva. Después, confirma el estado **READY** y que **el alias de producción** resuelve a la versión esperada; comprobar únicamente la dirección individual del despliegue no valida lo que usan los jugadores.
2. **Smoke anónimo** contra ese alias, en un navegador sin cookies ni sesión: abre la ruta pública del partido autorizado y observa la solicitud de la propia página para la acción `view` (POST a `/api/rpc`). El origen del navegador debe coincidir con el alias que recibe el POST; no simules ni omitas el control de origen. Comprueba por separado el estado HTTP de la página y de la API, y que la vista no muestre controles ni datos privados. **`view` no es una sonda de solo lectura:** puede escribir en la base al materializar un cierre vencido. Acuerda el partido y autoriza ese posible efecto **antes de abrir la página**, porque esta puede disparar la consulta. Registra solo resultados y agregados autorizados, no el partido, su enlace ni la respuesta.
3. **Smoke privado**, por separado y solo con acceso autorizado: verifica que una sesión permitida abre la vista privada prevista y que no está expuesta sin sesión. Si la vista consulta `view`, aplica la misma precaución de cierre. No hagas inscripciones, cambios de lista, operaciones de juego ni cobros para completar el smoke ordinario. Sin permiso o sesión, deja esta parte pendiente. Un HTTP 200 anónimo no demuestra el acceso privado ni los flujos de organizador.
4. Si falla la app, evalúa con el responsable devolver el alias a la versión compatible anterior. **El rollback de Vercel no revierte las migraciones de Supabase.** Confirma compatibilidad con el esquema ya aplicado, vuelve a comprobar el alias y repite los smokes autorizados. Una corrección del esquema o restauración requiere un plan y una aprobación separados; no improvises SQL inverso.

## QA local y operación

- Sigue [Pruebas y build](../README.md#pruebas-y-build) y la [validación del backend de pruebas](../skills/operacion-segura/SKILL.md#antes-de-escribir-fixtures) antes de generar fixtures. No ejecutes integración SQL ni Playwright contra producción.
- Mantén las cuotas y condiciones de Supabase Free/Vercel Hobby. No actives servicios pagos. Guarda las exportaciones por los canales privados acordados y recuerda que el servicio gratuito no garantiza disponibilidad.
