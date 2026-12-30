# PostgreSQL

> **Actualización 2026-12-28 (ejecución del bloque A / modelo único, rama `feature/block-a-model-unique`):** la base deja de ser un esquema `expand/backfill/contract` con compatibilidad legacy y pasa a una **línea base única limpia**. Se conserva el tag histórico `v0.1.0` intacto, pero **no se exige ni se documenta upgrade/migración desde `v0.1.0`**; la reinstalación limpia está autorizada. Estado del bloque A: implementación verificada en integración (integración **143/143** en una pasada con PG16 alineado, `db:verify` ok, `release:verify` OK, typecheck/lint y `dashild doctor` verdes), revisada por Sergio (**apto sin bloqueantes P0 ni regresiones**; P1-1 y P2-1…P2-4 corregidos con pruebas de regresión); unit **256/256** y builds Norte/Centro **exit 0**; pendientes: E2E real no ejecutado y validación en staging. No se declara release 1.0 ni tag. Ver [TODO.md](../TODO.md) (`BC-CIERRE-A`) y [ADR-001](adr/ADR-001-ocupaciones-recursos-capacidad-horarios-estados.md).

Una sola fuente de verdad: `prisma/schema.prisma` y `prisma/migrations/`. La línea base `prisma/migrations/20261228120000_bookingcore_1_0_baseline` consolidó las 28 migraciones históricas; existen migraciones posteriores. Antes de desplegar, consulta las migraciones de la revisión elegida en `prisma/migrations/` y comprueba cuáles están aplicadas en el entorno de destino.

## Línea base y modelo definitivo

La línea base crea el esquema completo de BookingCore 1.0, incluidas cuentas/sesiones de Better Auth, catálogo, recursos, horarios, reservas, sesiones, series, lista de espera, clientes/contactos, privacidad/auditoría, notificaciones/outbox, RBAC y configuración. También siembra `Role` y `RolePermission` (4 roles integrados, 103 permisos). No existen ya en el esquema:

- enums legacy `BookingStatus` ni `SnapshotCompleteness`;
- columnas legacy de `Booking` (`staffId`, `serviceId`, `startsAt`, `endsAt`, `occupiedUntil`, `durationMinutes`, `bufferMinutes`, `status`, `snapshotStatus`, `occupancyExempt`, `actual*`, `interrupted*`);
- la tabla puente `_ServiceToStaff` (sustituida por `StaffService` como única autoridad; sin `Staff.services` ni `Service.staff`);
- triggers de sincronía legacy entre columnas duplicadas.

El modelo definitivo queda así:

- **`Booking`:** contrato comercial (cliente, `commercialStatus`+`fulfillmentStatus`, totales/moneda, versión, idempotencia, notas, auditoría/outbox). Los estados se derivan/proyectan con el dominio `src/domain/booking-status-view.ts`. `Booking.priceCents` es el total = suma de `BookingItem` no cancelados (0 si toda la reserva quedó cancelada/expulsada).
- **`BookingItem`:** línea de servicio/pack/recurso/sesión con snapshots completos (servicio, precio, duración, márgenes, `currency`, `serviceNameSnapshot`, `policySnapshot`, `interrupted*`, fulfillment, variante, orden). La ejecución e interrupción viven en el item, no en `Booking`.
- **`BookingEnvelope` / `BookingGap`:** ambos con `staffId`. La envolvente **no bloquea** ocupación; la ocupación efectiva se calcula por `StaffAllocation` activas más huecos internos (`BookingGap`) no liberados. Un hueco liberado deja de bloquear solo cuando la operación de dominio lo valida.
- **Catálogo:** `Service.bufferAfterMinutes` es el margen posterior canónico; `StaffService` es la única autoridad de la relación profesional-servicio.
- **Clientes/contactos:** `CustomerContact` es la única autoridad de teléfono/email; `Customer` no guarda `phone`/`email`. El teléfono primario se toma entre contactos activos; los enums de identidad incluyen `unverified` y `migration`.

## Constraints, índices, triggers y semillas legítimos

La línea base conserva únicamente las garantías estructurales del modelo definitivo:

- GiST/Exclusion para profesional (`StaffAllocation`) y recurso exclusivo, con rangos semiabiertos;
- `CHECK` de rangos, importes, duraciones, capacidades y estados válidos;
- índices parciales y únicos de integridad (ocupación activa, claves de idempotencia, ocurrencias, etc.);
- triggers de auditoría append-only y de redacción controlada;
- semillas `Role`+`RolePermission` (4 roles, 103 permisos);
- `btree_gist` requerido por las exclusiones.

No hay triggers de sincronía legacy ni columnas espejo que mantener. Las operaciones críticas siguen siendo transaccionales y pasan por casos de uso del dominio con locks ordenados e idempotencia.

## `pnpm db:verify`

`scripts/verify-migration.ts` (`pnpm db:verify`, también en CI) fue reescrito para el modelo único. Comprueba:

