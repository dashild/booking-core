# Guía de instalación 1.0 / Installation Guide 1.0

> **Actualización 2026-12-28 (auditoría 1.1, bloque A):** documento actualizado al modelo único y a la línea base limpia `20261228120000_bookingcore_1_0_baseline` (sustituye las 28 migraciones históricas; sin compatibilidad ni upgrade desde `v0.1.0`, tag histórico intacto). La 1.0 se instala desde cero con **una única migración** y las actualizaciones futuras se harán desde 1.0; la validación real en staging Netlify/Neon/VPS (y el RPO/RTO de staging) sigue pendiente. **H1–H6 no se declaran cerrados**; `BC-CIERRE-A` está implementado y revisado con E2E real ejecutado (51 passed, 2 skipped demo, 0 failed), y `BC-CIERRE-B…E`/H7 siguen en curso. Ver [TODO.md](../TODO.md) y [roadmap.md](roadmap.md).

**Idioma / Language:** [Español](#español) · [English](#english)

> **Estado:** documentación H6/H5 `BC-DOC-01` para la versión `1.0.0-dev.1` en desarrollo (pre-release; sin tag ni release publicada). **Bloque A (2026-12-28, rama `feature/block-a-model-unique`, integrada en `develop`):** línea base única `20261228120000_bookingcore_1_0_baseline` (28 migraciones históricas eliminadas; sin columnas/triggers legacy; conserva GiST/CHECK/índices/triggers de auditoría y semillas `Role`+`RolePermission`), `db:verify` reescrito y ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`, restore fail-closed con alineación de versión PG16 y bootstrap/restore adaptados al modelo único. Evidencia ejecutada: `pnpm typecheck` OK; `pnpm lint` 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`); `pnpm test:integration` **143/143** en una pasada con PG16 alineado (incluye semillas canónicas Norte/Centro y reset demo); `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm release:verify` y `pnpm db:verify` OK. unit **256/256** y builds Norte/Centro **exit 0**. **E2E real ejecutado:** 51 passed, 2 skipped demo, 0 failed en 10.2 min (`/tmp/rc2-e2e-final3.log`) sobre base E2E limpia con seed Norte; estabilización E2E de BookingCore con `waitForReactHydration` (sin cambios en `src/`/`prisma/`, no defecto de Dashild). **Revisión final independiente de Sergio:** veredicto **apto sin bloqueantes P0 ni regresiones de autorización/ownership/MFA/step-up/scope**; hallazgos P1-1 (residuos de passkeys/recuperación en anonimización) y P2-1…P2-4 corregidos con pruebas de regresión dirigidas en verde. **Validación local:** restore drill local de referencia y **Docker real validado localmente con Docker+PostgreSQL 16 (no staging, evidencia histórica alpha.28 con 28 migraciones; el esquema vigente es la línea base única)**; **no se ha ejecutado todavía una instalación limpia real en staging Netlify/Neon/VPS productivo** (`BC-OPS-01`/`BC-TEST-01` pendientes). H5 (calendario/dashboard/informes) está implementado y verificado históricamente (`BC-A11Y-01` con límite explícito de prueba manual con lector de pantalla/WebKit host). **Integración vigente:** Dashild `0.1.0` estable (canal `latest`, 2026-12-29; `doctor` 0/0 y `diagnostics: []` en 6 recursos; puerta de hidratación nativa de formularios Dashild y endurecimiento equivalente en formularios propios de autenticación; **dependencia Dashild estable para 1.0 cumplida**) y step-up obligatorio en anonimización (commit `e5c8c88`). Bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente. No hay tag ni release 1.0. No guardes secretos en el repositorio ni en logs.

## Español

Esta guía cubre una instalación limpia de BookingCore 1.0 en **Netlify** y en **Docker/VPS**, con la selección de plantilla, el modo demo y la verificación posterior. La referencia detallada de comandos y flags está en [ops-cli.md](ops-cli.md); el despliegue base Netlify/Neon en [deployment.md](deployment.md); la actualización y el rollback en [upgrade.md](upgrade.md).

### 1. Requisitos

- **Node.js >= 22** y **pnpm 12** (`pnpm@12.29.0` en `package.json`).
- **PostgreSQL 16+** con la extensión **`btree_gist`** disponible. La app comprueba la extensión en bootstrap y el doctor; si faltan privilegios para crearla, el operador debe habilitarla previamente en la base.
- Herramientas **`pg_dump` y `pg_restore`** compatibles con el servidor (en `PATH` o en `PG_DUMP_BIN`/`PG_RESTORE_BIN`). La imagen Docker incluye `postgresql-client-16`.
- **TLS/https** y dominio para producción; un reverse proxy (Nginx/Traefik) delante de Docker si se publica en VPS.
- Si se usa el flujo recomendado de dependencias: herramientas `porto` (`porto doctor`, `porto install --js --locked`). Alternativa: `pnpm install --frozen-lockfile`.
- **Sin filesystem local persistente:** las imágenes (`MediaAsset`, <= 2 MB) se guardan en PostgreSQL y viajan en los backups. No hay volumen de media.
- Para el modo demo: una **base PostgreSQL dedicada** distinta de producción, con backup previo.

### 2. Variables de entorno

Plantillas: `.env.example` (desarrollo y referencia general) y `deploy/env.production.example` (producción sin secretos reales). **Nunca** subas secretos ni valores reales al repositorio. Los placeholders conocidos (`cambia_*`, `cambia_password`, `REPLACE_ME`, `changeme`/`change_me`/`change-me`) se rechazan o avisan en `ops:bootstrap`/`ops:doctor`/validadores: sustituye todos los valores de ejemplo antes de ejecutar la CLI (si no, verás `env_placeholder_secret` y códigos `*_placeholder`).

#### Obligatorias

| Variable | Notas |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL de ejecución. En Neon: URL **pooled** con `sslmode=require`. |
| `DIRECT_URL` | URL **directa** (sin pooler) para migraciones, backups y restore. Recomendada; si falta se usa `DATABASE_URL` con aviso, pero `docker-compose.yml` la exige explícitamente y en producción debe definirse. |
| `BETTER_AUTH_SECRET` | Secreto aleatorio de **>= 32 caracteres** (genera con `openssl rand -base64 32`); distinto por entorno. |
| `BETTER_AUTH_URL` | URL absoluta pública (`https://...` en producción). Las URLs `http://` en producción generan aviso. |

#### Correo transaccional

Configura **Resend** o **SMTP** (no ambos es necesario):

- **Resend:** `RESEND_API_KEY` + `EMAIL_FROM` con dominio verificado en Resend.
- **SMTP:** `SMTP_URL` o `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_SECURE` + remitente `SMTP_FROM` o `EMAIL_FROM`.
- `EMAIL_OUTBOX` **solo desarrollo/tests**. `DEMO_MODE=true` suprime correos reales.
- El proveedor SMTP está implementado con `nodemailer` y el adaptador se validó localmente contra un servidor TCP efímero (`tests/unit/smtp-provider.test.ts`, 2 pruebas: sin auth y `SMTP_URL` con AUTH PLAIN/LOGIN), pero **no se ha probado contra un proveedor SMTP externo real**; valida el envío real en staging antes de producción (`BC-NOTIF-01`). La entrega es at-least-once: un fallo entre proveedor y `sent` puede duplicar un correo.

#### Scheduler y retención

| Variable | Valores | Notas |
| --- | --- | --- |
| `SCHEDULER_MODE` | `netlify`, `external`, `none` | Por defecto `netlify`. Un valor inválido cae cerrado a `none`. |
| `SCHEDULER_SECRET` | secreto largo | **Obligatorio con `external`**. El cron/worker debe enviarlo en `Authorization: Bearer <secret>` o `X-Scheduler-Secret` a `POST /api/scheduler/notifications`; sin coincidencia responde 401 y en otros modos 404. |
| `RETENTION_SCHEDULER_MODE` | `dry_run`, `execute`, `off` | Por defecto `dry_run` (solo simula y audita); `execute` solo si se escribe exactamente; `off` desactiva. Un valor desconocido cae a `dry_run`. |

