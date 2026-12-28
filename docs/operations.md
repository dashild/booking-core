# Operaciones: backups, restauración y monitorización

> **Actualización 2026-12-28 (auditoría 1.1, bloque A y estado vigente):** la documentación operativa de abajo es la base existente; la evidencia 2026-12-27 con Dashild `0.1.0-alpha.28` se conserva como registro histórico. **H1–H6 no se declaran cerrados**; bloque `BC-CIERRE-A` implementado, verificado en integración y revisado por Sergio (apto sin bloqueantes P0 ni regresiones; P1-1 y P2-1…P2-4 corregidos con pruebas de regresión), con E2E real como pendientes; bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente. Versión en desarrollo `1.0.0-dev.1`; Dashild `0.1.0-alpha.29` integrado. **Estado bloque A (rama `feature/block-a-model-unique`, 2026-12-28, integrada en `develop`):** línea base única limpia `20261228120000_bookingcore_1_0_baseline` (28 migraciones históricas eliminadas; reinstalación limpia autorizada, sin upgrade desde `v0.1.0`) y modelo único; `business-export`/`privacy-export` v2 (rechazan v1 y `StaffServiceLegacyLink`/`_ServiceToStaff`); `privacy-restore` y `ops:restore` adaptados fail-closed con alineación de versión PG; `db:verify` reescrito ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; seeds Norte/Centro canónicos con cleanup/reset bajo advisory lock y guardas de modelo único. Evidencia ejecutada: typecheck OK, lint 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`), integración **142/142** en una pasada con PG16 alineado, `release:verify` OK, `dashild doctor` 0/0 en 6 recursos. unit **256/256** y builds Norte/Centro **exit 0**. **Pendientes del bloque A:** E2E real (specs actualizados al modelo único, no ejecutados por falta de credenciales `E2E_OWNER_*`/servidor) y validación real de instalación limpia/restore/rollback en staging; staging/legal/licencias/Dashild estable siguen externos. Ver [TODO.md](../TODO.md) y [roadmap.md](roadmap.md).

## Backups

### Neon

Neon conserva historial de cambios en la rama de producción según el plan contratado (point-in-time recovery y branches). Antes de una migración o cambio arriesgado:

1. Crea una rama de respaldo desde la rama `production` en el panel de Neon o con `neonctl branches create`.
2. Anota su identificador y fecha; una rama de respaldo es una copia restaurable al instante mientras Neon mantenga la retención.
3. No elimines la rama de respaldo hasta haber validado la migración en producción.

Consulta la retención disponible en **Project → Settings → Storage / Branches** de tu proyecto Neon.

### Copia lógica portable

Además del historial de Neon, programa o ejecuta copias lógicas con `pg_dump`:

```sh
# Usa la URL DIRECTA (sin pooler) para una copia consistente.
pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges \
  --file="backup-booking-$(date +%Y%m%d-%H%M).dump"

# Lista el contenido del archivo antes de guardarlo fuera del servidor.
pg_restore --list backup-booking-YYYYMMDD-HHMM.dump | head
```

Guarda los archivos fuera de la máquina de despliegue y con cifrado en reposo. No incluyas el archivo en Git. Si el cliente `pg_dump`/`pg_restore` es más nuevo que el servidor PostgreSQL puede emitir `SET transaction_timeout`; con `pg_restore --single-transaction` ese error revierte toda la restauración, por lo que `ops:restore` exige la misma versión mayor que el servidor y falla cerrado (`pg_client_server_mismatch`); si la versión de la herramienta o del servidor no se puede parsear, también falla cerrado (`pg_version_check_failed`). Usa siempre `pg_dump`/`pg_restore` alineados con el servidor (p. ej. `postgresql-client-16` para PostgreSQL 16).

### Restauración

Para una restauración de comprobación o de emergencia:

```sh
# 1. Crea una base vacía de destino (nunca restaures encima de producción sin ventana de mantenimiento).
createdb "$SCRATCH_DATABASE_URL"

# 2. Restaura la copia.
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$SCRATCH_DATABASE_URL" backup-booking-YYYYMMDD-HHMM.dump

# 3. Aplica migraciones pendientes si la copia es anterior al código desplegado.
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" pnpm prisma migrate deploy

