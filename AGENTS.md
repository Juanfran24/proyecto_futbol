# Reglas del proyecto

Entrada operativa: [skill de despliegue y verificación](skills/operacion-segura/SKILL.md).

- Next.js App Router, React, TypeScript estricto y npm (conservar package-lock.json).
- Interfaz y mensajes en español, móvil primero. Fechas UTC; presentación America/Bogota.
- Supabase Free y Vercel Hobby; sin servicios pagos, bots, transferencias ni comprobantes.
- Todas las decisiones concurrentes se ejecutan en PostgreSQL mediante RPC y bloqueo de partido. No duplicar reglas en React.
- RLS en todas las tablas. Las funciones SECURITY DEFINER fijan search_path y validan auth.uid() o sesiones de jugador con token hasheado.
- No exponer service_role ni tokens en localStorage. Cookies HttpOnly y SameSite=Lax; no cachear respuestas privadas en el service worker.
- Cada mutación del cliente utiliza una clave de idempotencia estable hasta confirmar la respuesta. Rechazar solicitudes de escritura de otro origen.
- No inferir 60 minutos por falta de eventos. Revisar asistencia, alineación y registro antes del cierre.
- Cobro solo efectivo; reparto entero exacto entre asistentes; finalización no borra deudas.
- Ejecutar lint, typecheck, build, pruebas unitarias e integración SQL antes de entregar. No afirmar verificaciones no ejecutadas.
- Fases futuras: parseo de chat IA, historial de equidad/prioridad y descuento del 20 % por baja participación efectiva (umbral y fecha pendientes). Sin activar descuentos en fase 1.
- UI móvil: seguir `DESIGN.md`; navegación inferior con safe areas, controles de 44px o más, inputs de 16px, SVG consistentes, foco visible y movimiento reducido. Verificar 320/390/768/1280px y revisar capturas reales; no introducir dependencias visuales o servicios pagos sin necesidad.
- Convocatoria actual: 14 titulares y 2–4 cambios (C1–C4 únicos). Dos textos breves de convocatoria comparten un solo enlace `/p/ID`; solo nombre, hora, cancha, cierre y enlace. Usar «Cierra la convocatoria» en lugar de «candado» en la interfaz.
- Registro unificado sin separar grupos: inscripción propia más un acompañante individual opcional, en una transacción. Personas nuevas y acompañantes requieren aprobación y no reservan mientras estén pendientes. Conservar sesiones personales y permisos existentes.
- Los acompañantes invitados son siempre `SUB_ONLY`, sin preferencia editable. Proteger aprobación, reutilización de ficha, promociones, reinscripción y reemplazos en PostgreSQL. No crear partidos de ejemplo en el seed; usar fixtures temporales propios en las pruebas y limpiarlos al terminar.
- Aplicar nuevas migraciones de forma incremental. No ejecutar `db:reset` sobre los partidos de prueba del usuario: las pruebas crean y limpian solo sus propios UUID.
- Frecuencia: solo partidos FINALIZADOS con registro revisado e inicio real, desde el alta del jugador. Toda no asistencia cuenta (incluidas bajas avisadas, espera y no anotarse); asistir corta la racha. A las 3 faltas consecutivas desde su último ingreso a frecuentes aparece aviso privado, nunca descenso ni cobro automático.
- Cambios de grupo solo por organizador, con revisión de datos vigentes, idempotencia y auditoría. Descender mantiene grupo raíz, ficha, acceso, historial y saldos; reingresar reinicia solo la racha. WhatsApp se ajusta manualmente y no se simula una expulsión real.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