El scheduler es único por instalación: con `netlify` lo ejecuta la Scheduled Function `booking-notifications` cada 5 minutos; con `external` el cron/worker externo o la unidad systemd; con `none` queda desactivado. La ejecución es idempotente y concurrente por claim `SKIP LOCKED`/lease y claves de deduplicación. No mezcles dos schedulers activos.

#### Operación, proxy, salud y backups

| Variable | Notas |
| --- | --- |
| `TRUST_PROXY` | `auto` (detecta Netlify), `netlify`, `cloudflare`, `proxy` o `none`. Sin proxy de confianza no se aceptan `x-forwarded-for`/`x-real-ip` del cliente. En Netlify usa `netlify`; en VPS detrás de Nginx/Traefik usa `proxy`. |
| `TRUST_PROXY_HOPS` | Número de proxies confiables (p. ej. `1` tras Nginx/Traefik). |
| `TRUSTED_PROXY_IPS` | **Obligatorio en modo `proxy`** (p. ej. `127.0.0.1,::1`); sin él se falla cerrado a `local` y se ignoran cabeceras reenviadas. |
| `OPS_HEALTH_TOKEN` | Token Bearer para `GET /api/health`; **>= 24 caracteres** recomendado/validado (corto = aviso; placeholder conocido = error). Sin él, o con token incorrecto, el endpoint responde **404** fail-closed. |
| `BACKUP_DIR` | Directorio de backups lógicos (por defecto `./backups`; en Compose `/backups`). En VPS monta el volumen `backups`. |
| `BACKUP_ENCRYPTION_KEY` | Opcional (>= 16 caracteres). Activa AES-256-GCM (formato `BCBK1`, extensión `.enc`). Sin clave, el dump queda sin cifrar (modo `0600`): protégelo en tránsito/reposo. |
| `OPS_SMOKE_URL` | URL base opcional para smoke HTTP de `ops:upgrade` (`GET /`, `/reservar`, y `/api/health` si hay `OPS_HEALTH_TOKEN`). |
| `OPS_HEALTH_URL` | URL base opcional para `pnpm ops:health --url` / sin `--url` (equivale a pasar `--url`; exige `OPS_HEALTH_TOKEN`). |
| `OPS_PREVIOUS_VERSION` | Tag/commit anterior para incluirlo en instrucciones de rollback. |
| `OPS_CONFIRM` | Confirmación alternativa a `--yes` para restore/importación (`1`/`true`/`yes`). |
| `RESTORE_DATABASE_URL` | Destino de `ops:restore`; nunca usa `DATABASE_URL` implícitamente. |
| `PG_DUMP_BIN`, `PG_RESTORE_BIN` | Rutas explícitas si las herramientas no están en `PATH`. |
| `TZ` | Zona horaria del contenedor/proceso (p. ej. `Europe/Madrid`). El negocio tiene su propia zona en `BusinessSettings.timezone`. |

#### Auth/WebAuthn/privacidad

- `BETTER_AUTH_TRUSTED_ORIGINS`: orígenes extra separados por coma (previews/alias).
- `PASSKEY_RP_ID` y `PASSKEY_ORIGIN`: rpID/orígenes WebAuthn. Por defecto derivan del host de `BETTER_AUTH_URL`; en producción deben ser el dominio registrable y el origen https reales.
- `PRIVACY_EXPORT_TTL_MINUTES`: TTL del enlace temporal de exportación de privacidad (1–120; por defecto 15).

#### Plantilla

- `TEMPLATE_SLUG`: `norte-barberia` o `centro-estetica` (slug en minúsculas `^[a-z0-9]+(?:-[a-z0-9]+)*$`). Si se define, prevalece sobre `BusinessSettings.templateSlug`; si no, se usa la BD y finalmente `norte-barberia`. Ver sección 6.

#### Owner (solo primera vez)

- `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` (12–128 caracteres). `ops:bootstrap` los usa si no existe owner; si faltan no falla y devuelve `owner.status = "missing_credentials"` con la instrucción de definir las credenciales y ejecutar `pnpm ops:bootstrap` o `pnpm owner:create`. No las dejes de forma permanente en Netlify/VPS.

#### Composición Docker (solo VPS con base local)

- `POSTGRES_USER` (por defecto `booking`), `POSTGRES_PASSWORD` (obligatoria), `POSTGRES_DB` (por defecto `booking_core`), `APP_PORT` (por defecto `3000`; la app se publica solo en `127.0.0.1:${APP_PORT}` para ir detrás de un reverse proxy local).

#### Demo pública (solo base de demo dedicada)

- `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` (12–128), `DEMO_ALLOWED_DB_HOSTS` (hosts de la base demo separados por coma; fail-closed) **y** `DEMO_ALLOWED_DB_NAMES` (nombres exactos de base separados por coma; fail-closed; el hostname solo no basta), `DEMO_TEMPLATE_SLUG` (`norte-barberia` por defecto o `centro-estetica`). Ver sección 7.

### 3. Instalación limpia en Netlify

1. **Crea el sitio** en Netlify conectado al repositorio y una **base PostgreSQL 16+** (Neon u otro proveedor) con `sslmode=require`. Confirma que `btree_gist` está disponible; `ops:bootstrap` intenta `CREATE EXTENSION IF NOT EXISTS btree_gist` y falla con error si no tiene privilegios.
2. **Configura variables en Netlify (Production):**
   - `DATABASE_URL` (pooled), `DIRECT_URL` (directa), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`.
   - Correo: `RESEND_API_KEY` + `EMAIL_FROM` o variables `SMTP_*`/`SMTP_FROM`.
   - `SCHEDULER_MODE=netlify`, `RETENTION_SCHEDULER_MODE` (recomendado `dry_run` inicialmente), `TRUST_PROXY=netlify`.
   - `OPS_HEALTH_TOKEN`, `TEMPLATE_SLUG` si aplica y, opcionalmente, `PASSKEY_RP_ID`/`PASSKEY_ORIGIN`/`BETTER_AUTH_TRUSTED_ORIGINS`.
   - No dejes `OWNER_*` de forma permanente.
3. **Bootstrap desde una máquina de operaciones** con el entorno de producción en un archivo (sin `.env.development.local`):
   ```sh
   pnpm ops:bootstrap --ops-env-file /ruta/prod.env
   ```
   La primera vez define `OWNER_NAME`/`OWNER_EMAIL`/`OWNER_PASSWORD` para crear el propietario; después `pnpm ops:doctor --ops-env-file /ruta/prod.env` debe salir `0`. El bootstrap valida entorno/correo/scheduler/almacén, aplica la línea base única `20261228120000_bookingcore_1_0_baseline`, ejecuta `db:verify` y valida la plantilla.
4. **Despliega** con `netlify deploy --prod --build` o push si el repo está conectado. El build de Netlify **no ejecuta migraciones**.
5. **Verifica:** `GET /` y `GET /reservar` (monitor externo), y `GET /api/health` con `Authorization: Bearer <OPS_HEALTH_TOKEN>`. No monitorices `/dashboard` sin sesión. Revisa logs de funciones y DLQ (`pnpm ops:health --strict` con el entorno de producción).

### 4. Instalación limpia en Docker/VPS

1. Copia el repositorio a `/opt/booking-core` y crea `/etc/booking-core/booking-core.env` a partir de `deploy/env.production.example` con secretos reales y permisos `0600`. Configura dominio/TLS en el reverse proxy (Nginx/Traefik), `TRUST_PROXY=proxy`, `TRUST_PROXY_HOPS` y `TRUSTED_PROXY_IPS`.
2. Construye y levanta:
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env up -d --build
   ```
   Servicios: `db` (PostgreSQL 16 fijado por digest `@sha256:...`, healthcheck `pg_isready`) y `app` (build multi-stage Node 22 + pnpm, `next start`, healthcheck `fetch /`). Volúmenes: `postgres-data` y `backups` (`/backups`). La app escucha en `127.0.0.1:${APP_PORT:-3000}`. Compose endurecido: `no-new-privileges` en ambos servicios, `cap_drop: ALL` en app, `read_only: true` con tmpfs para `/tmp` y `/app/.next/cache`, sin volumen de media y `SCHEDULER_SECRET` obligatorio con `SCHEDULER_MODE=external` (valor por defecto).