# 4. Verifica datos y que la aplicación arranca contra esa base antes de apuntar producción.
# 4b. Ejecuta la verificación del modelo único (guardas antilegacy, constraints/índices/triggers/semillas e invariantes por modalidad).
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" pnpm db:verify
```

Para Neon, si la restauración es puntual, crea una rama desde el punto PITR deseado, valida y cambia `DATABASE_URL`/`DIRECT_URL` a esa rama o restaura desde un backup lógico en una rama nueva.

**Restore operativo (`ops:restore`, detalle en [ops-cli.md](ops-cli.md)):** usa `--dry-run` para validar archivo, checksum, URL/destino, herramientas y cabecera/GCM de cifrado **sin crear la base destino, sin conectar a PostgreSQL y sin escribir texto plano en disco**; solo en ejecución real se ejecuta `ensureTargetDatabase`/`CREATE DATABASE` y el descifrado a un temporal. Ejecuta `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` (B3 resuelto): antes de crear la base destino y de restaurar exige la misma versión mayor de `pg_restore` y servidor (si no, `pg_client_server_mismatch`; si alguna versión no es parseable, `pg_version_check_failed`; en ambos casos sin crear la base destino, migrar ni verificar) y con `--single-transaction` cualquier `status != 0` de `pg_restore` falla (`restore_failed`/`pg_client_server_mismatch`), aunque stderr solo contenga `transaction_timeout`; nunca continúa migrando sobre una base vacía. **Bloque A (2026-12-28):** restore adaptado al modelo único y alineación de versión PG fail-closed; `privacy-restore` adaptado a `privacy-export` v2; la verificación posterior usa el `db:verify` reescrito. Si existe `<backup>.sha256` se verifica antes de descifrar/restaurar (hash incorrecto o archivo malformado abortan; si falta se avisa `backup_checksum_missing`); en backups cifrados el checksum se calcula sobre el archivo cifrado. El guard de base activa compara el destino con `DATABASE_URL` **y** `DIRECT_URL` (si coincide con cualquiera exige `--replace-active` en ventana autorizada). La evaluación de stderr es estricta: solo patrones exactos de `transaction_timeout` y `does not exist, skipping`; cualquier otro error aborta (la tolerancia del caso benigno solo aplica sin `--single-transaction`). Timeouts de herramientas: probe `pg_dump`/`pg_restore` 5 s, `pg_dump` 30 min (`PG_DUMP_TIMEOUT_MS`), `pg_restore --list` 60 s (la ejecución real de `pg_restore` en restore usa 30 min internos). Placeholders conocidos en secretos (`cambia_*`, `REPLACE_ME`, `changeme`) se rechazan/avisan en bootstrap/doctor/validadores. **Referencia local (no staging/RPO-RTO definitivo):** restore drill local medido con backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms y bases temporales eliminadas.

El procedimiento `pg_dump`/`pg_restore` se probó con la base de pruebas local: copia completa, restauración en una base temporal y comprobación de tablas y migraciones. La línea base única del bloque A (2026-12-28) sustituye la migración legacy; `pnpm db:verify` reescrito verificó `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`, pero la validación de restore/rollback sobre la nueva línea base queda pendiente de ejecución real en staging (sin `expand/backfill/contract` ni fixture legacy de `v0.1.0`). Repite el simulacro mensualmente o antes de cada release.

**Restore con privacidad:** si la copia es anterior a anonimizaciones, redacciones de auditoría o revocaciones de tokens, sigue el runbook [Restore con privacidad](operations-privacy-restore.md): conserva/restaura el ledger fuera del backup, ejecuta el dry-run `pnpm exec tsx scripts/privacy-restore.ts --dry-run`, reaplica con `--apply` y no abras tráfico hasta verificar que no quedan PII residuales.

## Monitorización y alertas

- **Errores de servidor**: `src/instrumentation.ts` exporta `onRequestError` y escribe una línea JSON en los logs de la función de Netlify con mensaje, digest, método, ruta sin query y contexto de la ruta. `message`, `digest` y `path` se redactan con `src/lib/log-redaction.ts` (URLs con credenciales, cabeceras/cookies, tokens/secretos, Bearer/Basic, JWT, tokens largos, emails/teléfonos; B9 resuelto). No instala un proveedor externo; si el negocio usa Sentry, Datadog o similar, conecta ahí el manejador y revisa igualmente acceso/retención de logs (ver [security.md](security.md)).
- **Notificaciones de reservas (outbox transaccional):** cada correo se guarda en `NotificationMessage` dentro de la misma transacción que la reserva/cambio/evento (o revierte todo). Estados: `pending`, `sent`, `failed`, `superseded` y `dead_letter`. El worker reclama con `SKIP LOCKED` + lease de 60 s, reintenta con backoff exponencial (1, 2, 4, 8… hasta 1 h) y pasa a DLQ tras 5 intentos enviando un aviso al email del negocio. Un mensaje obsoleto (p. ej. `booking_created` al confirmar/cancelar, o un recordatorio tras reprogramar) queda `superseded` y no se entrega; los tokens de invitado nunca se guardan en el outbox. La entrega es **at-least-once** (un crash entre el envío al proveedor y el `sent` puede duplicar un correo; no hay exactly-once). El panel muestra **Notificaciones** con filtros y reenvío manual seguro (reencola y hace un intento con claim/lease, rechazando obsoletos o mensajes en vuelo).
- **Scheduler único:** `SCHEDULER_MODE=netlify|external|none`. Con `netlify`, solo la Scheduled Function `booking-notifications` (cada 5 min) encola recordatorios y procesa el outbox. Con `external`, el cron/worker externo debe llamar a `POST /api/scheduler/notifications` con `SCHEDULER_SECRET` en `Authorization: Bearer …` o `X-Scheduler-Secret` (401 si no coincide, 404 en otros modos). La ejecución es idempotente y concurrente gracias al claim del outbox y a las claves de deduplicación de recordatorios. Tras cada respuesta de una acción que cambia reservas se hace un intento oportunista de entrega (`after()`, best-effort); el outbox y el scheduler son la garantía durable.
- **Retención programada segura:** cada tick del scheduler ejecuta `runScheduledRetention` para políticas `enabled=true` con `RETENTION_SCHEDULER_MODE=dry_run|execute|off` (`dry_run` por defecto; `execute` solo si la variable es exactamente `execute`; `off` desactiva; cualquier otro valor falla cerrado a `dry_run`). En `dry_run` solo cuenta y registra `RetentionRun`/`privacy.retention_run` sin borrar. Dedupe por `policyId`+`mode` con ventana deslizante de 24 h UTC para no repetir cada 5 min (`skippedReason: already_ran`). Los errores de retención no bloquean recordatorios/outbox y se reportan en `SchedulerResult.retentionError` sanitizados sin PII.
- **Logs de funciones**: en Netlify → Functions → `booking-core-dashild` / `booking-notifications`; revisa despliegues y errores 5xx.
- **Neon**: revisa uso de almacenamiento, conexiones y métricas de la rama de producción. Configura alertas de consumo si el plan lo permite.
- **Resend**: revisa la entrega, rebotes y que el dominio siga verificado. Mantén SPF, DKIM y DMARC (`v=DMARC1; p=none; rua=mailto:admin@tudominio`) en DNS.
- **Disponibilidad**: un monitor externo gratuito puede comprobar `GET /` y `GET /reservar` cada 5–15 minutos. No monitorices `/dashboard` sin sesión porque redirige. La CLI (`ops:doctor`/`ops:bootstrap`/`ops:health`) valida que `OPS_HEALTH_TOKEN` tenga >= 24 caracteres (ausente o corto = aviso/`degraded`) y sin placeholders conocidos (`cambia_*`, `REPLACE_ME`, `changeme`; placeholder = error); el endpoint protegido `GET /api/health` sigue fallando cerrado con 404 sin `OPS_HEALTH_TOKEN` válido.

## Función programada y créditos de Netlify

- `netlify/functions/booking-notifications.mts` tiene `schedule: "*/5 * * * *"`. Solo se ejecuta en el deploy de producción.
- Las funciones programadas de Netlify no se exponen como endpoint HTTP público: una petición manual a `/.netlify/functions/booking-notifications` responde `403`. La comprobación en producción se hace por los logs de la función; consulta la API de Netlify o el CLI:

```sh
pnpm dlx --package=netlify-cli@27 netlify logs --source functions \
  --function booking-notifications --since 30m
