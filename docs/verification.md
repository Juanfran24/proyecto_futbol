# Verificación de la entrega

Ejecutada el **13 de noviembre de 2026**, en Windows, Node.js 22.16.0 / npm 11.18.0, Next.js 16.4.6, Supabase CLI 2.122.1 y PostgreSQL 17 de Supabase local sobre Docker Desktop. Sin credenciales de proyecto remoto y sin mocks de PostgreSQL.

## Resultados finales

| Verificación | Resultado |
|---|---|
| Migración y seed desde base local nueva (`supabase db reset`) | Correcto |
| `npm run lint` | Correcto, sin errores ni advertencias |
| `npm run typecheck` | Correcto, TypeScript estricto |
| `npm test` | 7 pruebas unitarias correctas |
| `npm run build` | Build de producción correcto, incluidas rutas PWA e iconos PNG |
| `npm run test:integration` | Todos los casos SQL correctos |
| `npx supabase db lint --local` | Sin errores ni advertencias de esquema/funciones |
| `npm run test:e2e` | 9 pruebas correctas en Chromium móvil emulado, incluidos participación/grupos, registro unificado, adaptación UI y contraste |
| `npm audit` | 0 vulnerabilidades |
| Registro público en Supabase Auth | Rechazado: `Signups not allowed for this instance`; login del organizador funciona |

### Casos solicitados, ejecutados en PostgreSQL real

1. **Último cupo simultáneo:** dos conexiones realizan confirmaciones concurrentes; un solo titular y el otro en espera. C1/C2 únicos.
2. **Invitados:** solicitud pendiente no modifica inscripciones; `Juan +1` viola la validación; aprobar reutilizando una ficha no crea una segunda inscripción.
3. **Baja y candado:** promoción por orden, bloqueo por reloj del servidor sin cron, rechazo de operaciones tardías del jugador; reemplazo de organizador genera v2 y auditoría. Se probaron también solicitud de reemplazo después del candado, baja sin promoción automática, confirmación explícita de vacante y versiones hasta v4. Las marcas preliminares de asistencia del cancelado/reemplazado se eliminan para que no generen cargos.
4. **Minutos:** entra 30, sale 50, reingresa 55 → **1.500 segundos / 25 minutos**. Corregir el primer evento a 29 produce 26 minutos; restaurarlo produce 25. Un evento imposible se rechaza sin persistirlo. Ausente sin tramos no recibe 60 minutos ficticios.
5. **Efectivo:** cargos suman exactamente $180.001; ausentes excluidos. Dos peticiones concurrentes, tanto con distintas claves como con la misma clave, dejan un único pago activo. Reversión conserva autor y fecha.
6. **Permisos y deuda:** la vista de jugador excluye padrón/cobros/datos internos; operaciones de organizador rechazadas; lectura directa de cargos y ejecución del helper privado denegadas. Finalizar conserva un cargo pendiente y permite cobrarlo o revertirlo después.

Adicionales: ascenso del cambio elegible a titular antes que una persona posterior; máximo de 14 simultáneos (el intento número 15 se revierte); canje idempotente y revocación inmediata de todas las sesiones de una invitación.

### Navegador real, viewport móvil emulado

1. Organizador inicia sesión, crea partido, inscribe jugadores, cierra, confirma asistencia y alineación, inicia, registra cambio, revisa minutos, fija reparto, cobra y finaliza con deuda. Cobra el pendiente después. Se simula pérdida de la respuesta de un evento **ya confirmado en PostgreSQL**: el reintento conserva la clave y no duplica el evento. Verifica texto oficial versionado.
2. Jugador sin cuenta activa invitación, conserva cookie HttpOnly/SameSite=Lax, entra al enlace común y no ve cobros. Se corta la conexión: aviso visible, lectura fallida señalada y recarga atendida por la página offline del service worker.
3. Escritura desde origen ajeno recibe HTTP 403.
4. Manifiesto `standalone` e icono PNG 512×512 disponibles, sin peticiones a servicios externos para generarlos.

### Actualización UI móvil

Se volvió a ejecutar el recorrido completo después de incorporar la navegación inferior, nuevos estilos y confirmaciones mediante `dialog` nativo. Se conservaron las pruebas de idempotencia, cobro posterior al cierre y desconexión.

