---
name: pruebas-locales
description: Levanta, verifica y ejecuta el ambiente completo de pruebas locales (Supabase local, migraciones incrementales, build, integración SQL, E2E y servidor web) tras cualquier implementación o mejora.
---

# Ambiente de pruebas local tras una implementación

Usa esta guía después de implementar una funcionalidad, migración SQL o ajuste visual para validar el proyecto completo en local antes de preparar un commit o despliegue. Sigue en todo momento las reglas de [AGENTS.md](../../AGENTS.md) y la verificación previa de [operacion-segura](../operacion-segura/SKILL.md).

## 1. Prerrequisitos del entorno

- **Docker Desktop** en ejecución (contenedores Linux).
- **Node.js 22.16+** y dependencias instaladas (`npm ci` si es primera vez).
- Archivo `.env.local` copiado desde `.env.example` con la URL local (`http://127.0.0.1:54321`) y la clave `anon` local obtenida con `npx supabase status`. Nunca usar claves remotas ni `service_role`.
- En **Windows PowerShell**, si la política de ejecución bloquea scripts `.ps1`, sustituye `npm` y `npx` por `npm.cmd` y `npx.cmd`.

## 2. Iniciar base de datos local y aplicar migraciones

1. Inicia los servicios locales de Supabase (si no están activos):

   ```sh
   npm run db:start
   npx supabase status
   ```

2. Si agregaste o modificaste migraciones en `supabase/migrations/`, aplícalas **de forma incremental** sin destruir los datos locales existentes:

   ```sh
   npx supabase migration up --local
   npx supabase migration list --local
   ```

   > **Regla crítica:** No ejecutes `npm run db:reset` sobre bases locales donde existan partidos de prueba del usuario que deban conservarse. Úsalo únicamente en una base descartable desde cero.

## 3. Sonda previa antes de ejecutar pruebas que escriben

Antes de lanzar suites SQL o Playwright:

1. Confirma que la conexión SQL del runner apunta exclusivamente al clúster local (`127.0.0.1:54322`) y que las versiones esperadas figuran en `supabase_migrations.schema_migrations`.
2. Si vas a correr E2E contra `http://localhost:3000`, verifica que no haya otro servidor web previo reutilizado apuntando a un backend distinto (revisa el proceso en el puerto 3000 y su `.env.local` efectivo).
3. Asegúrate de que toda nueva prueba cree y limpie únicamente sus propios UUID al finalizar (incluyendo registros de `idempotency` antes de borrar `audit`).

## 4. Verificación estática, unitaria y build

Ejecuta en orden y detente si algún paso falla:

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

## 5. Pruebas de integración SQL (PostgreSQL real)

Con Supabase local activo y las migraciones aplicadas:

```sh
npm run test:integration
npx supabase db lint --local
```

- Para validar solo un módulo específico, puedes ejecutar su script directo (por ejemplo, `node --env-file-if-exists=.env.local scripts/guest-autocomplete-integration.mjs`).

## 6. Pruebas E2E en navegador móvil (Playwright)

Si es la primera vez en el equipo, instala Chromium: `npx playwright install chromium`.

1. Ejecuta toda la suite E2E o el archivo afectado:

   ```sh
   npm run test:e2e
   # O un caso específico:
   npx playwright test e2e/registration.spec.ts
   ```

2. Si `next dev` recarga durante las pruebas, levanta el build de producción en local (`npm run build` y luego `npm run start`) antes de lanzar Playwright.
3. Revisa las capturas generadas en `test-results/` para comprobar ausencia de desbordamiento en `320`, `390`, `768` y `1280px` sin publicar dichas capturas en Git.

## 7. Prueba manual interactiva en navegador

Para probar la interfaz manualmente desde tu navegador o celular en local:

```sh
npm run dev
```

- Abre `http://localhost:3000`.
- **Organizador local (solo en base local con seed):** `organizador@example.test` / `FutbolDemo2026!`.
- **Supabase Studio local:** `http://127.0.0.1:54323`.

## 8. Cierre del ambiente

Al finalizar las comprobaciones, verifica que no quedaron datos residuales ni cambios no deseados en el árbol de trabajo (`git status`) y detén los contenedores cuando termines:

```sh
npm run db:stop
```
