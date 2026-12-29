# ADR-001 — Ocupaciones, recursos, capacidad, horarios, estados, snapshots, márgenes y concurrencia

**Estado:** aprobado y firmado por Jaime/BookingCore (2026-12-25); esquema base de `BC-FND-01` implementado y migrado. Las decisiones de motor de H3 se resolverán en sus tareas sin alterar este contrato. **Addendum de ejecución 2026-12-28 (bloque A / modelo único) vigente:** ver más abajo; el esquema base aprobado se materializa en una línea base única limpia sin compatibilidad legacy.  
**Prioridad:** P0 diseño. **Responsable:** Jaime/BookingCore.  
**Referencias:** rondas 1–4.1, 5.1, 6, actas de cierre; `docs/booking-engine.md`, `docs/database.md`, `docs/quality.md`, `TODO.md` (BC-FND-01/03/04, BC-LIFECYCLE-01, BC-AVL-01, BC-BOOK-01, BC-PARTIAL-01, BC-RES-01, BC-GRP-01, BC-REC-01, BC-WL-01, BC-ICS-01).

> **Addendum 2026-12-28 (auditoría 1.1 / decisión de dirección):** BookingCore no tiene clientes comerciales ni datos que preservar; `v0.1.0` es una demo histórica. Se elimina el requisito de compatibilidad/migración legacy con v0.1.0 y se sustituye la migración legacy honesta (`expand/backfill/contract`) por un esquema definitivo limpio. El nuevo modelo (`BookingItem`, allocations/envelopes/holds/recursos/sesiones/series) es la **única fuente de verdad**; se autoriza retirar columnas, triggers y lecturas/escrituras duplicadas heredadas y estudiar la consolidación de migraciones antes de fijar 1.0. No se exige preservar reservas ficticias de la demo; el tag `v0.1.0` se conserva como referencia. Las decisiones de entidades, márgenes, concurrencia, estados y snapshots de este ADR siguen vigentes; las referencias a migración legacy/backfill/contract quedan superseded por este addendum.

## Addendum de ejecución 2026-12-28 (bloque A / modelo único)

Estado: **implementación ejecutada en la rama temporal `feature/block-a-model-unique` (integrada en `develop`), verificada en integración (143/143, `db:verify`/`release:verify`/doctor) y revisada por Sergio (apto sin bloqueantes P0 ni regresiones; P1-1 y P2-1…P2-4 corregidos con pruebas de regresión); pendientes explícitos: E2E real.** Este addendum fija las decisiones finales de esquema y comportamiento; no cambia el contrato de negocio aprobado.