- Adaptación comprobada a **320, 390, 768 y 1280px**, sin desbordamiento horizontal; los destinos de navegación mantienen al menos 44×44px.
- Formularios secundarios desplegables, búsqueda de `Julian` que encuentra `Julián`, navegación inferior fija en móvil y sticky en escritorio.
- Confirmación modal con foco inicial en Volver; Escape cierra sin ejecutar el candado.
- Contraste AA comprobado sobre los textos/controles de las superficies principales de la convocatoria; no equivale a una auditoría exhaustiva de accesibilidad.
- Capturas reales de inicio, convocatoria, confirmación, caja, juego y cobro guardadas en `test-results/` para revisión visual. No se publican datos del padrón en recursos estáticos ni en un servicio externo de capturas.
- Sin cambios en migraciones, permisos o reglas de negocio, y sin nuevas dependencias de runtime. Referentes y decisiones en `DESIGN.md`.

### Ampliación a C4 y registro unificado

- Se aplicó `202611130002_unified_registration.sql` con `supabase migration up --local`, **sin resetear la base**. Antes y después quedaron los mismos **2 partidos existentes**, con la misma huella de sus UUID; las pruebas automatizadas también dejaron esos dos partidos intactos al limpiar sus fixtures.
- Conexiones concurrentes por el último puesto **C4**: una persona obtiene C4 y la otra espera; C1–C4 únicos. Se probó creación con 4 cambios y ampliación 2→4 con promoción, reintento idempotente, rechazo de reducción con confirmados, límite máximo y permisos/cierre.
- Inscripción propia con sesión + acompañante en una transacción; doble envío deja una inscripción y una solicitud. Un `Juan +1` como acompañante revierte también la inscripción propia iniciada en esa operación.
- Persona nueva y acompañante: dos solicitudes vinculadas, ninguna reserva cupo. Aprobación individual reutiliza fichas existentes. Un usuario no identificado nunca obtiene cupo confirmado solo por escribir un nombre.
- Tras el cierre, nuevas solicitudes no cambian cupos ni versión oficial hasta aprobación y reemplazo explícitos. La identidad de una solicitud de un jugador con sesión se resuelve en el servidor.
- Prueba móvil adicional: creación/edición de 4 cambios, pantalla única de inscripción, checkbox y nombre de acompañante, aprobación individual y dos textos de cinco líneas con el mismo enlace. Enlaces antiguos con `?grupo=...` abren esa misma pantalla.
- Textos comprobados sin categorías «Frecuentes»/«Invitados», costo ni reglas adicionales; el cierre se muestra como **Cierra la convocatoria**.
- Lint, tipos, build, SQL lint, pruebas unitarias/integración/navegador aprobados. Auditoría de dependencias: 0 vulnerabilidades.

### Invitados obligatoriamente de cambio y retirada del ejemplo

- Se aplicó incrementalmente `202611130003_companions_sub_only.sql`. Los acompañantes quedan siempre con `SUB_ONLY`; su selector de preferencia se eliminó.
- Integración real: enviar `guest_preference=ANY` se normaliza a `SUB_ONLY`; aprobar al invitado lo asigna a cambio, no a titular. Con cambios llenos queda en espera aunque haya titulares libres; una baja de cambio lo promueve. Cancelar/reinscribir con `ANY` no evita la restricción. Intentar titularidad por actualización directa o reemplazo se rechaza.
- Reutilizar una ficha que ya figura como titular no cambia silenciosamente su rol: la aprobación duplicada se rechaza y conserva la inscripción original.
- A petición del usuario se eliminó únicamente el ejemplo «Fútbol del sábado», UUID `33333333-3333-4333-8333-333333333333`. Se comprobó en la misma transacción que los datos de los demás partidos permanecían iguales. El partido del lunes del usuario se conservó.
- Se retiró el partido automático de `seed.sql`. Los tests de navegador usan UUID temporales propios y los limpian al terminar, sin recrear el ejemplo retirado. Tras todas las pruebas quedó únicamente el partido del usuario.
- Lint, tipos, pruebas unitarias/integración y las 7 pruebas de navegador aprobados; SQL lint sin errores. Las comprobaciones se realizaron sin resetear la base.