3. Instala las unidades de `deploy/systemd/` en `/etc/systemd/system/` y ejecuta `systemctl daemon-reload && systemctl enable --now booking-core.service`. Si `SCHEDULER_MODE=external`, crea `/etc/booking-core/scheduler-secret` con el mismo valor que `SCHEDULER_SECRET` con propietario `root:root` y permisos `0600`, instala `deploy/systemd/booking-core-scheduler.sh` en `/opt/booking-core/deploy/systemd/` con permisos `0755` y habilita `booking-core-scheduler.timer` (tick cada 5 minutos; la unidad usa `LoadCredential=scheduler-secret:/etc/booking-core/scheduler-secret` y el script ejecuta `env -i curl --config -` sin exponer el secreto en `argv`). Si usas `SCHEDULER_MODE=netlify` en un VPS no tendrás Scheduled Function: usa `external` o `none`.
4. **Bootstrap y owner (una vez)** dentro del contenedor (incluye Prisma/tsx):
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:bootstrap
   # Añade OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD al entorno solo para la primera ejecución.
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:doctor
   ```
5. Verifica `/`, `/reservar` y `/api/health` con token; `pnpm ops:health`/`ops:health --strict` dentro del contenedor. Revisa logs (`docker compose logs -f app`) y el estado del outbox/DLQ.

> **Validación local Docker (2026-12-27, no staging; evidencia histórica con alpha.28 y el esquema previo de 28 migraciones):** `Dockerfile` incluye `openssl` y `ca-certificates` en la etapa base para que Prisma instale `schema-engine-debian-openssl-3.0.x`; `pnpm-workspace.yaml` incluía `0.1.0-alpha.28` en `minimumReleaseAgeExclude` y deniega builds opcionales `@parcel/watcher`/`@swc/core` para que `pnpm install --frozen-lockfile` funcione sin aprobación interactiva (la integración actual es `0.1.0-rc.1`); imagen `booking-core-h5-app` con `postgres:16-bookworm@sha256:13549a9...`; `db` y `app` healthy; `ops:bootstrap` aplicó 28 migraciones y creó owner; `GET /` 200, `/api/health` 404 sin token y 200 con Bearer; `ops:version`/`ops:doctor` 0 errores (3 avisos esperados de entorno de prueba); `ops:backup` generó dump custom de 285.125 bytes + `.sha256` (0600); `ops:restore --dry-run` confirmó plan y el restore real con `--single-transaction`, migraciones, privacy-restore y `verifyMigrationData` `ok:true`/`issues:[]` (owner 1 y 28 migraciones; BusinessSettings 0 en la BD origen de prueba); contenedores y volúmenes eliminados (`docker compose down -v`). Tras el bloque A, la instalación desde la línea base única, bootstrap y restore fail-closed/alineación PG16 están cubiertos por la integración local (`143/143`); la validación Docker real sobre la nueva línea base y en staging Netlify/Neon/VPS sigue pendiente.

### 5. Verificación inicial y operación

- **Bootstrap** (`ops:bootstrap`): idempotente; valida Node >= 22, `DATABASE_URL`/`DIRECT_URL`, `BETTER_AUTH_SECRET` >= 32, `TEMPLATE_SLUG`, correo, scheduler y almacén; comprueba/crea `btree_gist`; ejecuta `prisma migrate deploy` (en la 1.0 aplica **una sola migración**: la línea base única `20261228120000_bookingcore_1_0_baseline`); ejecuta verificación de integridad equivalente a `db:verify` (guardas antilegacy, constraints/índices/triggers/semillas e invariantes por modalidad); crea owner si hay credenciales (advisory lock, usuario + ficha de personal + credenciales); valida `BusinessSettings.templateSlug` y la tabla `MediaAsset`. Salida JSON sin secretos.
- **Verificación de esquema** (`pnpm db:verify`): reescrita en el bloque A para el modelo único; comprueba guardas antilegacy, constraints, índices, triggers, semillas `Role`/`RolePermission` e invariantes por modalidad. Debe devolver `ok:true`, `issues:[]` y `warnings:[]`; con una instalación limpia 1.0 el contador de migraciones aplicadas es **1** (`20261228120000_bookingcore_1_0_baseline`).
- **Doctor** (`ops:doctor`): solo lectura; revisa Node, variables críticas, placeholders conocidos, correo, scheduler/retención, `btree_gist`, migraciones pendientes, owner, almacén `MediaAsset`, plantilla y outbox/DLQ. `OPS_HEALTH_TOKEN` corto (<24) es aviso; un placeholder es error. Código `0` si no hay errores (`warning` no falla); `1` si hay error.
- **Owner** (`owner:create` o bootstrap): única vía para el primer propietario. `OWNER_PASSWORD` debe tener 12–128 caracteres. El owner puede invitar después al personal desde el panel.
- **Salud:** `GET /api/health` (Bearer `OPS_HEALTH_TOKEN`, >= 24 caracteres y sin placeholder) devuelve versión app/Dashild, estado/latencia de BD, última migración y contador (en una instalación limpia 1.0: `20261228120000_bookingcore_1_0_baseline` y contador `1`), outbox (`pending/failed/deadLetter`), modo de scheduler y última actividad registrada (`RetentionRun` y último intento del outbox). `200` con `status: ok|degraded` (`degraded` si hay fallidos/DLQ); `503` si BD/esquema fallan; `404` sin token válido o sin `OPS_HEALTH_TOKEN` (fail-closed). Cabeceras `no-store`. `pnpm ops:health --strict` falla ante `degraded`; un token corto se reporta como `degraded`, un placeholder como error.
- **Email:** valida envío real de verificación/recuperación y una reserva de prueba en staging antes de abrir tráfico. Revisa SPF/DKIM/DMARC del dominio. Recuerda que Resend/SMTP no se restauran con `pg_restore` y los correos ya enviados no se retractan.
- **Backup inicial:** configura `BACKUP_DIR` (y `BACKUP_ENCRYPTION_KEY` si las copias salen del servidor) y ejecuta `pnpm ops:backup`; copia el dump + `.sha256` fuera del servidor. En Neon añade rama/PITR. `ops:upgrade` exige backup verificado antes de migrar, pero no sustituye el drill de restore. El restore usa `pg_restore --single-transaction` (B3 resuelto) y es **fail-closed** con la alineación de versión PostgreSQL (bloque A): falla cerrado si la versión mayor de `pg_restore` difiere de la del servidor (`pg_client_server_mismatch`) o no se puede determinar (`pg_version_check_failed`); alinea cliente/servidor PG16/PG16 (un dump de PG18 con `transaction_timeout` no es restaurable en PG16 con `--single-transaction`). Verifica `<backup>.sha256` si existe (mismatch/malformado aborta; ausente avisa `backup_checksum_missing`), en `--dry-run` no crea la BD ni descifra a disco, el guard de base activa compara `DATABASE_URL` **y** `DIRECT_URL`, y al terminar ejecuta migraciones si procede, privacy-restore y `db:verify` del modelo único. Referencia local de restore drill (no staging): backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms, bases temporales eliminadas. Procedimiento y límites en [upgrade.md](upgrade.md) y [ops-cli.md](ops-cli.md).
- **Inventario:** copia `docs/installations-inventory.example.json` a un inventario de operación (sin secretos, solo referencias `connectionRef`/`schedulerSecretRef`) y valídalo con `pnpm ops:inventory <archivo>`. El validador rechaza claves con aspecto de secreto (`pass`, `credential`, `auth`/tokens, `encryptionKey`, `signingKey`, etc.) y permite metadatos legítimos como `authMethod` o `authUrl`.
- **Portabilidad:** `pnpm business:export --out <dir>` escribe directorios `0700` y ficheros `0600` (PII; no cifra por sí solo) y `pnpm business:import` rechaza paquetes que superen los límites (5 MiB manifiesto, 200 MiB NDJSON/entidad, 2 MiB/línea, 500.000 registros/entidad, 1 GiB media total, 2 MiB/fichero, 10.000 elementos) antes de escribir. Ver [upgrade.md](upgrade.md#portabilidad-exportación-e-importación).
- **H5 administración (implementada y verificada):** la línea base única `20261228120000_bookingcore_1_0_baseline` incluye el esquema H5 consolidado: `User.dashboardPreferences` (JSONB nullable) y los permisos `report.view`/`report.export`/`report.financial` para roles built-in (owner los tres, recepción view/export, staff view; el catálogo canónico se combina en código). Las antiguas migraciones H5 `20261227110000`/`20261227110100` no se aplican por separado. Quedan disponibles `/dashboard/calendar` (vistas día/semana/mes/agenda/recurso + timeline), dashboard con widgets/filtros/preferencias y campana en header, `/dashboard/reports` y `/api/reports/export` (CSV/PDF). Verificación H5 (histórica, alpha.28): E2E `h5.spec.ts` 5/5, E2E Norte 48/1 skipped y Centro 17/1 skipped; `BC-A11Y-01` con límite explícito (lector de pantalla/WebKit host pendientes).
- **Assets de plantilla:** Norte Barbería y Centro de estética usan ilustraciones propias declaradas por BookingCore (Norte sin stock Unsplash en el repo); autoría/cesión formal por Daljomar y validación legal siguen pendientes. Ver [asset-provenance.md](asset-provenance.md) y [legal-open-items.md](legal-open-items.md).

### 6. Selección de plantilla

- Plantillas registradas: **`norte-barberia`** (por defecto; barbería, ilustraciones SVG/WebP/JPG propias declaradas BookingCore, sin stock Unsplash en el repo; confirmación formal de autoría/cesión pendiente) y **`centro-estetica`** (estética; assets propios declarados, recursos compartidos y sesiones grupales; autoría/cesión formal pendiente).
- Resolución en servidor: `TEMPLATE_SLUG` si es válido → `BusinessSettings.templateSlug` si existe en BD → `norte-barberia`.
- La línea base única `20261228120000_bookingcore_1_0_baseline` incluye `BusinessSettings.templateSlug` con default `'norte-barberia'` y CHECK de slug (la antigua migración `20261227100000_h6_template_slug` está consolidada y no se aplica por separado). Los seeds canónicos de demo actualizan ese campo a la plantilla elegida.
- **Instalación nueva:** define `TEMPLATE_SLUG=centro-estetica` (o `norte-barberia`) en el entorno y ejecuta el bootstrap/seed correspondiente. Si omites `TEMPLATE_SLUG`, la BD manda tras la primera configuración.
- **Instalación existente (desde la línea base 1.0):** cambiar de plantilla **no es automático**. Los textos de negocio, servicios, personal, horarios, recursos y assets viven en BD; actualiza `BusinessSettings.templateSlug` mediante una operación o migración explícita coordinada con el seed/migración de esa instalación. El landing, layout, tema, assets por defecto, SEO y copy de la nueva plantilla se aplican en cuanto la selección queda fijada. Un `TEMPLATE_SLUG` que no coincide con la BD se reporta como aviso `template_env_mismatch` en bootstrap/doctor.
- Contrato y cómo añadir plantillas: [src/templates/README.md](../src/templates/README.md).

### 7. Modo demo

La demo pública es para **bases dedicadas de demostración**, nunca para producción con datos reales.

1. Crea una base/rama PostgreSQL dedicada a la demo (en Neon, rama o proyecto separado). Haz backup antes de convertir una base existente: `demo:reset` vacía todas las tablas de negocio y autenticación.
2. Configura en el entorno: `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` (12–128), `DEMO_ALLOWED_DB_HOSTS` con los hosts pooled/directos de esa base (separados por coma), `DEMO_ALLOWED_DB_NAMES` con el/los nombres exactos de base demo (separados por coma), `DATABASE_URL`/`DIRECT_URL` a esa base y, opcionalmente, `DEMO_TEMPLATE_SLUG=norte-barberia|centro-estetica` (por defecto `norte-barberia`; un slug desconocido falla cerrado).
3. Ejecuta la carga inicial con todas las protecciones (los tres scripts fallan cerrados si falta `DEMO_MODE=true` o no coinciden host **y** nombre de base):
   ```sh
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" \
     DEMO_SEED=true DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:seed
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" \
     DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:reset
   # Limpieza opcional (solo borra plantillas con marcadores demo acreditados en BusinessSettings)
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" \
     DEMO_CLEANUP=true pnpm demo:cleanup -- --template centro-estetica
   ```
   `demo:seed` requiere `DEMO_SEED=true`, `DEMO_MODE=true`, `DEMO_ALLOWED_DB_HOSTS` y `DEMO_ALLOWED_DB_NAMES`; `demo:cleanup` requiere `DEMO_CLEANUP=true`, `DEMO_MODE=true` y ambas allowlists; `demo:reset` requiere `DEMO_MODE=true`, credenciales demo válidas y ambas allowlists (y revalida dentro del dominio). Si `DEMO_MODE=true` sin credenciales demo válidas, `demoStaffChangeError` bloquea fail-closed cualquier cambio de personal en el panel. Los seeds canónicos Norte/Centro y el reset demo sobre el modelo único están cubiertos por la integración local; el E2E real de demo sigue pendiente.
4. En Netlify, la Scheduled Function `demo-reset` (`0 */6 * * *`) ejecuta el reset cada 6 horas solo si `DEMO_MODE=true` y la validación de host pasa. Recrea la cuenta demo como propietaria con ficha de personal inactiva y siembra la plantilla indicada con fechas relativas. No hay endpoint público de reset.
5. Comportamiento: `/login` muestra credenciales demo públicas; aviso persistente de demo con próximo reinicio; correos reales suprimidos; no se pueden cambiar correo/rol/estado/contraseña de la cuenta demo ni crear/ascender administradores; límites de escritura/subida por IP; `noindex` (`robots`, `sitemap`, cabeceras/meta); tema/logo se reinician con la demo. `demo:cleanup` selecciona plantilla con `--template` (prioridad), `DEMO_TEMPLATE_SLUG` o ambas si no se indica; **solo limpia si `BusinessSettings` acredita el slug y al menos 2 marcadores ficticios**, y omite las plantillas sin marcadores.
6. Para desactivar la demo, retira `DEMO_MODE`/credenciales/`DEMO_ALLOWED_DB_HOSTS` del entorno y no despliegues esa configuración sobre bases de clientes. Ver [deployment.md](deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático).

### 8. Lista de comprobación tras instalar

- [ ] `pnpm ops:doctor` (o `--ops-env-file`) devuelve `0`.
- [ ] `pnpm ops:version` muestra versión `1.0.0-dev.1`, Dashild `0.1.0` (o la versión integrada vigente) y **las migraciones aplicadas**: `20261228120000_bookingcore_1_0_baseline` y `20261229120000_block_b_resource_visibility`.
- [ ] `pnpm db:verify` devuelve `ok:true`, `issues:[]` y `warnings:[]`.
- [ ] `GET /` y `GET /reservar` responden correctamente; `/api/health` responde `200` con Bearer y `404` sin token.
- [ ] `pnpm ops:health --strict` en verde.
- [ ] Login owner y flujo de reserva de prueba (invitado y, si aplica, registrado) funcionan; el correo de prueba llega (Resend o SMTP real validado en staging).
- [ ] Scheduler activo (`netlify` o `external` con timer) y outbox sin fallidos/DLQ; retención en `dry_run` salvo decisión expresa.
- [ ] Backup lógico ejecutado, con checksum y copia offsite; restore probado en base aislada cuando sea posible (`--dry-run` primero; verifica `.sha256` si existe).
- [ ] Sin placeholders conocidos (`cambia_*`, `REPLACE_ME`, `changeme`) en secretos y `OPS_HEALTH_TOKEN` >= 24 caracteres; `ops:doctor` sin errores.
- [ ] `TEMPLATE_SLUG`/`BusinessSettings.templateSlug` coincide con la plantilla deseada.
- [ ] `DEMO_MODE` desactivado en producción real; si es demo, hosts y nombres de base aislados (`DEMO_ALLOWED_DB_HOSTS` + `DEMO_ALLOWED_DB_NAMES`), credenciales públicas válidas y `demo:seed`/`demo:cleanup` con `DEMO_MODE=true` + aislamiento.
- [ ] Revisión legal/DJ pendiente: `LICENSE-DRAFT.md` no es definitivo; textos legales ES/EN, retención, DPA y comercialización requieren validación antes de publicar (`BC-LIC-01`/`BC-REL-01`).

### Límites conocidos

- **Docker real validado localmente con Docker+PostgreSQL 16 (no staging, evidencia histórica alpha.28 con el esquema previo de 28 migraciones)** (detalle en la sección 4); la línea base única, el bootstrap y el restore fail-closed/alineación PG16 están implementados y probados en integración local (`143/143`), pero la validación real de instalación limpia/restore/rollback en staging Netlify/Neon/VPS productivo sigue pendiente; RPO/RTO de staging no están medidos (`BC-OPS-01`/`BC-TEST-01`); la medición local de restore drill es solo referencia y no equivale a staging.
- SMTP local validado contra servidor TCP efímero (`tests/unit/smtp-provider.test.ts`); proveedor SMTP externo real pendiente. Passkeys pendientes de autenticador físico; `publicBookingMode` conserva compatibilidad legacy.
- `--skip-build`, `--skip-migrate`, `--skip-verify` y `--skip-privacy-reapply` son escotillas de diagnóstico/operación y deben justificarse.
- Sin DRM ni activación: la expiración de licencia/mantenimiento no bloquea instalación, datos ni exportación (ver [commercial-policy.md](commercial-policy.md)).
- H5 implementado y verificado históricamente (`BC-CAL-01`/`BC-DASH-01`/`BC-REP-01`; E2E `h5.spec.ts` 5/5; E2E Norte 48/1 skipped y Centro 17/1 skipped — evidencia histórica 2026-12-27 con alpha.28; builds Norte/Centro previos exit 0; `BC-A11Y-01` con límite explícito de lector de pantalla/WebKit host); integración vigente Dashild `0.1.0-rc.1` (`panel-a11y.tsx` retirado, `panel-a11y.css` solo `:focus-visible`/CalendarKit). **Bloque A (2026-12-28, rama `feature/block-a-model-unique`, integrada en `develop`):** integración **143/143** en una pasada con PG16 alineado, `db:verify` `ok:true`/`issues:[]`/`warnings:[]`, typecheck/lint/release:verify/dashild doctor verdes y revisión final independiente de Sergio **apto sin bloqueantes P0 ni regresiones** (hallazgos P1-1 y P2-1…P2-4 corregidos con pruebas de regresión); unit **256/256** y builds Norte/Centro **exit 0**, y E2E real ejecutado (51 passed, 2 skipped demo, 0 failed). Bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente (reunión con Alex pendiente); esta guía no declara la release 1.0 publicada. La línea base única y el restore fail-closed están implementados y probados en integración local; la validación real de instalación limpia/restore/rollback en staging sigue pendiente. `BC-LIC-01` pendiente legal/DJ y confirmación formal autoría/cesión de assets propios (Norte ya sin Unsplash).

---

## English

This guide covers a clean BookingCore 1.0 install on **Netlify** and **Docker/VPS**, template selection, demo mode and post-install verification. Detailed command/flag reference is in [ops-cli.md](ops-cli.md); base Netlify/Neon deployment in [deployment.md](deployment.md); upgrade and rollback in [upgrade.md](upgrade.md).

### 1. Requirements

- **Node.js >= 22** and **pnpm 12** (`pnpm@12.29.0` in `package.json`).
- **PostgreSQL 16+** with the **`btree_gist`** extension available. Bootstrap and doctor check it; if the app lacks privileges to create it, the operator must enable it on the database first.
- **`pg_dump` and `pg_restore`** compatible with the server (in `PATH` or via `PG_DUMP_BIN`/`PG_RESTORE_BIN`). The Docker image includes `postgresql-client-16`.
- **TLS/https** and a domain for production; a reverse proxy (Nginx/Traefik) in front of Docker on a VPS.
- For the recommended dependency flow: `porto` tooling (`porto doctor`, `porto install --js --locked`). Alternative: `pnpm install --frozen-lockfile`.
- **No persistent local filesystem:** images (`MediaAsset`, <= 2 MB) are stored in PostgreSQL and included in backups. There is no media volume.
- Demo mode: a **dedicated PostgreSQL database**, separate from production, with a prior backup.

### 2. Environment variables

Templates: `.env.example` (development/reference) and `deploy/env.production.example` (production without real secrets). **Never** commit secrets or real values. Known placeholders (`cambia_*`, `cambia_password`, `REPLACE_ME`, `changeme`/`change_me`/`change-me`) are rejected or warned about in `ops:bootstrap`/`ops:doctor`/validators: replace every sample value before running the CLI (otherwise you will see `env_placeholder_secret` and `*_placeholder` codes).

#### Required

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Runtime PostgreSQL URL. On Neon: **pooled** URL with `sslmode=require`. |
| `DIRECT_URL` | **Direct** URL (no pooler) for migrations, backups and restore. Recommended; if missing `DATABASE_URL` is used with a warning, but `docker-compose.yml` requires it explicitly and production should define it. |
| `BETTER_AUTH_SECRET` | Random secret **>= 32 characters** (`openssl rand -base64 32`); different per environment. |
| `BETTER_AUTH_URL` | Public absolute URL (`https://...` in production). `http://` in production raises a warning. |

