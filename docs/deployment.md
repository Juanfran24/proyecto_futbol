# Primera versión en la web · Supabase Free + Vercel Hobby

La aplicación está preparada para publicarse, pero **todavía no se ha desplegado**: faltan tus cuentas y autorización de los proyectos remotos. La web desplegada funciona por HTTPS desde el celular sin mantener encendido el computador. No necesitas comprar dominio.

## 1. Crear las cuentas y el proyecto de base de datos

1. Crea o usa tu cuenta de Supabase. Crea un proyecto **Free**, sin addons pagos, y guarda la contraseña de PostgreSQL de forma privada.
2. En Authentication mantén **Email habilitado** para que el organizador pueda ingresar con contraseña. Desactiva el **registro público / Allow new users to sign up**. No desactives el proveedor Email.
3. En tu terminal, dentro de esta carpeta, ejecuta:

   ```sh
   npx supabase login
   npx supabase link --project-ref TU_PROJECT_REF
   ```

   Completa el acceso en el navegador y escribe la contraseña de base solo cuando la terminal la solicite. El `project-ref` está en la URL/configuración del proyecto; no es una contraseña. No pegues contraseñas ni tokens en el chat o en archivos de código.

## 2. Aplicar el esquema remoto sin datos ficticios

Revisa que el proyecto enlazado sea el correcto y esté vacío si es tu primer despliegue:

```sh
npx supabase db push --dry-run
npx supabase db push
```

Esto aplica **todos** los archivos de `supabase/migrations/` en orden, incluido el seguimiento de asistencia y grupos. No uses `--include-seed`, no ejecutes `seed.sql` en producción y no utilices `db reset --linked`.

Los partidos, jugadores y sesiones de tu Supabase local **no se copian automáticamente** al remoto. Para la primera versión, crea allí el padrón y partido reales; tus pruebas locales permanecen intactas. No exportes los usuarios ni las invitaciones ficticias.

## 3. Habilitar al primer organizador

En Supabase → Authentication → Users → Add user, crea tu usuario real con correo y contraseña segura y confirma el correo. Copia su UUID y ejecuta en SQL Editor:

```sql
insert into public.organizers(user_id, name)
values ('UUID_DEL_USUARIO_AUTH_REMOTO', 'Tu nombre');
```

Un usuario Auth sin esa fila no tiene permisos administrativos. No uses `organizador@example.test` ni la contraseña de demostración.

## 4. Vincular Vercel Hobby

Usa una cuenta personal de Vercel en **Hobby**, para el uso personal/no comercial de este proyecto. En la misma carpeta del proyecto:

```sh
npx vercel login
npx vercel link
```

Completa los accesos desde el navegador. En el asistente de vinculación crea o elige el proyecto, deja la carpeta actual como raíz y usa Next.js. En Project Settings usa Node.js **22.x**, instalación `npm ci` y build `npm run build`.

No hace falta un repositorio Git para este primer despliegue por CLI. Si después quieres despliegues automáticos, puedes subir el código a GitHub y conectar el repositorio. `.gitignore` y `.vercelignore` excluyen variables locales, pruebas, capturas, dependencias y datos de Supabase del envío por CLI.

## 5. Configurar variables en Vercel

En Vercel → Project → Settings → Environment Variables, agrega para **Production**:

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL HTTPS del proyecto remoto |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave pública `anon` del proyecto remoto |

No uses la URL `127.0.0.1`, las claves locales, `service_role`, secret key, contraseña de base, JWT secret ni `TEST_DATABASE_URL`. La clave anon es pública y no sustituye permisos: RLS y las RPC autorizan cada operación. Si posteriormente despliegas Preview, decide explícitamente qué proyecto Supabase usará; no ejecutes pruebas automáticas contra producción.

## 6. Publicar

Con la vinculación y las variables listas:

```sh
npx vercel --prod
```

El comando devuelve la URL HTTPS de producción. Pon esa URL en Supabase → Authentication → URL Configuration → Site URL. Si cambias variables de Vercel, vuelve a desplegar. El acceso por contraseña no necesita SMTP ni magic links.

Si quieres que el agente realice el despliegue, completa antes los logins y la vinculación en tu terminal, configura las variables en Vercel y comunícale solo **el project-ref de Supabase, el nombre del proyecto de Vercel y la autorización explícita para publicar**. No necesita que envíes claves privadas por chat. El agente podrá revisar migraciones pendientes y publicar desde esta carpeta usando las sesiones CLI ya autorizadas.

## 7. Verificar antes de compartir con el equipo

- Ingresa como organizador real por la URL HTTPS.
- Añade las fichas reales, crea un partido y comprueba fecha/hora de Bogotá y cierre.
- Abre el enlace común desde otro perfil o celular: no debe mostrar cobros ni administración.
- Envía una solicitud real de prueba y apruébala. Un acompañante debe quedar solo como cambio o en espera.
- Copia las dos convocatorias y comprueba que usen la URL pública, nunca localhost.
- Abre **Participación y grupos** como organizador: sin partidos finalizados revisados no debe haber faltas inventadas. La racha se activa al registrar partidos reales.
- Prueba la instalación opcional: navegador normal o Compartir → Añadir a inicio en iOS. La conexión es necesaria para confirmar datos.

No publiques fixtures de pruebas ni lances `test:integration`/Playwright contra producción. Para comprobar juego/caja sin ensuciar el historial real utiliza el entorno local.

## Presupuesto y operación

No hay cron, IA, bots, almacenamiento de comprobantes ni servicios pagos. Mantén las cuotas de Supabase Free/Vercel Hobby y sus condiciones de uso; no actives upgrades ni addons. Free puede pausar proyectos por inactividad y no ofrece garantías de disponibilidad. Conserva exportaciones privadas de los datos reales y revisa las cuotas de ambos paneles.

Cambiar grupos en la aplicación no elimina ni agrega personas en WhatsApp: ese paso lo realiza manualmente el organizador.