- **Línea base única:** migración `20261228120000_bookingcore_1_0_baseline` (eliminadas las 28 migraciones históricas). Sin `BookingStatus`/`SnapshotCompleteness`, sin columnas legacy de `Booking`, sin `_ServiceToStaff`, sin triggers de sincronía legacy. Conserva GiST/CHECK/índices parciales/triggers de auditoría y semillas `Role`+`RolePermission` (4 roles, 103 permisos). No hay upgrade desde `v0.1.0`.
- **Estados canónicos:** `Booking.commercialStatus` (`pending|confirmed|cancelled|expired`) y `fulfillmentStatus` (`scheduled|in_progress|completed|no_show|interrupted|cancelled`) son la única representación en base; el agregado/transición se proyecta con `src/domain/booking-status-view.ts`. No existe `Booking.status` ni `Booking.snapshotStatus`.
- **`Booking` como contrato comercial:** sin `staffId`, `serviceId`, `startsAt`, `endsAt`, `occupiedUntil`, `durationMinutes`, `bufferMinutes`, `status`, `snapshotStatus`, `occupancyExempt`, `actual*` ni `interrupted*`. `Booking.priceCents` es el total = suma de items no cancelados (0 si toda la reserva quedó cancelada/expulsada).
- **`BookingItem`:** concentra snapshots completos (servicio, nombres, precio, duración, márgenes, `currency`, `serviceNameSnapshot`, `policySnapshot`), fulfillment, marcas `interrupted*` y vínculo a allocations. La ejecución y la interrupción pertenecen al item.
- **Envelope/gap:** `BookingEnvelope` y `BookingGap` llevan `staffId`. La envolvente **no bloquea** por sí misma; la ocupación se calcula con `StaffAllocation` activas más `BookingGap` no liberados. La liberación de un hueco interno solo ocurre mediante la operación de dominio que valida compatibilidad con todas las ocupaciones/márgenes/reglas.
- **Márgenes y catálogo:** `Service.bufferAfterMinutes` es el margen posterior canónico. `StaffService` es la única autoridad de la relación profesional-servicio (sin `Staff.services` ni `Service.staff`).
- **Clientes/contactos:** `CustomerContact` es la única autoridad de contacto; `Customer` no almacena `phone`/`email`; el teléfono primario se resuelve entre contactos activos. Enums de identidad incluyen `unverified` y `migration`.
- **Seeds y portabilidad:** seeds Norte/Centro canónicos sobre el modelo único (reservas con `BookingItem`/`BookingEnvelope`/`StaffAllocation`/gaps/snapshots/pareja, helper histórico de seed documentado, `StaffService` explícito, contactos primarios, resource-only/multi-item/pack/series/sesiones/waitlist/recursos, cleanup/reset con advisory lock y guardas de modelo único). `business-export` v2 rechaza v1 y `StaffServiceLegacyLink`/`_ServiceToStaff` y valida invariantes semánticas; `privacy-export` v2; `Hold` excluido del paquete de negocio con documentación. `privacy-restore` y restore adaptados (fail-closed/alineación de versión PG).
- **Sin triggers de negocio:** las transiciones y validaciones viven en el dominio; la base solo conserva constraints, exclusiones, checks, índices y triggers de auditoría/redacción. `db:verify` reescrito comprueba guardas antilegacy, estructura y semillas e invariantes por modalidad; ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`.
- **Evidencia del bloque A:** `pnpm typecheck` OK; `pnpm lint` 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`); `pnpm test:integration` **143/143** con PG16 alineado en una pasada; `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm release:verify` OK; `pnpm db:verify` ok; revisión final independiente de Sergio **apto sin bloqueantes P0 ni regresiones** (P1-1 y P2-1…P2-4 corregidos con pruebas de regresión). `pnpm test:unit` **256/256** y builds Norte/Centro **exit 0**. Pendientes explícitos: E2E real (specs actualizados al modelo único, no ejecutados por falta de credenciales `E2E_OWNER_*`/servidor), y staging/legal/licencias/Dashild `0.1.0` estable como externos.

> Las secciones siguientes conservan el diseño y las decisiones históricas (incluidas referencias a `expand/backfill/contract`, compatibilidad legacy y `Booking.status`/`occupancyExempt`). En caso de conflicto con este addendum de ejecución, prevalece el addendum.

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

## Decisiones técnicas cerradas para el esquema base (2026-12-25)