```

Las líneas esperadas son `Duration: ...` y `booking-notifications { ok: true, remindersQueued: 0, claimed: 0, delivered: 0, failed: 0, deadLettered: 0 }` (los números varían si hay reservas próximas o notificaciones pendientes). El estado `schedule: "*/5 * * * *"` se puede confirmar con `GET /api/v1/sites/{site_id}/functions` de la API de Netlify.

- Netlify Free incluye 300 créditos/mes. Cada deploy de producción consume 15 créditos y las invocaciones de funciones se miden por GB-hora (10 créditos por GB-hora con 1 GB de memoria). Una función cada 5 minutos son 288 ejecuciones/día; si cada una tarda décimas de segundo el consumo mensual suele ser reducido, pero revísalo en **Billing → Usage** o en la API de Netlify si aumentan las reservas o los reintentos.
- Si el tráfico crece, reduce la frecuencia a `*/10` o `*/15` aceptando que el recordatorio llegará con menos margen, o mueve los reintentos a un worker dedicado.

## Demo y datos de prueba

- Las imágenes subidas desde el formulario de Personal/Servicios se guardan en la tabla `MediaAsset` de PostgreSQL (máximo 2 MB por archivo) y se sirven en `/media/<id>` con caché inmutable. Entran en los backups de Neon/`pg_dump`; si mueves la base, se mueven con ella.
- `demo:seed`, `demo:cleanup` y `demo:reset` son **fail-closed**: exigen `DEMO_MODE=true`, `DEMO_ALLOWED_DB_HOSTS` **y** `DEMO_ALLOWED_DB_NAMES` con coincidencia exacta de host y nombre de base dedicada (si falta o no coincide cualquiera, abortan antes de abrir transacción), además de `DEMO_SEED=true`/`DEMO_CLEANUP=true`/credenciales demo respectivamente. Con `DEMO_MODE=true` y credenciales demo ausentes/inválidas, `demoStaffChangeError` bloquea cualquier cambio de personal en el panel.
  ```sh
  DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" \
    DEMO_SEED=true DEMO_TEMPLATE_SLUG=norte-barberia pnpm demo:seed
  DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" \
    DEMO_CLEANUP=true pnpm demo:cleanup -- --template centro-estetica
  ```
- `demo:seed` carga datos ficticios de la plantilla seleccionada con `DEMO_TEMPLATE_SLUG` (**Norte Barbería** por defecto o **Centro de estética**). **Bloque A (2026-12-28):** seeds canónicos sobre el modelo único: reservas con `BookingItem`/`BookingEnvelope`/`StaffAllocation`/gaps/snapshots/pareja, helper histórico de seed documentado, `StaffService` explícito, contactos primarios, resource-only/multi-item/pack/series/sesiones/waitlist/recursos y prefijos corregidos.
- `demo:cleanup` es consciente de plantilla: elige con `--template` (prioridad), `DEMO_TEMPLATE_SLUG` o ambas si no se indica, y **solo elimina una plantilla si `BusinessSettings` acredita el slug y al menos 2 marcadores ficticios del seed**; las plantillas sin marcadores se omiten y se informan. **Bloque A:** cleanup/reset usan advisory lock y guardas de modelo único. Elimina reservas `DEMO-BK-*`, clientes `demo-customer-*`, profesionales/servicios/recursos/sesiones/series de demo que no tengan reservas reales asociadas. No borra la configuración del negocio.
- El seed actualiza `BusinessSettings`, incluido `publicRegistration: true`. Si no quieres registro abierto, desactívalo después en **Configuración → Reservas**.
- En una instalación de cliente real no ejecutes el seed de demo ni compartas credenciales de demo.
- **Modo demo público**: con `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`/`DEMO_ADMIN_PASSWORD`, `DEMO_ALLOWED_DB_HOSTS` (hosts de la rama demo) y `DEMO_ALLOWED_DB_NAMES` (nombre exacto de la base demo) definidos, `pnpm demo:reset` (y la Scheduled Function `demo-reset` cada 6 horas) revalida `DEMO_MODE=true`/aislamiento host+nombre/credenciales, vacía usuarios, reservas, medios y configuración y recarga la plantilla indicada por `DEMO_TEMPLATE_SLUG` (**Norte Barbería** por defecto o **Centro de estética**) creando la cuenta administradora compartida con ficha de personal inactiva. Suprime los correos reales, bloquea cambios de rol/correo/estado/contraseña de la cuenta demo y de creación de administradores, limita escrituras/subidas por IP, oculta la demo de buscadores y muestra aviso persistente con el próximo reinicio. Úsalo solo contra una base dedicada de demo y con backup previo; ver [deployment](deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático) e [installation](installation.md).

---

## BookingCore 1.0 — Operación, distribución y recuperación (objetivo aprobado)

> Detalle en [ADR-004](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md), [ADR-003](adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md), [scope-1.0.md](scope-1.0.md) y tareas `BC-OPS-01`, `BC-DIST-01`, `BC-LIC-01`, `BC-DOC-01`, `BC-TEST-01`, `BC-REL-01` de [TODO.md](../TODO.md). Lo anterior describe la base gestionada actual (Netlify/Neon/Resend).

### CLI operativa 1.0 (`BC-OPS-01`)

Implementada y verificada en commits `b98ba35`/`d8d7fa4` (2026-12-27), sin DRM/activación: `pnpm ops:bootstrap`, `ops:doctor`,
`ops:upgrade`, `ops:backup`, `ops:restore`, `ops:version`, `ops:health` y
`ops:inventory`, más healthcheck protegido `GET /api/health` (Bearer
`OPS_HEALTH_TOKEN`; 404 sin token), `Dockerfile`/`docker-compose.yml`,
unidades systemd y `deploy/env.production.example`. **Evidencia histórica alpha.28 (2026-12-27, no es el estado vigente):** unit 245/245, integración **134/134 en una sola pasada** (`/tmp/a28-integration.log`), E2E Norte 48/1 skipped y Centro 17/1 skipped, builds Norte/Centro exit 0, `dashild doctor` 0/0. **Estado bloque A (2026-12-28, rama `feature/block-a-model-unique`, integrada en `develop`):** modelo único y línea base limpia `20261228120000_bookingcore_1_0_baseline` (28 migraciones históricas eliminadas); portabilidad v2; `ops:restore` fail-closed/alineación PG; `db:verify` reescrito ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; evidencias ejecutadas: typecheck OK, lint 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`), integración **142/142** en una pasada con PG16 alineado, `release:verify` OK, `dashild doctor` 0/0 en 6 recursos; revisión final de Sergio **apto sin bloqueantes P0 ni regresiones** (P1-1 y P2-1…P2-4 corregidos con pruebas de regresión). unit **256/256** y builds Norte/Centro **exit 0**. **Pendientes del bloque A:** E2E real (specs actualizados al modelo único, no ejecutados) y validación real de instalación limpia/restore/rollback sobre la línea base en staging. **Reinstalación limpia autorizada; no existe upgrade desde `v0.1.0`.** Bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente. **Dashild `0.1.0-alpha.29`** integrado (`doctor` 0/0 en 6 recursos). **Docker real validado localmente con Docker+PostgreSQL 16 (no staging):** `Dockerfile` con `openssl`/`ca-certificates` para instalar `schema-engine-debian-openssl-3.0.x` (validación histórica con alpha.28); `pnpm-workspace.yaml` con alpha.28 en `minimumReleaseAgeExclude` y builds opcionales `@parcel/watcher`/`@swc/core` denegados para `pnpm install --frozen-lockfile` sin aprobación interactiva (integración vigente: alpha.29); imagen `booking-core-h5-app` + `postgres:16-bookworm@sha256:13549a9...`, `db`/`app` healthy, `ops:bootstrap` con 28 migraciones + owner, `/` 200, `/api/health` 404/200, `ops:version`/`ops:doctor` 0 errores (3 avisos esperados de entorno de prueba), backup custom 285.125 bytes + `.sha256` 0600, restore `--dry-run` y real con `--single-transaction`/migraciones/privacy-restore/verify `ok:true`/`issues:[]`, contenedores/volúmenes eliminados (`docker compose down -v`). Consulta el runbook
[CLI operativa 1.0 y runbook instalación/upgrade/rollback/restore](ops-cli.md) y
la plantilla [installations-inventory.example.json](installations-inventory.example.json).
staging Netlify/Neon/VPS productivo, RPO/RTO y restore drill completo en staging siguen **pendientes de medir** (la medición local es solo referencia).

