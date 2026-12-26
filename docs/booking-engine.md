# Motor de disponibilidad

Implementado en `src/domain/availability.ts`, `src/domain/bookings.ts` y `src/domain/customer-bookings.ts`.

1. Construir los intervalos hábiles de cada profesional intersectando sus horarios individuales con los del negocio y restando descansos, ausencias, bloqueos y cierres.
2. Evaluar los candidatos en la zona horaria IANA del negocio. Los cambios de hora requieren distinguir instantes repetidos y descartar horas inexistentes.
3. Comprobar antelación, asignación al servicio, duración y márgenes aplicados, y ausencia de ocupaciones incompatibles.
4. Recalcular dentro de la transacción que confirma o reprograma. Una restricción de exclusión GiST sobre el profesional y el rango temporal es la última barrera contra carreras; `btree_gist` está instalado por migración.

Los límites se modelarán como `[inicio, fin)`, para permitir citas consecutivas. Una reserva cancelada liberará el intervalo. Las reglas se usarán desde Dashild, la web y la cuenta sin depender de sus componentes.

## Integridad y concurrencia

La restricción propuesta usa `staffId WITH =` y `tstzrange(startsAt, occupiedUntil, '[)') WITH &&`, con el predicado `status <> 'cancelled'`. `occupiedUntil` incluirá los márgenes aplicados en el momento de reservar. Las comprobaciones de intervalo exigirán `startsAt < endsAt <= occupiedUntil`; los cambios de servicio no recalcularán reservas anteriores.

La exclusión protege contra dos reservas incompatibles aunque ambas vean el mismo slot inicialmente libre. No protege por sí sola de cambios simultáneos de horario o bloqueos: su escritura y la validación final de reservas deberán coordinarse en PostgreSQL. Las pruebas de integración comprobarán esa carrera y el caso de solicitudes concurrentes para distintos profesionales. Las pruebas unitarias cubrirán horarios partidos, ventanas de antelación y saltos de hora; la regla de solapamiento se probará en la base real.

---

## Motor avanzado objetivo BookingCore 1.0 (ADR-001)

> Esta sección resume la arquitectura aprobada; el modelo actual de un servicio/profesional sigue vigente hasta implementar H2/H3. Detalle en [ADR-001](adr/ADR-001-ocupaciones-recursos-capacidad-horarios-estados.md), [TODO.md](../TODO.md) y [scope-1.0.md](scope-1.0.md).

- **Entidades:** `Booking` + `BookingItem` (snapshots inmutables, fulfillment, orden, misma staff en 1.0 con arquitectura multi-staff) + `Allocation` (`StaffAllocation`, `ResourceExclusiveAllocation`, `ResourceSharedUsage`, `SessionAllocation`) + `Hold` expirable + `BookingEnvelope`/gap; estados comercial/fulfillment/ocupación separados.
- **Máquina de estados:** centralizada con actor/permiso/tiempo/ocupación/evento/notificación/idempotencia; `pending→confirmed/cancelled/expired`, `confirmed→in_progress/no_show/cancelled`, `in_progress→completed/interrupted`; inicio anticipado con disponibilidad efectiva; no-show con tolerancia tras inicio; liberación/finalización temprana con confirmación y margen; interrupción con motivo/auditoría (no cuenta completada); corrección de terminales con permiso/motivo/auditoría/revalidación; `completed` no libera ocupación automáticamente.
- **Márgenes:** `Bpre`, `D`, `Bpost`, `G`; `O_i=[S_i-Bpre_i,E_i+Bpost_i)`; `S_{i+1}=E_i+Bpost_i+Bpre_{i+1}`; permanencia cliente `[S_1,E_N)`; `G` una vez al final de reserva independiente; margen fuera de horario estricto por defecto configurable antes/después; ningún margen se recorta silenciosamente; envelope bloquea huecos internos por defecto y solo se liberan si es compatible con todas las reglas/ocupaciones/márgenes.
- **Concurrencia:** locks ordenados (ámbitos staff/resource/group/session ordenados → bookings/items/enrollments/holds/allocations ordenados); versión optimista/idempotencia; transacciones cortas; GiST por staff/recurso exclusivo; **capacidad shared por máximo de ocupación simultánea con barrido de eventos bajo lock de recurso** (no suma de intersecciones); sesiones por lock/contador atómico; expiración perezosa de holds + scheduler auxiliar.
- **Catálogo:** `StaffService`/`StaffServiceVariant` con herencia null/0 y precedencia `StaffServiceVariant > StaffService > ServiceVariant > Service`; variantes excluyentes; packs sum/fixed prorrateo; categorías; `Service` activo/archivado/bookableOnline; policies combinadas intersección más exigente (pack solo endurece); snapshots por item y legacy honesto.
- **Horarios/recursos/grupos/recurrencia:** reglas semanales/temporadas/excepciones/festivos/bloqueos con precedencia determinista y DST; recursos exclusivos/shared/grupos/requisitos/resource-only; `GroupSession`/Enrollment/Seat capacidad max/min (mínimo solo aviso)/plazas/precios/asistencia; `Series` diaria/semanal/quincenal/mensual límites 60/1 año/ocurrencias idempotentes; waitlist FIFO sin autoasignación; ICS solo descarga en 1.0.
- **Migración:** expand/backfill/contract desde el modelo actual sin inventar names/políticas/instantes reales; pruebas de equivalencia y rollback.

Estado actual: los controles básicos existentes (disponibilidad semanal, GiST staff, lock staff, snapshot simple) están verificados en `docs/quality.md`; las ampliaciones están pendientes según `TODO.md`.


## Motor unificado BC-FND-03 (2026-12-25)

- `src/domain/availability-engine.ts` es la única entrada de cálculo de disponibilidad (web pública, panel, creación y reprogramación): resuelve `StaffService`/`StaffServiceVariant` (`effective-service.ts` + `catalog.ts`), ventanas negocio/profesional (`schedule.ts`), allocations/envelopes/holds activos no vencidos, ausencias/bloqueos/cierres y aplica márgenes `Bpre`/`Bpost`/`G` estrictos sin recorte.
- `booking-policy.ts` resuelve la política efectiva por intersección más exigente (negocio + overrides de servicio/StaffService); `locks.ts` fija el orden canónico de ámbitos (Staff/Resource/ResourceGroup/GroupSession → Booking/Item/Hold/Allocation); `holds.ts` expira holds vencidos de forma perezosa en transacción; `idempotency.ts` implementa creación idempotente con `IdempotencyRecord` y hash SHA-256 de payload canónico; `sequence.ts` encadena items multiservicio con `Bpre`/`Bpost`/`G`; `capacity.ts` calcula máximo simultáneo shared por barrido (no suma de intersecciones); `db-errors.ts` detecta exclusión PostgreSQL por SQLSTATE 23P01.
- Implementada la máquina de estados central (`src/domain/booking-lifecycle.ts`): confirmar, iniciar anticipado con disponibilidad efectiva, completar sin liberar, no-show con tolerancia, interrumpir, liberar temprano confirmado, caducar pendientes y corregir estados finales con motivo/permiso/auditoría/revalidación; UI de acciones en el panel y tests unit/integración/E2E.
- Aún pendiente: contract final de columnas legacy de `Booking` (migración dedicada en BC-BOOK-01 antes de multi-item) y la integración completa de recursos/sesiones (sus tablas de allocations y flujos se implementan en BC-RES-01/BC-GRP-01).