- **Estado separado en `Booking`:** `commercialStatus` (`pending|confirmed|cancelled|expired`) y `fulfillmentStatus` (`scheduled|in_progress|completed|no_show|interrupted|cancelled`) conviven con el `status` legacy durante la fase expand. Un trigger sincroniza los estados nuevos desde `status` mientras dure la compatibilidad; `Booking.status` se mantiene durante la fase expand (BC-FND-03 sigue leyendo `Booking` junto a allocations/envelopes para equivalencia); su contract queda en una migración dedicada posterior a BC-FND-04. `BookingItem.fulfillment` replica el fulfillment del item.
- **Snapshots:** `Booking.snapshotStatus` y `BookingItem.snapshotStatus` (`complete|legacy_incomplete`), `version`, `currency` nullable, snapshots por item (`serviceNameSnapshot`, `staffNameSnapshot`, `priceCents`, `durationMinutes`, `bufferBeforeMinutes`, `bufferAfterMinutes`, `gapMinutes`, `policySnapshot`); `Booking.version` se incrementa en reprogramaciones.
- **Ocupación:** `StaffAllocation` es tabla separada con FK reales a `Booking`, `BookingItem` y `Staff`, rango `[occupiedFrom, occupiedUntil)`, `releasedAt`/`releaseReason` y exclusión GiST parcial `StaffAllocation_staff_no_overlap` para allocation activa (`releasedAt IS NULL`). `ResourceExclusiveAllocation`, `ResourceSharedUsage`, `SessionAllocation` serán tablas separadas equivalentes cuando se creen `Resource`/`GroupSession` en sus tareas; nunca una tabla polimórfica. `Hold` es tabla propia (`kind`, `startsAt`, `endsAt`, `expiresAt`, `status`, `releasedAt`, `convertedAt`) con FK a booking/customer/staff y CHECK de rango.
- **Envelope/gaps:** `BookingEnvelope` 1:1 con booking (`envelopeFrom`, `envelopeUntil`, `gapMinutes`, `snapshotStatus`); `BookingGap` con FK a booking y rango `[startsAt, endsAt)` para huecos internos gestionados explícitamente. La fórmula de liberación de huecos y el intercalado de reservas independientes se resolverán en `BC-PARTIAL-01` respetando que solo se libera un hueco compatible con todas las ocupaciones/reglas y sin gap suelto indefinido.
- **Idempotencia y auditoría base:** `IdempotencyRecord` (`scope`, `key` único, `actorKey`, `requestHash`, `resultJson`, `expiresAt`) y `AuditEvent` (`eventType`, `entityType`, `entityId`, `bookingId`, actor/tipo/IDs, `requestId`, `reason`, `oldValues/newValues`, `createdAt`). La inmutabilidad append-only, redacción y vistas completas se implementan en `BC-AUD-01`; `AuditEvent` es la base sin cascadas destructivas (`bookingId` SET NULL).
- **Migración legacy honesta:** reservas existentes → `BookingItem` con `snapshotStatus=legacy_incomplete`, `priceCents`/`durationMinutes`/`bufferBefore=0`/`bufferAfter=bufferMinutes`/`gapMinutes=0` de hechos existentes, `currency`/`serviceNameSnapshot`/`staffNameSnapshot`/`policySnapshot`/instantes reales `null`; `BookingEnvelope` con el rango `startsAt..occupiedUntil` y `gapMinutes=0`; `StaffAllocation` con `occupiedFrom=startsAt`, `occupiedUntil=occupiedUntil` y `releasedAt` para canceladas. No se copian nombres actuales como históricos. La fase contract eliminará columnas legacy cuando el motor use items/allocations.
- **Límites iniciales acordados:** 20 items/reserva, 5 requisitos/item (10 totales), 10 recursos/reserva, 50 recursos/grupo, ~1.000 combinaciones; recurrencia 60 ocurrencias/1 año; `GroupSession` capacityMax 1–500, plazas ≤ capacityMax, máx. plazas/cliente configurable 10 (tope 50), waitlist 10 activas/cliente/servicio; `slotMinutes` 5/10/15/30. Se validan en servidor en las tareas que los consumen.
- **Schedules** seguirán tablas separadas (`ScheduleRule`, `ScheduleSeason`, `ScheduleException`, `Block`, `StaffAbsence`) con ámbito y precedencia; `StaffAbsence` ya existe como base y se ampliará en `BC-AVL-01`.

## Decisiones técnicas pendientes de validar (no cerradas como esquema)

- Fórmula exacta de interacción `G`/envolvente al liberar hueco interno (`splitBooking`) y política de intercalado de reservas independientes (se resolverá en `BC-PARTIAL-01`: solo split explícito).
- Estructura final de segmentos/tramos de procesamiento y nombres de allocations de recursos/sesiones (se fijarán con `BC-RES-01`/`BC-GRP-01` manteniendo tablas separadas y GiST/contadores).
- Forma definitiva de auditoría append-only/redactable/hash chain/crypto-shredding (`BC-AUD-01`).
- Matriz exacta de corrección de estados finales y precios/interrumpidos sin pagos (`BC-LIFE-01`/`BC-BOOK-01`).
- Umbrales de rendimiento y ampliación de límites tras pruebas de carga.