### Participación y grupos

- Se aplicó `202611130004_participation_groups.sql` sin resetear datos: se conservaron el partido del lunes y los 18 jugadores con su clasificación previa. Los fixtures y sus cambios de grupo se limpiaron al terminar; no quedaron partidos ficticios ni descensos de jugadores reales.
- Integración real: ranking por asistencias y porcentaje; racha de tres por no anotarse, baja avisada y ausencia; asistencia corta la racha; personas nuevas no heredan partidas anteriores; partidos sin finalizar o sin revisar no cuentan. Un miembro del raíz no recibe el aviso de permanencia de frecuentes.
- Una decisión con datos desactualizados se rechaza. Dos peticiones concurrentes con igual clave generan un único cambio auditado, con autor, racha y evidencia. El descenso conserva ficha, sesión válida, historial y deuda pendiente; no crea pagos ni cargos.
- Reingresar a frecuentes reinicia únicamente la racha desde el ingreso, manteniendo totales históricos. Se comprobaron denegaciones a jugadores en reporte, cambios de grupo, tabla de auditoría de grupos y helpers SQL.
- Navegador móvil: aviso en el inicio administrativo, búsqueda, evidencia de los tres partidos, cancelación de la confirmación, descenso manual al raíz, recordatorio de ajuste manual en WhatsApp y reingreso con racha cero. Ruta privada comprobada contra un visitante anónimo.
- Sin desbordamiento a 320/390/768/1280px y captura revisada en `test-results/`. En total, **7 unitarias y 9 pruebas de navegador** aprobadas, además del recorrido SQL anterior y las nuevas pruebas de participación. Lint, tipos, build y SQL lint correctos; 0 vulnerabilidades reportadas.
- La guía para publicar la primera versión con cuentas propias, sin compartir secretos por chat ni subir datos ficticios, está en `docs/deployment.md`. El despliegue remoto aún no se ha realizado.

### Padrón inicial sin datos ficticios · 14 de noviembre de 2026

- Se eliminaron de Supabase local los 18 jugadores originales de demostración, una invitación y sus 11 sesiones. Antes de borrar se comprobaron UUID y nombres exactos y la ausencia de inscripciones, asistencia, sustituciones, solicitudes, cambios de grupo y cargos asociados. La transacción verificó que los partidos no cambiaran.
- Se conservó el organizador y el partido `dcab8e73-f53c-4196-815c-813a3bd3d16f` («Fútbol los lunes 10PM», ABIERTO). No se reseteó la base ni se modificó el proyecto remoto.
- `seed.sql` ya no incorpora jugadores ni invitaciones. Las pruebas de navegador generan fichas con UUID aleatorios e invitaciones temporales; la prueba SQL de capacidad también genera sus propios jugadores.
- Ejecutados después del cambio: lint, typecheck, build, 7 pruebas unitarias, integración SQL completa y 9 pruebas de navegador, todos correctos. Comprobación final tras limpiar fixtures: 0 jugadores, 0 invitaciones, 0 sesiones personales, 1 organizador y únicamente el partido del usuario.

## Alcance de lo no verificado

- **No se desplegó ni probó en Supabase remoto/Vercel:** no se proporcionaron cuentas, proyecto ni permisos de despliegue. `README.md` detalla migración, primer organizador y variables para hacerlo sin servicios pagos.
- No se ejecutaron pruebas en un iPhone/Android físico ni Safari nativo. Chromium emula viewport/touch de iPhone 13; no equivale a certificar iOS ni a probar la instalación desde el menú del sistema operativo.
- No se han activado ni probado funcionalidades de fases futuras (IA, equidad y descuento); solo quedan documentadas.

No quedó bloqueada ninguna de las pruebas de integración solicitadas por falta de dependencias: se instalaron Chromium y la CLI y se levantó Supabase local con Docker.

## Despliegue incremental y QA · 22 de noviembre de 2026

Esta entrada añade evidencia de una operación posterior a las entradas históricas que indicaban que aún no había despliegue remoto. El procedimiento está en la [guía canónica de despliegue](deployment.md).

