# Nuestro Partido · UI móvil

## Contexto
Una herramienta para operar, no una landing de marketing. Jugadores que confirman desde WhatsApp y un organizador que necesita registrar asistencia, cambios y efectivo con una mano, a menudo en la cancha. El dato confirmado por PostgreSQL siempre tiene prioridad sobre una animación o un cambio optimista.

## Dirección visual
- Mantener la identidad verde cancha `#173c2d`, lima `#e1f49a` y papel claro `#f5f6f1`.
- Fondos claros para lectura bajo luz exterior; superficies oscuras reservadas al contexto del partido, cronómetro y caja.
- Una familia de sistema, tamaños fijos, cifras tabulares para minutos/importes y jerarquía sin titulares gigantes en las pantallas operativas.
- SVG propios con trazo consistente, sin fuentes de iconos, imágenes remotas ni bibliotecas adicionales.
- Bordes sutiles, separación por grupos y sombras solo para overlays/navegación. Evitar animaciones decorativas y respetar movimiento reducido.

## Reglas de interacción
- A 600px o menos, cinco destinos en una navegación inferior persistente, con espacio seguro iOS. «Lista» se anuncia como «Convocatoria» a tecnologías de asistencia.
- Objetivos táctiles de al menos 44px; acciones principales de 48px. Inputs de 16px para evitar zoom al enfocarlos en iOS.
- Al cambiar de sección, llevar el contenido y el foco a su inicio sin obligar a recorrer de nuevo el encabezado.
- Formularios secundarios bajo demanda: nueva convocatoria y alta de jugador. Asistencia se recoge al iniciar y puede expandirse durante el juego para corregirla.
- Confirmaciones de acciones sensibles en `<dialog>` nativo: sheet en móvil, modal en escritorio; foco inicial en Volver, Escape cancela y no escribe datos.
- Cobro en un toque, sin modal adicional. Reversión explícita y auditada. Filtros de todos/pendientes/pagados y búsquedas que ignoran tildes.
- Sale/entra muestra sugerencias según alineación, eventos y segundo indicado; no sustituye las validaciones transaccionales del servidor. Al editar se muestran todos los asistentes y se precarga el evento.
- No mostrar éxito antes de recibir y refrescar el resultado confirmado. Los reintentos conservan su idempotencia.
- Un único enlace de registro para todos: nombre propio cuando no hay sesión y opción «Voy a llevar un invitado» con ficha individual. El acompañante va obligatoriamente de cambio: mostrar esta regla en texto, no un selector. Si no queda cambio, espera aunque haya titulares libres. Mostrar explícitamente las solicitudes pendientes, sin confundirlas con un cupo confirmado.
- Convocatoria general y para completar cupos son dos textos breves con el mismo enlace. En la UI se usa «Cierra la convocatoria», no terminología técnica de candado. Hasta 4 cambios configurables antes del cierre.
- Estados vacíos orientan al siguiente paso; mensajes de error explican cómo reintentar. No ocultar advertencias sobre esperas, minutos sin registrar o fijación de cargos.
- Participación y grupos: acceso privado desde el inicio y el padrón, ranking por asistencias con porcentaje/contexto, evidencia de los últimos partidos y aviso desde 3 faltas seguidas. El descenso requiere confirmación y no elimina al jugador. Separar claramente el estado en la app del ajuste manual de WhatsApp. Sin datos revisados, mostrar «Sin datos», no una racha inventada.

## Referencias consultadas
- [Impeccable](https://github.com/pbakaus/impeccable): modo Operate, jerarquía, adaptación, estados y accesibilidad.
- [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill): adaptación móvil, contraste, foco y resiliencia de textos/controles.

Se usaron como guía de diseño; no se ejecutaron instaladores, hooks, agentes ni servicios externos. No se añadieron dependencias de runtime. No se modifican el esquema, los permisos ni las reglas de negocio por un ajuste visual.

## Verificación
`e2e/ui.spec.ts` comprueba anchos 320/390/768/1280px, ausencia de desbordamiento horizontal, áreas táctiles de navegación, foco/cancelación del diálogo, búsqueda sin tildes, navegación inferior y contraste de las superficies principales. Guarda capturas en `test-results/` para inspección. Estas comprobaciones no sustituyen una auditoría exhaustiva ni una prueba en dispositivos físicos.