## Consecuencias y criterios de aceptación

- Base para `BC-FND-01`…`BC-FND-04`, `BC-LIFE-01`, `BC-AVL-01`, `BC-BOOK-01`, `BC-PARTIAL-01`, `BC-RES-01`, `BC-GRP-01`, `BC-REC-01`, `BC-WL-01`, `BC-ICS-01`, `BC-CAL-01`, `BC-DASH-01`, `BC-REP-01`.
- Criterios/verificación: las pruebas de `docs/quality.md` y `TODO.md` (concurrencia, DST, capacidad shared por barrido, series atómicas, migración legacy, envelope/gaps, recursión, no doble conteo) deben pasar antes de considerar 1.0; ningún `P0` de integridad abierto.

## Riesgos

- Complejidad de multi-servicio + recursos + capacidad + recurrencia; deadlocks si no se respeta orden de locks; migración de Booking a items/alloc; ambigüedad en huecos internos; sobreingeniería de segmentos/plugins. Mitigación: ADR cerrado, hitos, límites, tests reales PostgreSQL.

## Estado de implementación

**Actualización 2026-12-28 (bloque A):** el esquema vigente es la línea base única `20261228120000_bookingcore_1_0_baseline`; las migraciones históricas citadas en los párrafos siguientes (`20261225220000_foundation_schema`, etc.) fueron eliminadas y consolidadas. Ver el addendum de ejecución al inicio para las decisiones finales y la evidencia del bloque A.

Histórico: `BC-FND-01` implementado en migración `20261225220000_foundation_schema`: `BookingItem`, `StaffAllocation` (GiST), `BookingEnvelope`, `BookingGap`, `Hold`, `IdempotencyRecord` y `AuditEvent`, campos de estado/snapshot/versión/currency en `Booking`, backfill legacy honesto y sincronización dual con `Booking.status` mediante triggers. `createBooking`, reprogramación y cancelación mantienen sincronizados item/allocation/envelope; la disponibilidad actual sigue leyendo `Booking` (equivalencia legacy) hasta `BC-FND-03`. El contract de columnas legacy queda planificado como migración dedicada posterior a BC-FND-04. Verificado en `tests/integration/foundation.integration.test.ts`. `BC-FND-02` añade el catálogo/`StaffService`/variantes/packs/recursos base y el resolver puro de valores efectivos (`src/domain/catalog.ts`) con backfill desde `_ServiceToStaff` y trigger de sincronía expand. `BC-FND-03` centraliza el motor de disponibilidad (`availability-engine.ts`), valores efectivos, política (`booking-policy.ts`), ventanas (`schedule.ts`), locks canónicos (`locks.ts`), holds perezosos (`holds.ts`), idempotencia (`idempotency.ts`), secuencia (`sequence.ts`) y barrido shared (`capacity.ts`), con detección de exclusión por SQLSTATE (`db-errors.ts`). `BC-FND-04` añade la suite de regresión de migración/restore/rollback (`tests/integration/foundation-regression.integration.test.ts`) y el verificador operativo `scripts/verify-migration.ts` (`pnpm db:verify`). `BC-LIFE-01` implementa la máquina de estados central (`src/domain/booking-lifecycle.ts`), inicio anticipado validado con ocupación/horario/bloqueos, no-show con tolerancia configurable, finalización sin liberar ocupación, liberación temprana por comando confirmado, interrupción con motivo/auditoría, caducidad perezosa de pendientes, corrección de estados finales con `booking.correct_status`/revalidación GiST y snapshot de política; migraciones `20261226093000_booking_lifecycle_fields`, `20261226093100_booking_lifecycle_guards` y `20261226093200_booking_occupancy_constraint`. El contract de columnas legacy de `Booking` se pospone a `BC-BOOK-01` (antes de multi-item), con la misma estrategia expand/backfill/contract y respaldo previo.