#### Transactional email

Configure **Resend** or **SMTP**:

- **Resend:** `RESEND_API_KEY` + `EMAIL_FROM` with a domain verified in Resend.
- **SMTP:** `SMTP_URL` or `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_SECURE` + `SMTP_FROM` or `EMAIL_FROM`.
- `EMAIL_OUTBOX` is **development/test only**. `DEMO_MODE=true` suppresses real email.
- The SMTP provider is implemented with `nodemailer` and the adapter was validated locally against an ephemeral TCP server (`tests/unit/smtp-provider.test.ts`, 2 tests: no auth and `SMTP_URL` with AUTH PLAIN/LOGIN), but **has not been tested against a real external SMTP provider**; validate real delivery in staging before production (`BC-NOTIF-01`). Delivery is at-least-once: a crash between provider send and `sent` may duplicate an email.

#### Scheduler and retention

| Variable | Values | Notes |
| --- | --- | --- |
| `SCHEDULER_MODE` | `netlify`, `external`, `none` | Default `netlify`. Invalid values fail closed to `none`. |
| `SCHEDULER_SECRET` | long secret | **Required with `external`**. Cron/worker must send it as `Authorization: Bearer <secret>` or `X-Scheduler-Secret` to `POST /api/scheduler/notifications`; mismatch returns 401 and other modes 404. |
| `RETENTION_SCHEDULER_MODE` | `dry_run`, `execute`, `off` | Default `dry_run` (simulate and audit only); `execute` only on exact value; `off` disables. Unknown values fall back to `dry_run`. |