- **guardas antilegacy:** ausencia de enums/columnas/tablas/triggers históricos (`BookingStatus`, `SnapshotCompleteness`, columnas legacy de `Booking`, `_ServiceToStaff`, triggers de sincronía);
- **estructura:** constraints, índices, triggers de auditoría y semillas `Role`/`RolePermission`;
- **invariantes por modalidad:** coherencia `Booking`↔`BookingItem`↔`BookingEnvelope`↔`StaffAllocation`↔`BookingGap`, snapshots completos, totales (`priceCents` = suma de items no cancelados), contactos primarios y relaciones `StaffService`, entre otras;
- **sin PII en la salida.**

Evidencia ejecutada en esta rama: `pnpm db:verify` sobre `booking_core_testing` con la línea base aplicada devuelve `ok: true`, `issues: []`, `warnings: []`.

## Base nueva y operación local

En local, `lerd db:create booking_core --service postgres` crea `booking_core` y `booking_core_testing` en el servicio existente. Comprueba el puerto publicado desde el host (`podman port lerd-postgres` si el contenedor usa este nombre); credenciales y puerto pueden variar. **No uses `prisma db push`**: aplica la línea base con `pnpm db:deploy` (`prisma migrate deploy`) o `pnpm ops:bootstrap`. Después crea el propietario (`pnpm owner:create`) si corresponde y ejecuta `pnpm db:verify`.

Una instalación nueva (o la sustitución de la demo histórica) parte de una base vacía y aplica la línea base y las migraciones posteriores de la revisión a desplegar. No se ejecuta backfill, contract ni migración de datos desde `v0.1.0`; la reinstalación limpia está autorizada. Antes de cualquier cambio en una instancia con datos reales, registra una copia verificada (`pg_dump`/PITR o rama Neon) y conserva el control de acceso y la retención también para exportaciones con datos personales.

En producción, usa una URL directa para migrar y la URL pooled de Neon para ejecución, con TLS. Reserva una rama de pruebas para validar migraciones, autenticación e integridad antes de aplicarlas a producción.

## Verificación, backup y rollback

- Registra una línea base con `pg_dump`/PITR antes de aplicar migraciones y ejecuta `pnpm db:verify` después (también corre en CI tras `prisma migrate deploy`).
- El rollback operativo se apoya en la copia previa verificada o PITR y en desplegar la versión anterior de la aplicación; no se usa `db push`. El restore operativo (`ops:restore`) es fail-closed, exige alinear la versión mayor cliente/servidor PostgreSQL y falla cerrado si la versión no se puede verificar; la validación de restore/rollback sobre la nueva línea base queda pendiente de ejecución real en staging.
- Las copias locales de Lerd y las copias de producción (Neon/`pg_dump`) siguen siendo la referencia de recuperación; los runbooks están en [operations.md](operations.md), [operations-privacy-restore.md](operations-privacy-restore.md) y [ops-cli.md](ops-cli.md).

## BookingCore 1.0 — Integridad, persistencia y privacidad

- **Motor:** PostgreSQL 16+ con `btree_gist`; FKs reales; checks de rangos/fechas/precios/capacidades; estados comercial/fulfillment separados de la ocupación; `BookingItem`/`StaffAllocation`/`BookingEnvelope`/`BookingGap`/`Hold`; horarios/recursos/sesiones/series; auditoría append-only/redactable; outbox/notificaciones; idempotencia/versionado.
- **Concurrencia:** GiST para profesional y recurso exclusivo; recurso compartido y cupo de sesión **no** usan GiST binario: lock de recurso/sesión + máximo simultáneo por barrido / contador atómico con `CHECK`; tablas de allocations separadas con FKs reales; eventos/notificaciones sin cascada destructiva; `expiresAt` no dependiente de `now()` en constraints.
- **Privacidad en backups:** backups cifrados/offsite, retención documentada y restore drill; reaplicar redacciones/anonimizaciones/`PrivacyRequest` tras restaurar copias anteriores; ledger/tombstones sin PII; auditoría/eventos append-only redactables; exportación de negocio (`business-export` v2) y `privacy-export` v2 sin bloqueo por licencia. `Hold` queda excluido del paquete de negocio por diseño, documentado en [upgrade.md](upgrade.md).
- **Almacenamiento:** `MediaAsset` en PostgreSQL (portable serverless); sin filesystem persistente local; exportaciones/outbox temporales con TTL; rate limit compartido en PostgreSQL.
- **Pruebas:** integración PostgreSQL real (no mocks de constraints), concurrencia/locks, capacidad shared/sesiones, auditoría/redacción, portabilidad v2, `db:verify` e invariantes por modalidad. La suite E2E fue actualizada al modelo único pero no se ha ejecutado en esta pasada (faltan credenciales `E2E_OWNER_*`, servidor y base disponibles).
