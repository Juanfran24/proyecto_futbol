# Nuestro Partido · Fase 1

PWA móvil en español para convocar el fútbol semanal, registrar minutos reales y cobrar **solo efectivo**. Next.js App Router + React + TypeScript estricto; Supabase PostgreSQL/Auth. Preparada para Supabase Free y Vercel Hobby. No necesita que el computador del organizador permanezca encendido una vez desplegada. Instalar la PWA es opcional; abre los enlaces normalmente desde WhatsApp.

## Ejecutar en local

Requisitos: Node.js **22.16 o superior**, npm, Docker Desktop iniciado (contenedores Linux). La CLI de Supabase es una dependencia local; no necesitas instalarla globalmente.

```sh
npm ci
npm run db:start
```

El primer inicio descarga imágenes y puede tardar varios minutos. Aplica automáticamente `supabase/migrations/` y `supabase/seed.sql` en la base local nueva. Consulta las claves **locales**:

```sh
npx supabase status
```

Copia `.env.example` a `.env.local`. Completa `NEXT_PUBLIC_SUPABASE_ANON_KEY` con la clave `anon` (legacy) que muestra el comando. Conserva la URL local `http://127.0.0.1:54321`. No uses `service_role`, secret key ni JWT secret. Luego:

```sh
npm run dev
```

Abre http://localhost:3000. Studio: http://127.0.0.1:54323.

### Actualizar una instalación existente sin perder partidos

Con Supabase local iniciado, aplica solo las migraciones pendientes:

```sh
npx supabase migration up --local
```

La migración `202611130002_unified_registration.sql` habilita hasta 4 cambios y el registro unificado con acompañante. Conserva los partidos, inscripciones, sesiones y pagos existentes. **No uses `db:reset` para actualizar una base con datos que quieras conservar.** Para un proyecto remoto, sigue la [guía canónica de despliegue](docs/deployment.md).

`202611130003_companions_sub_only.sql` establece cambio obligatorio para los acompañantes, también al reutilizar fichas o reinscribirse. Normaliza solicitudes pendientes y no reescribe listas históricas ni partidos jugados.

**Organizador ficticio local:** `organizador@example.test` / `FutbolDemo2026!`.

El padrón comienza vacío y no se crea ningún partido de ejemplo automáticamente. Las personas nuevas entran al padrón cuando el organizador aprueba su solicitud desde el enlace común del partido. Crea tu partido desde **Nuevo partido**. Las pruebas automatizadas crean sus propias fichas, invitaciones y partidos temporales y los eliminan al terminar.

Para probar el acceso personal, genera una invitación para una ficha real desde **Padrón** y ábrela en otro perfil/navegador sin sesión de organizador. Las invitaciones usan 32 bytes aleatorios; no hay enlaces personales de demostración permanentes.

Para repetir todo desde cero **solo en tu base local de pruebas** (borra sus datos):

```sh
npm run db:reset
```

Para detener los servicios locales: `npm run db:stop`. El celular puede consultar el despliegue HTTPS sin PC. Usar una IP LAN en desarrollo exige configurar Supabase con una URL accesible y HTTPS para PWA/cookies; no es la configuración de producción recomendada.

## Recorrido completo

### Interfaz móvil

La navegación del organizador queda fija abajo en celulares, con cinco destinos: Lista, Juego, Efectivo, Padrón y WhatsApp. Incluye búsqueda de jugadores sin depender de tildes, filtros de pagos, asistencia con controles táctiles, sugerencias de sale/entra según el minuto y confirmaciones en una hoja inferior cancelable. El reparto y las validaciones siguen siendo de PostgreSQL; la UI no confirma cambios de forma optimista.