The scheduler is single per installation: with `netlify` the `booking-notifications` Scheduled Function runs every 5 minutes; with `external` an external cron/worker or the systemd unit; with `none` it is disabled. Execution is idempotent and concurrent via `SKIP LOCKED` claim/lease and dedupe keys. Do not run two schedulers.

#### Operations, proxy, health and backups

| Variable | Notes |
| --- | --- |
| `TRUST_PROXY` | `auto` (detects Netlify), `netlify`, `cloudflare`, `proxy` or `none`. Without a trusted proxy, client `x-forwarded-for`/`x-real-ip` are ignored. Use `netlify` on Netlify and `proxy` on VPS behind Nginx/Traefik. |
| `TRUST_PROXY_HOPS` | Number of trusted proxies (e.g. `1` behind Nginx/Traefik). |
| `TRUSTED_PROXY_IPS` | **Required in `proxy` mode** (e.g. `127.0.0.1,::1`); without it the app fails closed to `local` and ignores forwarded headers. |
| `OPS_HEALTH_TOKEN` | Bearer token for `GET /api/health`; **>= 24 characters** recommended/validated (short = warning; known placeholder = error). Without it, or with a wrong token, the endpoint returns **404** fail-closed. |
| `BACKUP_DIR` | Logical backup directory (default `./backups`; `/backups` in Compose). Mount the `backups` volume on VPS. |
| `BACKUP_ENCRYPTION_KEY` | Optional (>= 16 characters). Enables AES-256-GCM (`BCBK1` format, `.enc` extension). Without a key the dump is unencrypted (mode `0600`): protect it in transit/at rest. |
| `OPS_SMOKE_URL` | Optional base URL for `ops:upgrade` HTTP smoke (`GET /`, `/reservar`, and `/api/health` if `OPS_HEALTH_TOKEN` is set). |
| `OPS_HEALTH_URL` | Optional base URL for `pnpm ops:health --url` / without `--url` (equivalent to passing `--url`; requires `OPS_HEALTH_TOKEN`). |
| `OPS_PREVIOUS_VERSION` | Previous tag/commit included in rollback instructions. |
| `OPS_CONFIRM` | Alternative confirmation to `--yes` for restore/import (`1`/`true`/`yes`). |
| `RESTORE_DATABASE_URL` | `ops:restore` target; `DATABASE_URL` is never used implicitly. |
| `PG_DUMP_BIN`, `PG_RESTORE_BIN` | Explicit tool paths when not in `PATH`. |
| `TZ` | Container/process timezone (e.g. `Europe/Madrid`). The business has its own timezone in `BusinessSettings.timezone`. |

