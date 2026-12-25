# ADR-001 — Ocupaciones, recursos, capacidad, horarios, estados, snapshots, márgenes y concurrencia

**Estado:** aprobado conceptualmente; detalles técnicos pendientes de validación durante la implementación.  
**Prioridad:** P0 diseño. **Responsable:** Jaime/BookingCore.  
**Referencias:** rondas 1–4.1, 5.1, 6, actas de cierre; `docs/booking-engine.md`, `docs/database.md`, `docs/quality.md`, `TODO.md` (BC-FND-01/03/04, BC-LIFECYCLE-01, BC-AVL-01, BC-BOOK-01, BC-PARTIAL-01, BC-RES-01, BC-GRP-01, BC-REC-01, BC-WL-01, BC-ICS-01).

## Contexto

El modelo actual es `Booking` 1:1 con un servicio/profesional, disponibilidad semanal simple, GiST por `staffId`, snapshots `priceCents/durationMinutes/bufferMinutes`, estados rígidos y sin recursos/grupos/recurrencia/capacidad. BookingCore 1.0 requiere un motor genérico de reservas y ocupación de recursos/capacidad para barbería, estética y otros sectores.

## Decisiones aprobadas (vinculantes para 1.0)

### Entidades conceptuales y responsabilidades

- **`Booking`**: contrato comercial (cliente, estado comercial, totales/moneda, política efectiva snapshot, pack/series, notas, versión, idempotencia/createdBy/timestamps, auditoría/outbox).
- **`BookingItem`**: línea de servicio/prestación (servicio, variante, pack, profesional nullable, `GroupSession`?), orden, horario planificado/original/real, snapshots inmutables (precio, duración, márgenes, nombres, política), fulfillment (`scheduled/in_progress/completed/no_show/interrupted/cancelled`), vínculo a allocations.
- **`Allocation`** (`StaffAllocation`, `ResourceExclusiveAllocation`, `ResourceSharedUsage`, `SessionAllocation` o tablas equivalentes con FKs reales): ocupación de propietario por rango/segmento, `[occupiedFrom, occupiedUntil)`, estado/release; fuente única de ocupación; no el estado comercial.
- **`Hold`**: retención temporal expirable (aprobación, verificación, pago futuro/oferta waitlist si se aprueba) con estado/expiry/lease; nunca bloqueo indefinido sin política.
- **`BookingEnvelope`/gap**: envolvente de reserva multiservicio y `G` global unido a la envolvente; huecos internos no se ofrecen automáticamente; liberación solo por operación explícita compatible.
- **`ScheduleRule` / `ScheduleSeason` / `ScheduleException` / `Block` / `StaffAbsence`**: horarios semanales por ámbito (BUSINESS/STAFF/RESOURCE), temporadas, excepciones por fecha/rango (festivos/cierres/aperturas), bloqueos/ausencias/mantenimiento; turnos nocturnos pospuestos.
- **`Resource` / `ResourceGroup` / `ResourceGroupMember` / `ServiceResourceRequirement`**: recursos exclusivos y compartidos con capacidad, grupos equivalentes, requisitos múltiples por servicio/variante, horarios/bloqueos propios, reservas sin profesional (`staffId` nullable).
- **`Service` / `ServiceCategory` / `ServiceVariant` / `StaffService` / `StaffServiceVariant` / `Pack` / `PackItem`**: catálogo, categorías simples, variantes excluyentes, overrides por profesional/variante, packs sum/fixed con prorrateo.
- **`GroupSession` / `GroupSessionEnrollment` / `GroupSessionSeat`**: sesiones grupales (nombre obligatorio `GroupSession` para evitar colisión con `Session` de Better Auth), plazas múltiples/nominales, capacidad max/min, precios por plaza/fijo de grupo, asistencia/no-show/parcial.
- **`Series`**: regla de recurrencia diaria/semanal/quincenal/mensual, límites 60 ocurrencias/1 año configurables dentro de tope, ocurrencias materializadas con `occurrenceKey` único; modificación/cancelación una/siguientes/todas respetando pasado.
- **`WaitlistEntry` / `WaitlistOffer`**: lista de espera FIFO servicios/recursos/sesiones con invitados, aviso no bloqueante/sin auto-reserva.
- **`BookingEvent`/auditoría/outbox/idempotencia**: historial append-only, eventos/notificaciones transaccionales.

### Horarios y disponibilidad

- Precedencia determinista: excepción de fecha/rango del ámbito > temporada vigente > plantilla semanal base; staff/recurso con reglas propias se intersectan con negocio salvo **excepción positiva autorizada** (permiso específico + justificación); cierres/festivos business bloquean salvo excepción explícita autorizada; `StaffAbsence`/`Block`/mantenimiento siempre restan. Solapes/contradicciones se validan al guardar; desempate defensivo documentado.
- Múltiples franjas diarias; turnos que cruzan medianoche pospuestos (modelo preparado); DST con Temporal: horas inexistentes no se ofrecen como inicio de cita, ventanas se ajustan al tiempo real, horas ambiguas generan dos instantes seleccionables por instante (no por HH:MM), `maxLeadDays` en días civiles.
- **Márgenes**: `Bpre`, `D` (servicio), `Bpost`, `G` global entre reservas independientes; `O_i = [S_i - Bpre_i, E_i + Bpost_i)`; encadenado `S_{i+1} = E_i + Bpost_i + Bpre_{i+1}`; permanencia cliente `[S_1, E_N)`; `G` una sola vez al final de la reserva independiente; margen fuera de horario **restrictivo por defecto**, configurable antes/después; **ningún margen se recorta silenciosamente**.
- Cambios de agenda ejecutan análisis de impacto/aviso; no mutan reservas existentes silenciosamente; concurrencia con creación vía versión/locks/revalidación.