`DESIGN.md` documenta el sistema visual, accesibilidad y referentes consultados (Impeccable / UI UX Pro Max), sin nuevos servicios ni dependencias visuales. Para verificar solo la adaptación, contraste y navegación, confirma primero el [backend efectivo de pruebas](skills/operacion-segura/SKILL.md#antes-de-escribir-fixtures):

```sh
npx playwright test e2e/ui.spec.ts
```

Las capturas de 320/390/768/1280px quedan en `test-results/` (no se publican ni versionan).

1. Organizador: ingresa, crea el partido (fechas ingresadas explícitamente en hora Bogotá; almacenamiento UTC), costo COP y 2, 3 o 4 cambios. Son 14 titulares y 60 minutos. En **Cupos de cambios** puedes ajustar un partido abierto hasta C4; aumentar promueve por orden, y reducir no puede dejar fuera a alguien ya confirmado.
2. En **Padrón**, crea fichas individuales e invitaciones personales. El organizador envía cada invitación solo a esa persona. Revocar invalida todas las sesiones derivadas. Para recuperar otro navegador, revoca lo anterior y genera una nueva invitación.
3. En **WhatsApp** hay dos mensajes: **Convocatoria general**, para compartir inicialmente en el grupo principal, y **Convocatoria para completar cupos**, para compartir después si hace falta. Ambos contienen solo nombre del partido, hora/fecha en Bogotá, cancha, **Cierra la convocatoria** y **el mismo y único enlace** `/p/ID`. No llevan etiquetas de grupos, costo ni reglas adicionales. `Acepto titular o cambio` toma primero titular y, si está lleno, cambio; `Exclusivamente cambio` nunca ocupa titular. Dar de baja y reconfirmar obtiene una nueva posición en el orden. Antes del cierre, una baja recalcula roles por el orden original, incluyendo ascenso de cambios elegibles.
4. El enlace muestra **Tu inscripción**, sin separar públicos. Quien ya activó su sesión personal puede confirmar en un toque. Una persona nueva escribe su nombre individual y solicita revisión. Cualquiera puede elegir **Voy a llevar un invitado** y registrar su nombre. **Los invitados acompañantes van obligatoriamente de cambio**, sin selector de preferencia: si todos los cambios están ocupados, esperan aunque haya titulares libres. Esta regla se impone también en PostgreSQL al aprobar, reutilizar una ficha, promover o reinscribir; no se puede evitar enviando `ANY` manualmente. No se permite aprobar como invitado a quien ya está confirmado como titular sin revisar antes su inscripción existente. La preferencia propia no cambia. Ambas solicitudes se guardan en una sola transacción; si algún dato es inválido, se revierte todo. Las solicitudes pendientes no reservan cupos. El organizador ve quién viene con quién y aprueba a cada persona, reutilizando su ficha si existe. No se unen homónimos automáticamente ni se crean cuentas para jugadores. Los enlaces anteriores con `?grupo=...` abren la misma pantalla.
5. Antes del cierre, una baja promueve por orden a quien acepte el rol. La hora del servidor bloquea nuevas confirmaciones aunque no exista cron. Cada consulta materializa el cierre y la versión oficial; también puedes cerrar anticipadamente. Después, solo el organizador registra bajas o reemplazos y cada modificación publica una versión auditada. La espera NO está confirmada. Los reemplazos de convocatoria se hacen antes del inicio del juego. Cancelar no genera cargo; según la regla de frecuencia acordada, la no asistencia sí cuenta para el aviso privado, aunque se haya avisado.
6. **Juego**: marca asistencia/ausencia de cada confirmado y quién realmente arranca. Inicia el cronómetro, registra sale/entra y minuto/segundo editable. Permite reingresos, corrección o eliminación de eventos; PostgreSQL reproduce toda la secuencia y rechaza estados imposibles. El reloj es una sugerencia basada en `started_at`; los eventos usan segundos explícitos.
7. Revisa asistencia, alineación, eventos, omisiones y minutos. Los tramos abiertos se proyectan hasta 60 y se etiquetan provisionales. **Sin tramos registrados** queda visible para revisión, nunca se convierte en 60 minutos. La revisión explícita reconoce que los jugadores sin tramos tienen 0 minutos documentados; no inventa juego. Registra/corrige antes de confirmar esa revisión. Se admite menos de 14 en cancha, nunca más.
8. **Efectivo**: revisa el reparto antes de fijarlo. Cuota base `floor(costo/asistentes)`; los primeros `costo mod asistentes` UUID ascendentes pagan un peso adicional. La suma es exacta y determinista, sin penalizar bajas/ausencias. Fijar cargos bloquea asistencia; no se modifica un reparto ya cobrado en esta fase.
9. Marca pagado con un toque. Revertir registra autor y hora. Finaliza con o sin deuda: los cargos no desaparecen y se pueden cobrar/revertir después. Copia el reporte de pendientes.

**Límites deliberados:** una vez iniciado el juego no se altera la convocatoria, sino asistencia y eventos. El registro de juego se cierra al finalizar; los cobros siguen abiertos. No hay descuentos ni prioridades automáticas en fase 1. Los organizadores habilitados comparten administración de esta única comunidad (no es un SaaS multi-grupo).

## Participación, frecuentes y grupo raíz

Desde el inicio del organizador o el padrón, abre **Participación y grupos** (`/admin/participacion`). La vista es privada y muestra ranking por número de asistencias, porcentaje, racha actual y evidencia de los últimos seis partidos. No modifica cupos ni prioridad de titularidad.

- Solo cuentan partidos **FINALIZADOS**, con registro revisado y `started_at` real. El historial empieza en el alta del jugador; un recién llegado no hereda ausencias anteriores. Los partidos abiertos, sin revisar o sin inicio registrado no generan faltas.
- La regla elegida por el usuario es **toda no asistencia**: no anotarse, baja avisada, ausencia confirmada y espera sin asistir cuentan. Una asistencia corta la racha. Los minutos no determinan la presencia y no se inventan minutos por falta de eventos.
- Para alguien marcado como frecuente, **3 o más faltas consecutivas** desde su último ingreso generan un aviso en el inicio administrativo y en el panel. Se consulta al abrir o actualizar y cada 60 segundos mientras la pantalla está abierta; no requiere cron, correo, push ni servicios pagos.
- **Mover al grupo raíz** requiere confirmación del organizador y que la racha siga vigente. Una asistencia nueva, un cambio de grupo concurrente o datos desactualizados obligan a revisar de nuevo. Los reintentos no duplican el cambio.
- Descender **no elimina** ficha, invitaciones, sesiones, historial, inscripciones ni deudas; tampoco añade cargos. El jugador conserva el acceso al registro común. No se fuerza ningún descenso automático.
- **Marcar como frecuente** permite un ingreso manual. Conserva estadísticas históricas y empieza una racha nueva desde ese ingreso; repetir la misma operación no reinicia arbitrariamente el seguimiento.
- Cada cambio registra autor, fecha, motivo, racha y partidos que sirvieron de evidencia. Es administración de esta comunidad, no integración con grupos reales de WhatsApp: retirar o añadir allí a la persona sigue siendo una tarea manual. La pantalla lo recuerda expresamente.

La migración `202611130004_participation_groups.sql` conserva todos los datos existentes y toma el alta original como inicio de seguimiento para los frecuentes actuales. No se importan chats ni se atribuyen asistencias anteriores a los registros de la app.

## Pruebas y build

Con Supabase local iniciado y migraciones aplicadas, verifica el [backend efectivo de pruebas](skills/operacion-segura/SKILL.md#antes-de-escribir-fixtures) **antes de ejecutar cualquier prueba que escriba o arranque fixtures**, incluidos los automáticos de worker. Si no lo puedes verificar, no ejecutes esas pruebas.

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:participation
npx playwright install chromium
npm run test:e2e
npm run build
npm audit
```

`test:integration` usa `TEST_DATABASE_URL` o la URL local predeterminada. **Rechaza hosts remotos**. Necesita el organizador del seed; crea sus propias fichas/partidos, usa conexiones concurrentes y los roles reales `anon`/`authenticated`, y limpia solo sus UUID. No usa mocks para las reglas SQL.

Casos: último cupo simultáneo; invitado pendiente y nombre inválido; reutilización de padrón; promoción y cierre por hora del servidor; reemplazo versionado; 25 minutos con reingreso; corrección y evento inválido; reparto exacto; pago simultáneo/idempotente y reversión; permisos de jugador/RLS/helpers; deuda conservada y cobrada tras finalizar; canje/revocación de sesiones. Incluye concurrencia por C4, aumento idempotente de cupos, límites al reducir/cerrar e inscripción propia con acompañante atómica, sin reservas pendientes. Las pruebas unitarias verifican también que cada convocatoria tiene solo cinco líneas y el mismo único enlace.

Playwright puede arrancar Next.js o reutilizar un servidor ya iniciado. El puerto web local no garantiza que la app use el mismo Supabase local que el runner SQL: verifica ambos según la sonda anterior antes de arrancar Playwright. Chromium con viewport/touch de iPhone 13 cubre el recorrido del organizador, reintentos, activación sin cuenta, cobros privados, desconexión, PWA, adaptación móvil y registro con acompañante; no certifica Safari/iOS real. Usa datos de prueba locales y no resetees la base ni corras pruebas durante migraciones o reinicios. La limpieza debe limitarse a los UUID propios de la corrida; consulta el [pendiente de limpieza E2E](docs/verification.md#pendiente-estático-de-e2e).

Las trazas en `test-results/` están excluidas de Git. No compartas trazas crudas: reporta solo hallazgos y resultados redactados.

Ver `docs/verification.md` para los resultados ejecutados. No hace falta proyecto remoto para verificarlos.

## Desplegar con Supabase Free y Vercel Hobby

La [guía canónica de despliegue](docs/deployment.md) es la única referencia operativa para una primera instalación o actualización incremental. Usa solo destinos y operaciones autorizados.

La [evidencia del 22 de noviembre de 2026](docs/verification.md#despliegue-incremental-y-qa--22-de-noviembre-de-2026) documenta un despliegue histórico. No da por vigente el estado del alias, del esquema ni de la app: confírmalos mediante la guía cuando corresponda.

No hay cron de pago: el candado se valida en cada operación/consulta con `clock_timestamp()` de PostgreSQL, bajo bloqueo de partido. La pantalla refresca cada 30 segundos; no depende de eso para impedir altas tardías. Con cero tráfico, el cierre se materializa en la siguiente consulta, sin aceptar confirmaciones vencidas. Las respuestas erróneas revierten su transacción; la consulta siguiente persiste el cierre.

**Presupuesto:** mantenerse dentro de las cuotas gratuitas. Hobby es para uso personal/no comercial y está sujeto a sus condiciones. Free puede pausar proyectos por inactividad y no ofrece SLA ni backups de pago; comprueba límites actuales y exporta periódicamente por canales privados. No hay garantía de disponibilidad ni de gratuidad por encima de cuotas. No se necesita dominio propio. No activar upgrades, servicios pagos o transferencias.

## Seguridad y arquitectura

- Todas las tablas tienen RLS y sin permisos directos para `anon`/`authenticated`. Las entradas de dominio son `app_rpc`, `join_match`, `set_match_sub_limit` y `participation_rpc`; los helpers no tienen EXECUTE público. Cada función `SECURITY DEFINER` fija `search_path`. `auth.uid()` se valida contra organizadores; no se confía en un rol enviado por el cliente. `join_match` obtiene identidad y bloqueo desde la RPC existente, sin aceptar un ID de jugador arbitrario. El reporte y los cambios de grupo son solo para organizadores; jugadores no consultan rachas ajenas ni ejecutan descensos.
- Las invitaciones y sesiones solo guardan SHA-256; tokens aleatorios de 256 bits, cookies HttpOnly/SameSite=Lax/Secure en HTTPS. Invitación en fragmento URL, no query string, para no enviarla al servidor en la navegación; canje explícito por POST. Una invitación sigue siendo canjeable hasta revocación; no compartirla. La sesión dura 180 días. No hay secretos de servidor en el bundle ni tokens en localStorage.
- Jugador solo ve listado del partido, versión pública y su propia identidad. Padrón completo, solicitudes, eventos internos, auditoría y cobros solo al organizador. Los enlaces de partido son enlaces compartidos, no una garantía de confidencialidad del listado de participantes. No registrar datos sensibles adicionales.
- Escrituras pasan por `/api/rpc`, con control de origen, cookies y validación de entrada. Incluso una llamada directa a PostgREST pasa por la autorización de PostgreSQL. La clave anon es pública y no es una autorización de organizador.
- Bloqueo `SELECT ... FOR UPDATE` de partido antes de validar/escribir; las acciones sin partido usan bloqueo transaccional advisory. Una inscripción por jugador/partido; posiciones **C1–C4 únicas** y un único pago activo por cargo. Idempotencia por actor y UUID; payload distinto con la misma clave se rechaza. El registro propio y del acompañante se confirma o revierte como una unidad. Los vínculos entre solicitudes y acompañantes solo aparecen en la vista del organizador. Doble toque/reintento conserva la clave en memoria hasta respuesta confirmada; al recargar, las claves únicas siguen impidiendo duplicados de inscripción/pago.
- No confirmar cambios optimistas. Ante desconexión se muestra que el resultado no quedó confirmado en pantalla y se permite reintentar. No hay cola offline: el service worker solo prepara una página pública de desconexión, jamás cachea API, padrón, cobros ni HTML privado.
- Auditoría de cada mutación: actor, acción, solicitud y fecha; no almacena tokens en claro. Las publicaciones guardan snapshots versionados. Correcciones/eliminaciones de eventos conservan el ID y los valores anteriores en auditoría; pagos conservan importe/autor y reversión.
- Endpoints sin claves de servicio. Para una comunidad pequeña se usa Auth y la limitación integrada de Supabase; no se implementa CAPTCHA ni protección anti-spam avanzada. El enlace de invitados puede recibir solicitudes falsas: revísalas, no ocupan cupo y no generan cargos.

## Fases posteriores (no activadas)

1. Parseo asistido de chat con IA, siempre con revisión humana y sin bots de WhatsApp.
2. Sugerencias de equidad/prioridad de titularidad a partir de los segundos efectivos guardados desde el primer partido. El seguimiento de asistencia y grupos descrito arriba ya está activo, pero no aplica prioridades automáticamente.
3. Propuesta: descuento del **20 % sobre tarifa normal** para quienes queden dentro de un umbral de menor participación efectiva, independientemente de si fueron titulares o cambios. **Umbral y fecha de activación pendientes**, a decidir con datos reales. En fase 1 se reparte por igual, sin aplicar esa propuesta.

Quedan fuera transferencias, comprobantes, bots y cualquier servicio pago.