#### Auth/WebAuthn/privacy

- `BETTER_AUTH_TRUSTED_ORIGINS`: extra comma-separated origins (previews/aliases).
- `PASSKEY_RP_ID` and `PASSKEY_ORIGIN`: WebAuthn rpID/origins. Default from `BETTER_AUTH_URL` host; in production use the real registrable domain and https origin.
- `PRIVACY_EXPORT_TTL_MINUTES`: privacy export temporary link TTL (1–120; default 15).

#### Template

- `TEMPLATE_SLUG`: `norte-barberia` or `centro-estetica` (lowercase slug `^[a-z0-9]+(?:-[a-z0-9]+)*$`). When set it overrides `BusinessSettings.templateSlug`; otherwise DB value wins and `norte-barberia` is the fallback. See section 6.

#### Owner (first run only)

- `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` (12–128 characters). `ops:bootstrap` uses them when no owner exists; when missing it does not fail and returns `owner.status = "missing_credentials"` with instructions to set them and run `pnpm ops:bootstrap` or `pnpm owner:create`. Do not store them permanently in Netlify/VPS.

#### Docker Compose (VPS with local database only)

- `POSTGRES_USER` (default `booking`), `POSTGRES_PASSWORD` (required), `POSTGRES_DB` (default `booking_core`), `APP_PORT` (default `3000`; app published only on `127.0.0.1:${APP_PORT}` behind a local reverse proxy).

#### Public demo (dedicated demo database only)

- `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` (12–128), `DEMO_ALLOWED_DB_HOSTS` (comma-separated demo DB hosts; fail-closed) **and** `DEMO_ALLOWED_DB_NAMES` (comma-separated exact database names; fail-closed; hostname alone is not enough), `DEMO_TEMPLATE_SLUG` (`norte-barberia` default or `centro-estetica`). See section 7.

### 3. Clean install on Netlify

1. **Create the Netlify site** connected to the repository and a **PostgreSQL 16+ database** (Neon or another provider) with `sslmode=require`. Confirm `btree_gist` is available; `ops:bootstrap` attempts `CREATE EXTENSION IF NOT EXISTS btree_gist` and errors if privileges are missing.
2. **Configure Netlify variables (Production):**
   - `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`.
   - Email: `RESEND_API_KEY` + `EMAIL_FROM` or `SMTP_*`/`SMTP_FROM`.
   - `SCHEDULER_MODE=netlify`, `RETENTION_SCHEDULER_MODE` (`dry_run` initially recommended), `TRUST_PROXY=netlify`.
   - `OPS_HEALTH_TOKEN`, `TEMPLATE_SLUG` if applicable, optionally `PASSKEY_RP_ID`/`PASSKEY_ORIGIN`/`BETTER_AUTH_TRUSTED_ORIGINS`.
   - Do not keep `OWNER_*` permanently.
3. **Bootstrap from an operations machine** with the production environment in a file (do not rely on `.env.development.local`):
   ```sh
   pnpm ops:bootstrap --ops-env-file /path/to/prod.env
   ```
   On first run set `OWNER_NAME`/`OWNER_EMAIL`/`OWNER_PASSWORD` to create the owner; then `pnpm ops:doctor --ops-env-file /path/to/prod.env` must exit `0`. Bootstrap validates environment/email/scheduler/storage, applies the single baseline `20261228120000_bookingcore_1_0_baseline`, runs `db:verify` and validates the template.
4. **Deploy** with `netlify deploy --prod --build` or push if the repo is connected. **Netlify build does not run migrations.**
5. **Verify:** `GET /` and `GET /reservar` (external monitor), and `GET /api/health` with `Authorization: Bearer <OPS_HEALTH_TOKEN>`. Do not monitor `/dashboard` without a session. Review function logs and DLQ (`pnpm ops:health --strict` with production env).

### 4. Clean install on Docker/VPS

1. Copy the repository to `/opt/booking-core` and create `/etc/booking-core/booking-core.env` from `deploy/env.production.example` with real secrets and mode `0600`. Configure domain/TLS at the reverse proxy (Nginx/Traefik), `TRUST_PROXY=proxy`, `TRUST_PROXY_HOPS` and `TRUSTED_PROXY_IPS`.
2. Build and start:
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env up -d --build
   ```
   Services: `db` (PostgreSQL 16 pinned by digest `@sha256:...`, `pg_isready` healthcheck) and `app` (multi-stage Node 22 + pnpm build, `next start`, `fetch /` healthcheck). Volumes: `postgres-data` and `backups` (`/backups`). The app listens on `127.0.0.1:${APP_PORT:-3000}`. Hardened Compose: `no-new-privileges` on both services, `cap_drop: ALL` on app, `read_only: true` with tmpfs for `/tmp` and `/app/.next/cache`, no media volume and `SCHEDULER_SECRET` required when `SCHEDULER_MODE=external` (default).
3. Install the units in `deploy/systemd/` into `/etc/systemd/system/` and run `systemctl daemon-reload && systemctl enable --now booking-core.service`. If `SCHEDULER_MODE=external`, create `/etc/booking-core/scheduler-secret` with the same value as `SCHEDULER_SECRET` owned by `root:root` mode `0600`, install `deploy/systemd/booking-core-scheduler.sh` at `/opt/booking-core/deploy/systemd/` mode `0755`, and enable `booking-core-scheduler.timer` (5-minute tick; the unit uses `LoadCredential=scheduler-secret:/etc/booking-core/scheduler-secret` and the script runs `env -i curl --config -` without exposing the secret in `argv`). A VPS has no Netlify Scheduled Function: use `external` or `none`.
4. **Bootstrap and owner (once)** inside the container (Prisma/tsx included):
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:bootstrap
   # Add OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD to the environment for the first run only.
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:doctor
   ```
5. Verify `/`, `/reservar` and `/api/health` with token; `pnpm ops:health`/`ops:health --strict` inside the container. Review logs (`docker compose logs -f app`) and outbox/DLQ state.