### Plataformas y almacenamiento

- **Netlify y VPS/Docker** soportados en 1.0; Node 22/pnpm 12; PostgreSQL 16+ con `btree_gist` local o gestionado; `DATABASE_URL`/`DIRECT_URL`; HTTPS/proxy de confianza configurable (`TRUST_PROXY`/redes) para IP/rate limit; headers/CSP.
- **Sin filesystem persistente local:** 1.0 usa `MediaAsset` en PostgreSQL (imágenes ≤2MB validadas/saneadas) y streaming/almacenamiento temporal ligado a BD o interfaz `ObjectStorage` futura (S3-compatible) con TTL; outbox local solo dev/tests; exportaciones/PDF con límites/stream o job asíncrono.
- **Email:** Resend y SMTP configurables; outbox transaccional con claim `SKIP LOCKED`/lease/retry/backoff/DLQ/alerta; tokens fuera del outbox/mensajes guardados; semántica at-least-once del proveedor (no exactly-once garantizado); scheduler Netlify o cron/worker externo `SCHEDULER_MODE` con secreto e idempotencia, última ejecución registrada; retención programada con `RETENTION_SCHEDULER_MODE` (`dry_run` por defecto, `execute` explícito, `off`) y dedupe 24 h.
- **Instalación/actualización:** scripts `bootstrap/install` (validar entorno/DB/extensiones/migraciones/owner/plantilla/email/scheduler/storage), `doctor` (diagnóstico sin secretos), `owner:create`, `upgrade` (preflight/backup/migraciones/build/smoke, preserva `.env`/storage/extensiones/BD, rollback), `backup`/`restore`, `version`/health. Dejar de asumir `.env.development.local`. **Bloque A:** la instalación limpia aplica la línea base única `20261228120000_bookingcore_1_0_baseline` (sin migración desde `v0.1.0`); `ops:restore` falla cerrado si la versión mayor de `pg_restore`/servidor difiere (`pg_client_server_mismatch`) o no se puede parsear (`pg_version_check_failed`).
- **Migración/despliegue/rollback:** staging/canary con copia; backup PITR/lógico verificado; instalación limpia sobre la línea base (1.0) y, para actualizaciones futuras desde 1.0, migraciones controladas con backup y smoke; rollback de app + restore/PITR o migración compensatoria; debe probarse en **Netlify y VPS productivo** antes de 1.0 (**Docker real validado localmente con Docker+PostgreSQL 16 sobre el esquema previo, no staging**; staging Netlify/Neon pendiente); documentar ventana si aplica.
- **Inventario instalaciones gestionadas:** cliente/dominio/URL, versiones (app, plantilla, Dashild, esquema/migraciones), hosting/BD, responsable, contrato/licencia/mantenimiento/fechas, healthchecks/alertas, último backup y restore drill, estado scheduler/outbox/DLQ, incidencias. Monitorización `/`, `/reservar`, health protegido, logs estructurados `onRequestError`; alertas de caída/5xx/DLQ/backup/certificado.
- **Backups y restauración con privacidad:** automáticos/PITR + `pg_dump` cifrado offsite periódico; retención documentada; restore drill en base temporal; si el backup es anterior a redacciones/anonimizaciones, **reaplicar `AuditRedaction`/`PrivacyRequest`/anonimizaciones registradas** tras restaurar y verificar residuos PII (ledger/tombstones conservados fuera de PII o con retención); documentar límites de backups antiguos y proveedores externos; incluir media/DB y TTL de exportaciones.
- **Costes/dependencias lineales:** cada instalación suma deployment/funciones/containers, BD (almacenamiento/conexiones/backups), dominios/TLS, correo, cron/workers, media/exportaciones, monitorización/logs y soporte/upgrades; sin precios inventados; automatizar/medir para sostener 20–50 instalaciones.