### Evidencia de la operación remota

- El dry-run listó únicamente las migraciones **005 → 006 → 007**, sin seed ni roles. Se generaron exportaciones separadas del esquema `public` y sus datos; no incluyeron Auth y **no se ensayó un restore**.
- Se confirmó la aplicación de las tres migraciones antes de publicar la app. El despliegue de Vercel quedó **READY** en el **alias de producción**.
- Smoke **anónimo, sin sesión** por el alias: GET de la página del partido y consulta API `view`, ambos **HTTP 200**.
- Antes y después se observaron los mismos indicadores del partido: **ABIERTO, v0, sin inicio y 15 inscripciones**. Son comprobaciones puntuales; no demuestran identidad de todas las filas ni validan acceso privado o flujos de organizador en producción.

### QA histórico de la entrega operativa · 22 de noviembre de 2026

- **Pruebas del implementador:** lint, comprobación de tipos, build, **7 pruebas unitarias**, integración SQL y **18 E2E en Chromium sobre Windows**, correctos. Los recorridos con viewport móvil emulado no certifican Safari ni dispositivos físicos; no se probaron.
- **Revisiones estáticas independientes:** evidencia separada de la ejecución del implementador. No cuentan como reejecución independiente de suites ni como smoke privado en producción.

## QA de la entrega documental · 23 de noviembre de 2026

Estas comprobaciones se limitan al workspace local de Windows. No se consultaron servicios remotos, no se publicó y no se revalidó el estado actual de producción.

### Primera pasada documental

| Comando | Resultado |
|---|---|
| `git diff --check` | Correcto; el chequeo adicional validó baseline documental, 18 enlaces/anclas y el filtro de privacidad del contenido propio. |
| `npm run lint` | Correcto. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Correcto. |
| `npm test` | 7/7 unitarias. |
| `npm run build` | Correcto en copia temporal sin archivos de entorno; aviso de dos lockfiles por el aislamiento. |
| `node scripts/all-integration.mjs` | Cinco suites correctas. Antes de escribir, una sonda de solo lectura comprobó la identidad del clúster Docker local y las migraciones 001–007. Sin cargar `.env.local`; los conteos de control coincidieron antes y después. |

### Ronda de corrección documental

| Comando reejecutado | Resultado |
|---|---|
| `git diff --check` | Correcto; comprobación adicional de alcance, historial, enlaces/anclas y privacidad de los cambios. |
| `npm run lint` | Correcto. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Correcto. |
| `npm test` | 7/7 unitarias. |
| `npm run build` | Correcto en copia temporal sin archivos de entorno; mismo aviso de dos lockfiles. |
| `node scripts/all-integration.mjs` | Cinco suites correctas, tras confirmar de nuevo la identidad del clúster local y las versiones 001–007. Conteos de control iguales antes y después; sin cargar `.env.local`. |

- El QA revisor reportó **6/6** en un recorrido estático de los seis escenarios de la [rúbrica](../skills/operacion-segura/SKILL.md#rúbrica-de-seis-escenarios-sintéticos). Fue revisión manual, sin Gemini confirmado ni ejecutado y sin baseline de evaluación comparativo; no es una eval automatizada ni una prueba de la app.
- **E2E no reejecutado** en ninguna pasada documental: no se verificó el backend efectivo de la app en ejecución. Los 18 E2E de Chromium en Windows corresponden al historial del 22 de noviembre. Safari, dispositivos físicos, restore y smoke privado en producción no se probaron.

### Pendiente estático de E2E

La revisión de [E2E móvil](../e2e/mobile.spec.ts) detectó dos huecos preexistentes, **no observados en ejecución**: la limpieza borra la auditoría del partido sin retirar antes las entradas de idempotencia asociadas a sus claves; y la limpieza solo conoce el UUID cuando la página navega al partido. Si la creación se confirma en PostgreSQL pero se pierde la respuesta y no hay navegación, puede quedar un partido que la limpieza no puede identificar. El caso existente de respuesta perdida cubre un evento posterior, no la creación. Queda pendiente comprobar los dos caminos en un backend local verificado y asegurar limpieza por UUID y claves de la propia corrida. No se modificaron las pruebas ni la app.