> **Local Docker validation (2026-12-27, not staging; historical evidence with alpha.28 and the previous 28-migration schema):** `Dockerfile` installs `openssl` and `ca-certificates` in the base stage so Prisma installs `schema-engine-debian-openssl-3.0.x`; `pnpm-workspace.yaml` included `0.1.0-alpha.28` in `minimumReleaseAgeExclude` and denies optional `@parcel/watcher`/`@swc/core` builds so `pnpm install --frozen-lockfile` works without interactive approval (current integration is `0.1.0-rc.1`); `booking-core-h5-app` image with `postgres:16-bookworm@sha256:13549a9...`; `db` and `app` healthy; `ops:bootstrap` applied 28 migrations and created owner; `GET /` 200, `/api/health` 404 without token and 200 with Bearer; `ops:version`/`ops:doctor` 0 errors (3 expected test-environment warnings); `ops:backup` wrote custom dump 285,125 bytes + `.sha256` (0600); `ops:restore --dry-run` confirmed plan and the real restore with `--single-transaction`, migrations, privacy-restore and `verifyMigrationData` `ok:true`/`issues:[]` (owner 1 and 28 migrations; BusinessSettings 0 in the test source DB); containers and volumes removed (`docker compose down -v`). After Block A, clean install from the single baseline, bootstrap and fail-closed/PG16-aligned restore are covered by local integration (`143/143`); real Docker validation on the new baseline and in Netlify/Neon/VPS staging remain pending.

### 5. Initial verification and operation

