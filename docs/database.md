# PostgreSQL

Una sola fuente de verdad: `prisma/schema.prisma` y `prisma/migrations/`. La primera migración crea las cuentas, sesiones y verificaciones de Better Auth, el enum de roles y `Service`. `Service.priceCents` es un entero; PostgreSQL comprueba los rangos de precio, duración, margen y orden. El slug tiene un índice único.

En local, `lerd db:create booking_core --service postgres` crea `booking_core` y `booking_core_testing` en el servicio existente. Comprueba el puerto publicado desde el host (`podman port lerd-postgres`, si el contenedor usa este nombre). Las credenciales y el puerto pueden variar entre instalaciones. No uses `prisma db push` en una instancia existente.

En producción, usa una URL directa para migrar y la URL pooled de Neon para ejecución, con TLS. Reserva una rama de pruebas para validar migraciones, autenticación e integridad antes de aplicarlas a producción.

Migraciones de H1: `20261225120000_guest_access_security` (tokens de acceso y verificación de invitado), `20261225130000_customer_contacts_online_block` (contactos normalizados sin unicidad global, bloqueo online auditado), `20261225190000_customer_identity_claim_merge` (`Customer.identityStatus`, `mergedIntoId`, `CustomerAccountLink`, `CustomerIdentityVerification` y `CustomerMerge`, con backfill de vínculos existentes y estado verificado solo para cuentas con correo verificado) y `20261225200000_notification_outbox` (`NotificationMessage` con versión, lease, backoff, DLQ y estados `superseded`/`dead_letter`; renombra la antigua `BookingNotification` conservando sus filas). Las fichas legacy quedan `legacy_unverified` y no se vinculan automáticamente por correo.

**Copias:** en local usa los snapshots de Lerd para la base del proyecto; en producción configura la ventana de restauración apropiada de Neon y verifica periódicamente una restauración en una rama aislada. Conserva control de acceso y una política de retención también para exportaciones que contengan información personal.

---

## BookingCore 1.0 — Integridad, migraciones y persistencia objetivo

> Requisitos aprobados en [ADR-001](adr/ADR-001-ocupaciones-recursos-capacidad-horarios-estados.md), [ADR-002](adr/ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md), [ADR-004](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md). La base actual se mantiene hasta migraciones de H2.

- **Motor:** PostgreSQL 16+ local/gestionado con `btree_gist`; FKs reales; checks de rangos/fechas/precios/capacidades; estados/ocupaciones separados; `BookingItem`/`Allocation`/`Hold`/envelope/gaps; schedules/recursos/sesiones/series; auditoría append-only; outbox/notificaciones; idempotencia/versionado.
- **Constraints:** GiST/Exclusion por `staffId` y `resourceId` exclusivo con rangos `[startsAt, endsAt)`/`occupiedFrom-occupiedUntil`; **recurso compartido y cupo de sesión NO usan GiST binario**: lock de recurso/sesión + cálculo de máximo simultáneo por barrido / contador atómico con `CHECK`; tablas de allocations separadas con FKs reales; evitar polimórficos sin FK (columnas nullable + `CHECK` exactamente un propietario o tablas separadas); eventos/notificaciones sin cascada destructiva; `expiresAt` no dependiente de `now()` en constraints.
- **Migraciones:** Prisma Migrate `expand → backfill → contract` en una fase diseñada conjuntamente; nunca `db push` en instalaciones existentes; backup/PITR/copia lógica previa; scripts de verificación de conteos/importes/constraints; rollback por versión anterior + restore o migración compensatoria; pruebas en staging/canary y **Netlify y Docker/VPS**.
- **Legacy honesto:** backfill de `Booking` a `BookingItem`/allocations solo con hechos existentes (`priceCents`, `durationMinutes`, `bufferMinutes` legado, `startsAt/endsAt/occupiedUntil`, estado); `bufferBefore=0` justificado; nombres históricos/política/instantes reales desconocidos = `null`/`legacy_incomplete`, nunca copiar nombres actuales como históricos ni inventar transiciones; `Customer.phone` → `CustomerContact` sin unicidad global; `_ServiceToStaff` → `StaffService`; `BusinessHour/StaffHour` → horarios/reglas; `BookingEvent` backfill existente preservado.
- **Privacidad en backups:** backups cifrados/offsite, retención documentada, restore drill; reaplicar redacciones/anonimizaciones/PrivacyRequests tras restaurar copias anteriores; ledger/tombstones conservados sin PII; auditoría/eventos append-only redactables; datos de negocio exportables sin bloqueo por licencia.
- **Almacenamiento:** `MediaAsset` en PostgreSQL (portable serverless) o interfaz `ObjectStorage` futura; sin filesystem persistente local; exportaciones/outbox temporales con TTL; almacén compartido de rate limit (PostgreSQL/Redis) a validar.
- **Pruebas:** integración PostgreSQL real (no mocks de constraints), migración/backfill/restore/rollback, concurrencia/locks, capacidad shared/sesiones, auditoría/redacción, pruebas de equivalencia legacy y CI.