### Máquina de estados y prestación

- Separación: estado comercial (`pending/confirmed/cancelled/expired` + aprobación), fulfillment (`scheduled/in_progress/completed/no_show/interrupted/cancelled`), ocupación (allocation/hold/envelope).
- Transiciones centralizadas en dominio con actor/permiso/tiempo/ocupación/evento/notificación/idempotencia:
  - `pending→confirmed/cancelled/expired`
  - `confirmed→in_progress/no_show/cancelled`
  - `in_progress→completed/interrupted` (interrupción excepcional con motivo/auditoría; cancelación en curso fuera de flujo normal)
  - terminales `completed/no_show/cancelled/expired` solo corregibles con permiso/motivo/auditoría/revalidación.
- **Inicio anticipado** permitido si hay disponibilidad efectiva (validar allocations/bloqueos/recursos/sesión; registrar `actualStartedAt` y extender ocupación si procede con auditoría).
- **No-show** solo tras tolerancia configurable desde la hora de inicio (no antes), con auditoría/estado.
- **Finalización/liberación temprana** confirmada por profesional/negocio respetando márgenes; liberar recurso puede ser comando separado; `completed` **no** libera automáticamente ocupación/margen.
- **Interrupción** estado propio, motivo obligatorio, ocupación/margen según fin real, no cuenta como completada en estadísticas.
- **Pendientes** bloquean temporalmente con caducidad configurable (sin valor 0 silencioso; expiración perezosa + scheduler; `Hold`), avisos; modificar pendiente conserva expiración original; verificación invitado ≠ aprobación comercial.

### Snapshots e integridad histórica

- Snapshots inmutables salvo modificación explícita auditada: servicio/variante/pack y nombres localizados, profesional(es), precio/moneda, duración, márgenes, política combinada (intersección más exigente; pack solo endurece) y reglas de modificación aceptadas.
- Cambios de fecha/hora con mismas condiciones usan snapshot original; cambios de profesional/servicio/variante recalcular condiciones efectivas y muestran/aceptan nuevas condiciones explícitamente (cotización/quote/hash/versión/confirmación atómica; reserva original intacta si falla; conflicto de slot no destruye).
- `StaffService`/`StaffServiceVariant`: nullable = hereda, `0` = explícito; precedencia por campo `StaffServiceVariant > StaffService > ServiceVariant > Service`; elegibilidad AND de puertas; variantes un grupo excluyente; `StaffServiceVariant` dispersa no matriz completa.
- Migración de datos legacy **honesta**: copiar solo hechos existentes (`priceCents`, `durationMinutes`, `bufferMinutes` actual como margen posterior legado, `startsAt`, `endsAt`, `occupiedUntil`, estado), `bufferBefore=0` justificado por inexistencia; nombres/política/instantes reales desconocidos quedan `null`/`legacy_incomplete`; no inventar snapshots ni copiar nombres actuales como históricos; claim/evidencia y fallback documentados.

### Concurrencia, capacidad y cancelaciones parciales

- **Locks ordenados** canónicos: ámbitos agenda/ocupación (`Staff`, `Resource`, `ResourceGroup`, `Session` ordenados por tipo/id) → `Booking`/`BookingItem`/`Enrollment`/`Hold`/`Allocation` ordenados por id; nunca Booking antes que ámbito; pre-leer y revalidar si cambia; transacciones cortas sin HTTP; reintento acotado `40P01/40001`; idempotencia actor+operación+hash; version optimista.
- **Profesional/recurso exclusivo**: GiST/Exclusion por propietario y rango `[startsAt, endsAt)` en allocations activas, tablas separadas con FKs reales.
- **Recurso compartido con capacidad**: **no** suma de intersecciones; se calcula **máximo de ocupación simultánea** mediante barrido de eventos de inicio/fin en `[s,e)` bajo `SELECT ... FOR UPDATE` de `Resource` (fin antes que inicio en igual instante, semiabierto), comprobando `max_existing(t)+q <= capacity`; holds vencidos se expiran en la misma transacción; O(n log n) con n acotado; ejemplo válido: A `[09:00–10:00)` q1, B `[10:30–11:30)` q1, nueva C `[09:30–11:00)` q1 en capacity 2 → aceptar (max 2, aunque suma intersectada 3).
- **Sesiones/capacidad**: capacidad por plazas/seats con lock de `GroupSession` y contador/lock atómico (`used+q <= capacity`), `CHECK`; no GiST binario; holds/pending cuentan hasta expirar; cancelaciones parciales liberan cupo; mínimo `capacityMin` **solo avisa** al negocio, no auto-cancela; precio per_place vs fijo grupo; asistencia/no-show por plaza.
- **Cancelación parcial**: mantener horas de items restantes; pack divisible según política (indivisible por defecto; fixed reduce parte asignada sin re-prorrateo; indivisible solo completa); envelope bloquea huecos internos por defecto para no romper gaps/márgenes; **liberar hueco interno solo cuando sea compatible con todas las ocupaciones/márgenes/reglas restantes** mediante operación explícita auditada/locks; si conflicto, rollback/resolución explícita; sin gap suelto indefinido.
- **Series**: previsualización disponibles/conflictos; confirmación atómica todo-o-nada sobre ocurrencias aceptadas (excluir conflictivas solo explícito); límites 60/1 año; día 29-31 mensual omitir/ajustar configurable con preview; modificaciones una/siguientes/todas con split de serie sin tocar pasado; occurrenceKey único/idempotencia.
- **Lista de espera**: FIFO, notificación no vinculante, no bloquea plaza ni crea reserva/asignación automática; expiración de oferta.
- **Inicio anticipado/interrupción/early release/corrección** conforme arriba y tareas explícitas `BC-LIFE-01`.