- **Bootstrap** (`ops:bootstrap`): idempotent; validates Node >= 22, `DATABASE_URL`/`DIRECT_URL`, `BETTER_AUTH_SECRET` >= 32, `TEMPLATE_SLUG`, email, scheduler and storage; checks/creates `btree_gist`; runs `prisma migrate deploy` (in 1.0 this applies **a single migration**: the clean baseline `20261228120000_bookingcore_1_0_baseline`); runs integrity verification equivalent to `db:verify` (anti-legacy guards, constraints/indexes/triggers/seeds and per-modality invariants); creates owner when credentials are present (advisory lock, user + staff profile + credentials); validates `BusinessSettings.templateSlug` and `MediaAsset` table. JSON output with no secrets.
- **Schema verification** (`pnpm db:verify`): rewritten in Block A for the single model; checks anti-legacy guards, constraints, indexes, triggers, `Role`/`RolePermission` seeds and per-modality invariants. It must return `ok:true`, `issues:[]` and `warnings:[]`; on a clean 1.0 install the applied migration count is **1** (`20261228120000_bookingcore_1_0_baseline`).
- **Doctor** (`ops:doctor`): read-only; checks Node, critical variables, known placeholders, email, scheduler/retention, `btree_gist`, pending migrations, owner, `MediaAsset` storage, template and outbox/DLQ. Short `OPS_HEALTH_TOKEN` (<24) is a warning; a placeholder is an error. Exit `0` without errors (`warning` does not fail); `1` on error.
- **Owner** (`owner:create` or bootstrap): only way to create the first owner. `OWNER_PASSWORD` must be 12–128 characters. The owner can then invite staff from the panel.
- **Health:** `GET /api/health` (Bearer `OPS_HEALTH_TOKEN`, >= 24 characters and no placeholder) returns app/Dashild version, DB status/latency, latest migration and count (on a clean 1.0 install: `20261228120000_bookingcore_1_0_baseline` and count `1`), outbox (`pending/failed/deadLetter`), scheduler mode and latest recorded activity (`RetentionRun` and last outbox attempt). `200` with `status: ok|degraded` (`degraded` on failed/DLQ); `503` if DB/schema fail; `404` without a valid token or without `OPS_HEALTH_TOKEN` (fail-closed). `no-store` headers. `pnpm ops:health --strict` fails on `degraded`; a short token is reported as `degraded`, a placeholder as an error.
- **Email:** validate real delivery of verification/password reset and a test booking in staging before opening traffic. Check SPF/DKIM/DMARC. Resend/SMTP are not restored by `pg_restore` and already-sent email cannot be recalled.
- **Initial backup:** set `BACKUP_DIR` (and `BACKUP_ENCRYPTION_KEY` if copies leave the server) and run `pnpm ops:backup`; copy dump + `.sha256` offsite. On Neon also keep a branch/PITR. `ops:upgrade` requires a verified backup before migrating, but it is no substitute for a restore drill. Restore uses `pg_restore --single-transaction` (B3 resolved) and is **fail-closed** with PostgreSQL version alignment (Block A): it fails closed when the major version of `pg_restore` differs from the server (`pg_client_server_mismatch`) or cannot be determined (`pg_version_check_failed`); align PG16 client/server with PG16 (a PG18 dump with `transaction_timeout` is not restorable on PG16 with `--single-transaction`). It verifies `<backup>.sha256` if present (mismatch/malformed aborts; missing warns `backup_checksum_missing`), `--dry-run` does not create the database or decrypt to disk, the active-database guard compares `DATABASE_URL` **and** `DIRECT_URL`, and after restoring it runs migrations if needed, privacy-restore and single-model `db:verify`. Local restore drill reference (not staging): backup internal 1.986 s / wall 2.852 s, restore wall 11.272 s, `db:verify` 845 ms, temporary databases removed. Procedure and limits in [upgrade.md](upgrade.md) and [ops-cli.md](ops-cli.md).
- **Inventory:** copy `docs/installations-inventory.example.json` to an operations inventory (no secrets, only `connectionRef`/`schedulerSecretRef` references) and validate with `pnpm ops:inventory <file>`. The validator rejects secret-like keys (`pass`, `credential`, `auth`/tokens, `encryptionKey`, `signingKey`, etc.) and allows legitimate auth metadata such as `authMethod` or `authUrl`.
- **Portability:** `pnpm business:export --out <dir>` writes `0700` directories and `0600` files (PII; it does not encrypt by itself) and `pnpm business:import` rejects packages exceeding the limits (5 MiB manifest, 200 MiB NDJSON/entity, 2 MiB/line, 500,000 records/entity, 1 GiB total media, 2 MiB/file, 10,000 items) before writing. See [upgrade.md](upgrade.md#portabilidad-exportación-e-importación).
- **H5 administration (implemented and verified):** the single baseline `20261228120000_bookingcore_1_0_baseline` includes the consolidated H5 schema: `User.dashboardPreferences` (nullable JSONB) and `report.view`/`report.export`/`report.financial` permissions for built-in roles (owner all three, reception view/export, staff view; canonical catalog is also merged in code). The former H5 migrations `20261227110000`/`20261227110100` are not applied separately. `/dashboard/calendar` (day/week/month/agenda/resource views + timeline), dashboard widgets/filters/preferences and header bell, `/dashboard/reports` and `/api/reports/export` (CSV/PDF) are available. H5 verification (historical, alpha.28): E2E `h5.spec.ts` 5/5, E2E Norte 48/1 skipped and Centro 17/1 skipped; `BC-A11Y-01` with explicit limit (screen-reader/WebKit host pending).
- **Template assets:** Norte Barbería and Centro de estética use own illustrations declared by BookingCore (no Unsplash stock in the Norte repo); formal authorship/assignment confirmation by Daljomar and legal validation remain pending. See [asset-provenance.md](asset-provenance.md) and [legal-open-items.md](legal-open-items.md).

### 6. Template selection

- Registered templates: **`norte-barberia`** (default; barbershop, own SVG/WebP/JPG illustrations declared by BookingCore, no Unsplash stock in repo; formal authorship/assignment confirmation pending) and **`centro-estetica`** (beauty salon; declared own assets, shared resources and group sessions; formal authorship/assignment confirmation pending).
- Server resolution: `TEMPLATE_SLUG` if valid → `BusinessSettings.templateSlug` if present in DB → `norte-barberia`.
- The single baseline `20261228120000_bookingcore_1_0_baseline` includes `BusinessSettings.templateSlug` with default `'norte-barberia'` and slug CHECK (the former `20261227100000_h6_template_slug` migration is consolidated and not applied separately). Canonical demo seeds update that field to the chosen template.
- **New install:** set `TEMPLATE_SLUG=centro-estetica` (or `norte-barberia`) in the environment and run the matching bootstrap/seed. Without `TEMPLATE_SLUG`, the DB value takes over after initial configuration.
- **Existing install (from the 1.0 baseline):** switching templates is **not automatic**. Business copy, services, staff, schedules, resources and assets live in the DB; update `BusinessSettings.templateSlug` through an explicit operation or migration coordinated with that installation's seed/migration. Landing, layout, theme, default assets, SEO and copy of the new template apply once the selection is set. A `TEMPLATE_SLUG` mismatching the DB is reported as `template_env_mismatch` in bootstrap/doctor.
- Contract and how to add templates: [src/templates/README.md](../src/templates/README.md).

### 7. Demo mode

The public demo is for **dedicated demo databases**, never production with real data.

1. Create a dedicated PostgreSQL database/branch for the demo (separate Neon branch or project). Back up before converting an existing database: `demo:reset` truncates all business and auth tables.
2. Configure: `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` (12–128), `DEMO_ALLOWED_DB_HOSTS` with pooled/direct hosts for that database (comma-separated), `DEMO_ALLOWED_DB_NAMES` with exact database name(s) (comma-separated), `DATABASE_URL`/`DIRECT_URL` pointing to it and optionally `DEMO_TEMPLATE_SLUG=norte-barberia|centro-estetica` (default `norte-barberia`; unknown slug fails closed).
3. Run initial seed with all guards (the three scripts fail closed if `DEMO_MODE=true` or host **and** database name do not match):
   ```sh
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" \
     DEMO_SEED=true DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:seed
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" \
     DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:reset
   # Optional cleanup (only removes templates with demo markers proven in BusinessSettings)
   DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" \
     DEMO_CLEANUP=true pnpm demo:cleanup -- --template centro-estetica
   ```
   `demo:seed` requires `DEMO_SEED=true`, `DEMO_MODE=true`, `DEMO_ALLOWED_DB_HOSTS` and `DEMO_ALLOWED_DB_NAMES`; `demo:cleanup` requires `DEMO_CLEANUP=true`, `DEMO_MODE=true` and both allowlists; `demo:reset` requires `DEMO_MODE=true`, valid demo credentials and both allowlists (and revalidates in the domain). With `DEMO_MODE=true` and missing/invalid demo credentials, `demoStaffChangeError` blocks any staff change in the panel fail-closed. Canonical Norte/Centro seeds and the demo reset on the single model are covered by local integration; real demo E2E remains pending.
4. On Netlify, the `demo-reset` Scheduled Function (`0 */6 * * *`) runs the reset every 6 hours only when `DEMO_MODE=true` and host validation passes. It recreates the demo owner account with an inactive staff profile and seeds the selected template with dates relative to now. There is no public reset endpoint.
5. Behaviour: `/login` shows public demo credentials; persistent demo notice with next reset; real emails suppressed; demo account email/role/status/password cannot be changed and admins cannot be created/promoted; per-IP write/upload limits; `noindex` (`robots`, `sitemap`, headers/meta); theme/logo reset with the demo. `demo:cleanup` selects templates via `--template` (priority), `DEMO_TEMPLATE_SLUG` or both if unset; it **only removes a template when `BusinessSettings` proves the slug and at least 2 fictional markers**, and skips templates without markers.
6. To disable the demo, remove `DEMO_MODE`/credentials/`DEMO_ALLOWED_DB_HOSTS` from the environment and never deploy that configuration against client databases. See [deployment.md](deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático).

### 8. Post-install checklist

- [ ] `pnpm ops:doctor` (or `--ops-env-file`) returns `0`.
- [ ] `pnpm ops:version` shows `1.0.0-dev.1`, Dashild `0.1.0` (or the current integrated version) and **the applied migrations**: `20261228120000_bookingcore_1_0_baseline` and `20261229120000_block_b_resource_visibility`.
- [ ] `pnpm db:verify` returns `ok:true`, `issues:[]` and `warnings:[]`.
- [ ] `GET /` and `GET /reservar` respond; `/api/health` returns `200` with Bearer and `404` without token.
- [ ] `pnpm ops:health --strict` is green.
- [ ] Owner login and a test booking (guest and, if applicable, registered) work; test email arrives (Resend or real SMTP validated in staging).
- [ ] Scheduler active (`netlify` or `external` timer) with no failed/DLQ outbox; retention in `dry_run` unless explicitly decided otherwise.
- [ ] Logical backup executed with checksum and offsite copy; restore tested on an isolated database where possible (`--dry-run` first; verifies `.sha256` if present).
- [ ] No known placeholders (`cambia_*`, `REPLACE_ME`, `changeme`) left in secrets and `OPS_HEALTH_TOKEN` >= 24 characters; `ops:doctor` has no errors.
- [ ] `TEMPLATE_SLUG`/`BusinessSettings.templateSlug` matches the intended template.
- [ ] `DEMO_MODE` disabled in real production; in demo mode host and database name are isolated (`DEMO_ALLOWED_DB_HOSTS` + `DEMO_ALLOWED_DB_NAMES`), public credentials are valid and `demo:seed`/`demo:cleanup` run with `DEMO_MODE=true` + isolation.
- [ ] Legal/DJ review pending: `LICENSE-DRAFT.md` is not definitive; ES/EN legal texts, retention, DPA and commercialisation require validation before publishing (`BC-LIC-01`/`BC-REL-01`).

### Known limits

- **Docker real validated locally with Docker+PostgreSQL 16 (not staging, historical alpha.28 evidence with the previous 28-migration schema)** (detail in section 4); the single baseline, bootstrap and fail-closed/PG16-aligned restore are implemented and tested in local integration (`143/143`), but real clean-install/restore/rollback validation in Netlify/Neon/VPS production staging remains pending; staging RPO/RTO are not measured (`BC-OPS-01`/`BC-TEST-01`); the local restore drill measurement is a reference only, not equivalent to staging.
- SMTP validated locally against an ephemeral TCP server (`tests/unit/smtp-provider.test.ts`); real external SMTP provider pending. Physical authenticator test pending; `publicBookingMode` keeps legacy compatibility.
- `--skip-build`, `--skip-migrate`, `--skip-verify` and `--skip-privacy-reapply` are diagnostic/operational hatches and must be justified.
- No DRM or activation: licence/maintenance expiry does not block installation, data or export (see [commercial-policy.md](commercial-policy.md)).
- H5 implemented and verified historically (`BC-CAL-01`/`BC-DASH-01`/`BC-REP-01`; E2E `h5.spec.ts` 5/5; E2E Norte 48/1 skipped and Centro 17/1 skipped — historical evidence 2026-12-27 with alpha.28; previous Norte/Centro builds exit 0; `BC-A11Y-01` with explicit screen-reader/WebKit host limit); current integration is Dashild `0.1.0-rc.1` (`panel-a11y.tsx` removed, `panel-a11y.css` only `:focus-visible`/CalendarKit). **Block A (2026-12-28, branch `feature/block-a-model-unique`, integrated in `develop`):** integration **143/143** in one pass with aligned PG16, `db:verify` `ok:true`/`issues:[]`/`warnings:[]`, typecheck/lint/release:verify/dashild doctor green, and Sergio's independent final review **fit with no P0 blockers or regressions** (findings P1-1 and P2-1…P2-4 corrected with regression tests); unit **256/256** and Norte/Centro builds **exit 0**, and real E2E executed (51 passed, 2 skipped demo, 0 failed). `BC-CIERRE-B…E` blocks in progress; independent H7 work started and full H7 pending (Alex meeting pending); this guide does not declare release 1.0 published. The single baseline and fail-closed restore are implemented and tested in local integration; real clean-install/restore/rollback validation in staging remains pending. `BC-LIC-01` pending legal/DJ and formal authorship/assignment confirmation for own assets (Norte no longer uses Unsplash).