### Comercialización y licencia (técnico)

- **Cobro único por instalación y personalización + mantenimiento opcional**; no renovación anual obligatoria; hosting/dominio aparte. Si no se mantiene/renueva mantenimiento, la instalación sigue funcionando; se pierden actualizaciones y soporte incluidos. Sin servidor de activación/DRM ni bloqueo de datos; `exportBusinessData` (JSON/CSV+media/manifiesto) y restauración disponibles incluso tras finalizar licencia/contrato. Futura edición licenciada para terceros; captación post-1.0 en Bellavista/demos/recomendaciones/digital.
- **Licencias/assets:** `LICENSE`/EULA propia, `THIRD_PARTY_NOTICES`/inventario lockfile (850 paquetes: 467 runtime/383 dev; 7 hallazgos `review`), avisos MIT de Dashild/CalendarKit y `pdf-lib`/`@pdf-lib/fontkit`, Apache Prisma, textos OFL completos en `licenses/`. Assets propios declarados en Norte y Centro (Norte sin stock Unsplash en el repo; confirmación formal de autoría/cesión por Daljomar y revisión legal/DJ pendientes). Sin secretos/datos reales en release/demo. Revisión legal (GDPR/LOPDGDD/DPA/consumo/marcas/fiscal) antes de comercializar; ver [legal-open-items.md](legal-open-items.md).
- **Fuera de 1.0:** módulo de pagos (solo documentación, sin tablas/adaptadores embebidos), WhatsApp/SMS, API/webhooks, sincronización externa de calendarios, widget incrustable, marketing/fidelización, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor de licencias.