## Requisitos de PostgreSQL

- FKs reales, `NOT NULL`, `UNIQUE`, `CHECK` de rangos/fechas/precios/capacidades; sin relaciones polimórficas sin FK (tablas separadas o columnas nullable + CHECK exactamente un propietario).
- GiST por `staffId`/`resourceId` exclusivo; capacities shared/sessions por lock+contador, no GiST; tablas de auditoría append-only con permisos/triggers; events/notifications sin cascada destructiva; `expiresAt` no dependiente de `now()` en constraints.
- Migraciones Prisma `expand → backfill → contract`; nunca `db push` en existentes; backups/PITR; tests de equivalencia legacy.

## Límites acordados (propuesta a validar en implementación)

- Máx. 20 `BookingItem`/reserva; 5 requisitos de recursos/item (10 totales); 10 recursos/reserva; 50 recursos por grupo en selección; búsqueda combinatoria acotada (~1.000 combinaciones).
- Recurrencia: tope 1.0 **60 ocurrencias y 1 año** (configurable a la baja dentro del tope; ampliación futura tras rendimiento).
- `GroupSession`: capacityMax 1–500 (recomendado ≤200), seats/enrollment ≤capacityMax, máx. plazas por cliente configurable (p. ej. 10, tope 50); waitlist máx. 10 activas/cliente/servicio, barrido por lotes 100.
- `slotMinutes` 5/10/15/30; transacciones por debajo de límites; errores de límite validados en servidor.

## Decisiones técnicas pendientes de validar (no cerradas como esquema)

- Fórmula exacta de interacción `G`/envolvente cuando se libere hueco interno (`splitBooking`) y política de intercalado de reservas independientes en span de otra (recomendación: solo mediante split explícito).
- Elección de tablas separadas vs columnas nullable+CHECK para `ScheduleRule/Exception/Block`; allocations siempre tablas separadas; nombres finales/estructura de segmentos para futuras tramos de procesamiento.
- Límites definitivos y umbrales de rendimiento; forma de auditoría append-only (permisos/triggers/cadena hash) y crypto-shredding futuro.
- Política exacta de conversión legacy de `bufferMinutes`/`occupiedUntil` y de reservas legadas en agenda; confirmar migración de estados legados y fallback de política.
- Semántica de corrección de estados finales (matriz exacta) y tratamiento de precios/interrumpidos sin pagos.
- Estrategia de expansión de role/staff y convivencia con Dashild metadata.

## Consecuencias y criterios de aceptación

- Base para `BC-FND-01`…`BC-FND-04`, `BC-LIFE-01`, `BC-AVL-01`, `BC-BOOK-01`, `BC-PARTIAL-01`, `BC-RES-01`, `BC-GRP-01`, `BC-REC-01`, `BC-WL-01`, `BC-ICS-01`, `BC-CAL-01`, `BC-DASH-01`, `BC-REP-01`.
- Criterios/verificación: las pruebas de `docs/quality.md` y `TODO.md` (concurrencia, DST, capacidad shared por barrido, series atómicas, migración legacy, envelope/gaps, recursión, no doble conteo) deben pasar antes de considerar 1.0; ningún `P0` de integridad abierto.

## Riesgos

- Complejidad de multi-servicio + recursos + capacidad + recurrencia; deadlocks si no se respeta orden de locks; migración de Booking a items/alloc; ambigüedad en huecos internos; sobreingeniería de segmentos/plugins. Mitigación: ADR cerrado, hitos, límites, tests reales PostgreSQL.

## Estado de implementación

No implementado en el modelo actual; controles existentes (GiST/lock/snapshot básico) en `docs/booking-engine.md` y `BASE-03/04` de `TODO.md`. Toda decisión marcada como pendiente debe validarse antes de codificar el esquema definitivo.
