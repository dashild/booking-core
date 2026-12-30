# BookingCore

**Idioma / Language:** [Español](#español) · [English](#english)

> **Estado de versión:** `1.0.0-dev.1` en desarrollo (`package.json` actualizado en la fase 1 del bloque A, 2026-12-28). **Auditoría externa 1.1 (2026-12-28): H1–H6 no se declaran cerrados**; 18 tareas originales reabiertas y plan de cierre funcional por bloques BC-CIERRE-A…E **en ejecución**; trabajo independiente de H7 iniciado y **H7 completo pendiente** (ver [TODO.md](TODO.md) y [docs/roadmap.md](docs/roadmap.md)). **Bloque A ejecutado el 2026-12-28 en la rama temporal `feature/block-a-model-unique` (integrada en `develop`):** línea base única limpia `prisma/migrations/20261228120000_bookingcore_1_0_baseline` (28 migraciones históricas eliminadas; sin columnas/triggers legacy; 4 roles/103 permisos) y modelo único; seeds canónicos y reset demo en integración verde; portabilidad `business-export`/`privacy-export` v2; `db:verify` reescrito. Evidencia ejecutada: `pnpm typecheck` OK; `pnpm lint` 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`); `pnpm test:integration` **143/143** con PG16 alineado en una pasada; `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm release:verify` OK; `pnpm db:verify` `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`. **Verificación final:** unit **256/256**; builds Norte/Centro **exit 0**. **Revisión final independiente de Sergio:** **apto sin bloqueantes P0 ni regresiones de autorización/ownership/MFA/step-up/scope**; P1-1 preexistente (residuos de passkeys/recuperación en anonimización: borrado/detección en `privacy.ts`/`scripts/privacy-restore.ts` y `userId` en `AnonymizationRecord.scope`) y P2-1…P2-4 (`interruptionReason` en allowlist de auditoría, guarda demo en updates parciales, `staff.view_contact` en escritura de contacto Staff, `publiclyBookable` en reservas online) corregidos con pruebas de regresión dirigidas en verde. **E2E real ejecutado:** 51 passed, 2 skipped demo, 0 failed. **Pendiente del bloque A:** validación real en staging; staging y las revisiones legales y de licencias siguen pendientes. No hay tag ni release 1.0. Decisión de dirección: sin compatibilidad ni migración desde la demo histórica `v0.1.0` (tag intacto; reinstalación limpia autorizada); modelo único como fuente de verdad; demo 1.0 sobre PostgreSQL nuevo. Evidencia técnica histórica (commits `b98ba35`/`d8d7fa4`, 2026-12-27, con Dashild `0.1.0-alpha.28`, esquema previo) verificada con Docker local (no staging). **Dashild `0.1.0` estable integrado** (canal `latest`, tag `v0.1.0` sobre `812e249`; correspondencia funcional verificada con RC.3: sin cambios de código, API pública, esquema ni migraciones, solo versión/changelog/docs; puerta de hidratación nativa en formularios Dashild y plantillas auth generadas, extendida a los formularios propios de autenticación de BookingCore; `dashild doctor` 0/0 en 6 recursos y `diagnostics: []`; RC.3/RC.2 conservadas como historial). **Dependencia Dashild `0.1.0` estable para comercializar BookingCore 1.0: cumplida el 2026-12-29**; restan otros gates H7, staging/legal y aprobación comercial Mejoras de panel: visor de auditoría compacto con detalle Antes/Después y plantillas/recordatorios/preferencias de notificación en Configuración → Notificaciones. No hay tag ni release 1.0 publicada.

## Español

BookingCore es un **motor genérico de reservas, contratación de servicios, ocupación de recursos y gestión de capacidad**, con **plantillas sectoriales reutilizables** y una **instalación independiente por negocio** (sin multitenancy/multisede en 1.0). Está construido con **Next.js 16, Prisma 7, Better Auth, Dashild `0.1.0` estable integrado y PostgreSQL 16+ con `btree_gist`**. Incluye web pública de reservas, área de cliente, panel administrativo, comunicaciones email/in-app, privacidad/auditoría, internacionalización ES/EN y dos plantillas iniciales: **Norte Barbería** y **Centro de estética**.

Alcance congelado de 1.0: [docs/scope-1.0.md](docs/scope-1.0.md). Fuera de 1.0: pagos, WhatsApp/SMS, API pública/webhooks, sincronización bidireccional de calendarios, widget incrustable, marketing/fidelización, multitenancy/multisede, servidor de activación/DRM.

### Requisitos

- **Node.js >= 22** y **pnpm 12** (el proyecto fija `pnpm@12.29.0`).
- **PostgreSQL 16+** con la extensión `btree_gist` (Lerd la provee en local; en producción vale Neon u otro PostgreSQL gestionado o local).
- `pg_dump` y `pg_restore` compatibles con el servidor para `ops:backup`/`ops:restore`.
- Opcional: Docker/Compose para VPS; el repo incluye `Dockerfile`, `docker-compose.yml`, `deploy/env.production.example` y unidades systemd.
- Herramientas del repo: `porto doctor`, `porto install --js --locked` para dependencias; en su defecto `pnpm install --frozen-lockfile`.

### Instalación y despliegue

- **Guía de instalación limpia 1.0 (ES/EN):** [docs/installation.md](docs/installation.md).
- **Netlify/Neon y portabilidad:** [docs/deployment.md](docs/deployment.md).
- **CLI operativa y runbooks Netlify/Docker/VPS:** [docs/ops-cli.md](docs/ops-cli.md).
- **Desarrollo local:**

```sh
porto detect
porto doctor
porto install --js --locked
cp .env.example .env.development.local
# Configura DATABASE_URL, BETTER_AUTH_SECRET (>=32), BETTER_AUTH_URL y, si aplica, correo.
pnpm db:deploy          # aplica la línea base y las migraciones posteriores de la revisión
pnpm owner:create        # lee OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD (12–128) del entorno
pnpm db:verify           # guardas antilegacy, constraints/índices/triggers/semillas e invariantes
pnpm ops:doctor
pnpm dev
```

> **Bloque A:** la base se crea desde cero con la línea base y las migraciones posteriores de la revisión; no hay `db push` ni migración/upgrade desde `v0.1.0` (reinstalación limpia autorizada). Para validar antes de desplegar: `pnpm db:verify`.

- **Bootstrap operativo** (recomendado en instalaciones limpias; lee variables del proceso, no asume `.env.development.local`):

```sh
pnpm ops:bootstrap --ops-env-file /ruta/prod.env
# La primera vez con OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD para crear el propietario.
pnpm ops:doctor --ops-env-file /ruta/prod.env
```

- **Netlify:** sitio conectado al repo + PostgreSQL con `sslmode=require`; variables de producción (`DATABASE_URL` pooled, `DIRECT_URL` directa, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, correo Resend o SMTP, `SCHEDULER_MODE=netlify`, `RETENTION_SCHEDULER_MODE`, `TRUST_PROXY=netlify`, `OPS_HEALTH_TOKEN`, `TEMPLATE_SLUG` si aplica). El build no ejecuta migraciones: ejecuta `pnpm ops:bootstrap`/`ops:upgrade --skip-build` desde una máquina de operaciones y después despliega. No guardes `OWNER_*` de forma permanente.
- **Docker/VPS:** copia el repo a `/opt/booking-core`, crea `/etc/booking-core/booking-core.env` desde `deploy/env.production.example` (permisos `0600`), configura TLS en el reverse proxy y `TRUSTED_PROXY_IPS`, levanta `docker compose --env-file /etc/booking-core/booking-core.env up -d --build`, instala las unidades de `deploy/systemd/` (`booking-core.service` y, con `SCHEDULER_MODE=external`, `booking-core-scheduler.timer`) y ejecuta `ops:bootstrap`, `owner:create` (primera vez) y `ops:doctor` dentro del contenedor. Los `MediaAsset` viven en PostgreSQL; no hay volumen de media.

Detalle completo, variables y verificación: [docs/installation.md](docs/installation.md) y [docs/ops-cli.md](docs/ops-cli.md).

### Plantilla activa y plantillas

`TEMPLATE_SLUG` (o, si no está definido, `BusinessSettings.templateSlug`; por defecto `norte-barberia`) selecciona la plantilla activa. Valores válidos actuales: `norte-barberia` y `centro-estetica` (esta última con recursos compartidos y sesiones grupales declarados). La prioridad es `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia`.

- En una instalación existente, cambiar de plantilla **no es automático**: los textos, servicios, personal, horarios y assets de negocio viven en BD; actualiza `BusinessSettings.templateSlug` mediante una operación o migración explícita coordinada con el seed/migración.
- Assets: Norte Barbería y Centro de estética usan ilustraciones propias declaradas por BookingCore (Norte sin stock Unsplash en el repo; `credit` apunta a `/creditos`). La confirmación formal de autoría/cesión por Daljomar y la revisión legal siguen pendientes (`BC-LIC-01`). Ver [docs/asset-provenance.md](docs/asset-provenance.md).
- Contrato, selección y cómo añadir plantillas: [src/templates/README.md](src/templates/README.md) y [ADR-003](docs/adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md).

### H5 administración (implementado y verificado)

- **Calendario (`/dashboard/calendar`):** vistas día/semana/mes/agenda/recurso y timeline de profesionales/recursos con CalendarKit; filtros (profesional, recurso, servicio, categoría, estado, tipo, sesiones); eventos de reservas/items, sesiones, allocations, ausencias, bloqueos, cierres, resource blocks, excepciones y conflictos/capacidad; reprogramar/mover, redimensionar y cambiar profesional/recurso mediante casos de uso transaccionales con locks, auditoría, outbox y rollback visual; alternativa de lista + diálogo accesible sin drag; i18n ES/EN. Ver [docs/user-guide.md](docs/user-guide.md).
- **Dashboard (`/dashboard`):** widgets por rol/permisos, filtros `period`/`compare`, métricas sin doble conteo (reservas/estados, servicios, cancelaciones/no-show, clientes, ocupación, recursos shared/exclusivos, sesiones/plazas, ranking), importes previsto/realizado/cobros `—`, preferencias persistentes `User.dashboardPreferences` y campana de notificaciones en el header.
- **Informes (`/dashboard/reports` + `/api/reports/export`):** informes overview/staff/resources/sessions/catalog/financial con filtros, periodo y comparación; CSV seguro y PDF con `pdf-lib` MIT + Lato OFL; permisos `report.view`/`report.export`/`report.financial`; export no-store con errores saneados y auditoría `report.viewed`/`report.exported` sin PII.
- **Migraciones H5:** `20261227110000_h5_dashboard_preferences` y `20261227110100_h5_report_permissions` (expand compatibles; se aplican con `db:deploy`/`ops:bootstrap`/`ops:upgrade`).
- **Verificación H5 (evidencia histórica: commits `b98ba35` y `d8d7fa4` (2026-12-27), sin tags ni release, con Dashild `0.1.0-alpha.28`):** unit 245/245; integración **134/134, 0 fallos en una pasada** (`/tmp/a28-integration.log`); E2E Norte 48 passed/1 skipped (demo)/0 failed en 6.1 min y Centro 17 passed/1 skipped/0 failed en 2.2 min; E2E H5 `tests/e2e/h5.spec.ts` 5/5 (calendario, dashboard, 6 informes+CSV/PDF+permisos+401/403/400+scope+móvil); builds Norte y Centro exit 0 (`/tmp/a28-build-norte.log`, `/tmp/a28-build-centro.log`). `BC-A11Y-01` implementado con límite explícito (axe/teclado/foco/móvil/`prefers-reduced-motion`; pendiente prueba manual con lector de pantalla y WebKit en host, limitación conocida del host; WebKit CI ubuntu). El drag/resize nativo de CalendarKit en escritorio no se automatizó por fiabilidad; se cubre por diálogo accesible y casos de uso/dominio, no es fallo de producto. **Docker real validado localmente con Docker+PostgreSQL 16 (no staging)** (`Dockerfile` con `openssl`/`ca-certificates` para schema-engine OpenSSL 3.0); la integración vigente es Dashild `0.1.0` estable (canal `latest`, tag `v0.1.0` sobre `812e249`; funcionalmente idéntico a RC.3, sin cambios de API/esquema/migraciones; `dashild doctor` 0/0 en 6 recursos y `diagnostics: []`; dependencia estable para 1.0 cumplida); la evidencia vigente del bloque A más la actualización beta.1 es integración 143/143 en una pasada con PG16 alineado, `db:verify`/`release:verify` ok y typecheck/lint/doctor verdes, con unit **256/256**, E2E real (51 passed, 2 skipped demo, 0 failed) y builds Norte/Centro **exit 0**, y revisión de Sergio **apto sin bloqueantes P0 ni regresiones** (P1-1 y P2-1…P2-4 corregidos con pruebas de regresión); H5 no se declara cerrado comercialmente.

### Demo y datos de prueba

La demo pública es opt-in (`DEMO_MODE=true`) y **nunca debe apuntar a una base con datos reales**. `demo:seed`, `demo:cleanup` y `demo:reset` exigen `DEMO_MODE=true`, `DEMO_ALLOWED_DB_HOSTS` y `DEMO_ALLOWED_DB_NAMES` con coincidencia **exacta** de host y nombre de base dedicada (fail-closed si faltan o no coinciden; el hostname solo no basta), además de su variable propia (`DEMO_SEED=true` o `DEMO_CLEANUP=true`). Credenciales públicas: `DEMO_ADMIN_EMAIL` y `DEMO_ADMIN_PASSWORD` (12–128); si `DEMO_MODE=true` pero faltan o son inválidas, `demoStaffChangeError` bloquea cualquier cambio de personal en el panel.

```sh
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" DEMO_SEED=true pnpm demo:seed
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" DEMO_SEED=true DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:seed
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" DEMO_CLEANUP=true pnpm demo:cleanup
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" DEMO_CLEANUP=true pnpm demo:cleanup -- --template centro-estetica
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host-demo>" DEMO_ALLOWED_DB_NAMES="<base-demo>" DEMO_TEMPLATE_SLUG=norte-barberia pnpm demo:reset
```

`DEMO_TEMPLATE_SLUG` acepta `norte-barberia` (por defecto) o `centro-estetica`; un valor desconocido se rechaza. `demo:cleanup` elige plantilla por `--template` (prioridad), `DEMO_TEMPLATE_SLUG` o, sin variable, ambas de forma segura; **solo limpia una plantilla si `BusinessSettings` acredita sus marcadores demo** (slug correcto y al menos 2 datos ficticios del seed) y omite las que no los acreditan. `demo:reset` revalida `DEMO_MODE=true`/aislamiento/credenciales, vacía y repuebla la demo en una transacción (cuentas, reservas, medios y configuración), recrea la cuenta administradora compartida y aplica la plantilla elegida. La Scheduled Function `netlify/functions/demo-reset.mts` lo ejecuta cada 6 horas si `DEMO_MODE=true`; suprime correos reales, bloquea cambios sensibles de la cuenta demo, limita escrituras/subidas y aplica `noindex`. Ver [docs/deployment.md](docs/deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático).

### Scripts operativos (`ops:*`)

| Script | Uso |
| --- | --- |
| `pnpm ops:bootstrap` | Valida entorno, ejecuta migraciones, `db:verify`, crea owner si faltan datos y valida plantilla/almacén. Idempotente. |
| `pnpm ops:doctor` | Diagnóstico read-only JSON/humano (entorno, BD, migraciones, email, scheduler, plantilla, outbox/DLQ). |
| `pnpm ops:upgrade` | Preflight + backup obligatorio verificado + migraciones + build/smoke; `--dry-run` y `--skip-build`; devuelve instrucciones de rollback si falla. |
| `pnpm ops:backup` | `pg_dump --format=custom` con checksum SHA-256 y cifrado AES-256-GCM opcional (`BACKUP_ENCRYPTION_KEY`). |
| `pnpm ops:restore` | Restore con destino explícito (`RESTORE_DATABASE_URL`/`--target-url`), `--yes --confirm <base>`, reaplicación de privacidad y `db:verify`. `--dry-run` valida archivo/checksum/plan sin crear BD ni descifrar a disco; guard de base activa compara `DATABASE_URL` y `DIRECT_URL` (`--replace-active` si coincide con cualquiera). |
| `pnpm ops:version` | Versión de app/Dashild/paquetes y migraciones locales/aplicadas. |
| `pnpm ops:health` | Health CLI local y HTTP opcional contra `/api/health`; `--strict` para fallar si `degraded`. |
| `pnpm ops:inventory` | Valida el JSON de inventario de instalaciones (`docs/installations-inventory.example.json`) sin secretos. |

Los comandos `ops:*` leen variables del entorno del proceso; para cargar un archivo concreto usa `--ops-env-file <ruta>` (no se asume `.env.development.local`). La CLI redacta secretos en salidas y errores. La validación de CLI (`ops:doctor`/`ops:bootstrap`/`ops:health`) exige `OPS_HEALTH_TOKEN` **>= 24 caracteres** (corto = aviso/degraded; placeholder conocido como `cambia_*`, `REPLACE_ME` o `changeme` = error y bloquea `ops:bootstrap`); el endpoint `/api/health` sigue fallando cerrado con 404 sin token válido. Detalle de flags, validaciones y códigos de salida: [docs/ops-cli.md](docs/ops-cli.md).

**Healthcheck HTTP:** `GET /api/health` exige `Authorization: Bearer <OPS_HEALTH_TOKEN>`. Sin `OPS_HEALTH_TOKEN`, con token ausente o incorrecto responde **404** (no revela el endpoint). Con token devuelve versión, estado/latencia de BD, última migración, contadores de outbox/DLQ y actividad de scheduler, sin PII ni secretos (`Cache-Control: no-store`); `200` con `status: ok|degraded` y `503` si BD/esquema fallan.

### Backup, restauración y actualización

- Antes de migrar o actualizar, haz **backup obligatorio**: `ops:upgrade` lo crea y verifica (`pg_restore --list`), pero `listVerified` no equivale a restore probado. En Neon acompaña con rama/PITR; en VPS copia las copias cifradas fuera del servidor (`BACKUP_DIR`, p. ej. `/backups`).
- **Restore:** valida en base aislada (`RESTORE_DATABASE_URL` + `--create-db --yes --confirm <base>`), después ejecuta privacidad y verificación. Ejecuta `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` (B3 resuelto; alinear cliente/servidor PG16/PG18). `--dry-run` no crea la base destino, no conecta ni descifra a disco: valida checksum, cabecera/A-GCM si está cifrado y devuelve el plan/avisos. Si existe `<backup>.sha256` se verifica (mismatch o malformado abortan; si falta se avisa `backup_checksum_missing`). En backups cifrados el checksum se calcula sobre el archivo cifrado y GCM autentica. La tolerancia de errores de `pg_restore` es estricta: solo `transaction_timeout` exacto y `does not exist, skipping` en la forma acotada; cualquier otro error aborta. Un restore sobre la base activa (coincide con `DATABASE_URL` **o** `DIRECT_URL`) exige ventana autorizada, tráfico/workers pausados y `--replace-active`. Los backups anteriores a anonimizaciones/redacciones necesitan el runbook [docs/operations-privacy-restore.md](docs/operations-privacy-restore.md). Restore drill local de referencia (no staging): backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms; RPO/RTO de staging pendientes.
- **Actualización y rollback:** procedimiento completo ES/EN en [docs/upgrade.md](docs/upgrade.md). **Línea base única (bloque A):** la instalación parte de `20261228120000_bookingcore_1_0_baseline` y aplica las migraciones posteriores de la revisión elegida en `prisma/migrations/`; no existe upgrade/migración soportada desde `v0.1.0` ni desde el esquema pre-1.0 (reinstalación limpia autorizada); desde 1.0 las actualizaciones serán migraciones controladas con backup obligatorio. Nunca edites core/plantilla en la instalación: las personalizaciones viven en BD (`BusinessSettings`, `MediaAsset`, campos/plantillas configurables) y el despliegue sustituye el código. Rollback de aplicación primero (Netlify deploy anterior / tag Docker anterior); restore de BD solo si es necesario y con validación previa; `ops:restore` es fail-closed y alinea la versión mayor de PostgreSQL. **Docker real validado localmente con Docker+PostgreSQL 16 (no staging, esquema previo)**; RPO/RTO reales y staging Netlify/Neon/VPS productivo siguen pendientes de ensayo (`BC-OPS-01`/`BC-TEST-01`).

### Exportación e importación de datos del negocio

La portabilidad no depende de licencia o mantenimiento activos y no incluye secretos, cuentas de autenticación ni tokens:

```sh
# Exportar a un directorio nuevo o vacío
pnpm business:export --out /ruta/paquete-negocio [--actor <userId>]

# Validar sin escribir
pnpm business:import --in /ruta/paquete-negocio --dry-run

# Importar en base vacía (o --replace con --yes/OPS_CONFIRM=1 en transacción)
pnpm business:import --in /ruta/paquete-negocio --yes
pnpm business:import --in /ruta/paquete-negocio --replace --yes
```

El paquete contiene `manifest.json` versionado con checksums, `entities/*.ndjson` (datos de negocio, configuración, catálogo, recursos, sesiones, series, consentimientos, plantillas, etc.) y `media/*.bin` (bytes de `MediaAsset`). **Formato vigente: v2 (bloque A)**; la importación rechaza `formatVersion: 1` y referencias legacy `StaffServiceLegacyLink`/`_ServiceToStaff`, y valida invariantes semánticas del modelo único. Quedan excluidas las cuentas/auth (`User`, sesiones, tokens, credenciales), outbox/notificaciones internas, rate limits, `Hold` (exclusión documentada), ledger de privacidad/auditoría y campos prohibidos (secrets/tokens/userIds); `privacy-export` también es v2. La exportación escribe **directorios `0700` y ficheros `0600`** (respetando umask) porque el paquete contiene PII; **no cifra** el contenido por sí sola: protege el directorio/transporte con cifrado externo. La importación aplica límites duros: manifiesto <= **5 MiB**, NDJSON por entidad <= **200 MiB**, línea <= **2 MiB**, <= **500.000 registros/entidad**, media total <= **1 GiB**, <= **2 MiB/fichero** y <= **10.000 elementos**; se comprueban antes de leer cuando hay `stat` y se revalidan en memoria, rechazando el paquete **sin escribir** si se superan. Además es transaccional, valida manifiesto/checksums/referencias/campos prohibidos y audita `business.exported`/`business.imported`; `Customer`/`Staff` quedan sin `userId` y las cuentas web se recrean o invitan después. Detalle de uso y restauración en [docs/upgrade.md](docs/upgrade.md#portabilidad-exportación-e-importación).

### Licencias y cumplimiento

- **`LICENSE-DRAFT.md`** es un **borrador no vinculante** de licencia/EULA propietaria para revisión de Daljomar y validación jurídica externa; **no concede derechos** ni debe invocarse contractualmente hasta su aprobación. BookingCore no es open source salvo decisión expresa del titular.
- **Política comercial (borrador ES/EN):** [docs/commercial-policy.md](docs/commercial-policy.md). Resumen: cobro único por instalación y personalización + mantenimiento opcional, sin renovación anual obligatoria ni DRM/servidor de activación; hosting/dominio aparte; la expiración no bloquea instalación, acceso ni exportación de datos; instalaciones gestionadas inicialmente y futura edición licenciada para terceros.
- **`THIRD_PARTY_NOTICES.md`**, `docs/licenses-inventory.{json,md}` (850 paquetes: 467 runtime/383 dev; 7 hallazgos `review`, 0 blocked/unknown) y `licenses/` (textos completos MIT, ISC, Apache-2.0 y OFL-1.1 + `FONT-NOTICES.md`). Regenerar con `pnpm licenses:inventory`. Quedan pendientes revisión legal/DJ de avisos/textos, `LICENSE`/EULA definitivo y revisión de hallazgos LGPL (`@img/sharp-libvips-linux-x64`), CC-BY (`caniuse-lite`), MPL (`axe-core`/`@axe-core/playwright`/`lightningcss*`) y EPL (`elkjs`).
- **Procedencia de assets:** [docs/asset-provenance.md](docs/asset-provenance.md) y [docs/legal-open-items.md](docs/legal-open-items.md). Norte Barbería y Centro de estética usan ilustraciones/assets propios declarados por BookingCore; **ya no hay stock Unsplash en el repositorio**. La confirmación formal de autoría/cesión por Daljomar y la revisión legal siguen pendientes. No incluyas secretos, PII ni datos reales en demos, docs o releases.
- Entrega/estado de `BC-LIC-01`: pendiente de revisión legal/DJ, `LICENSE`/EULA definitivos y confirmación formal de autoría/cesión; ver [TODO.md](TODO.md).

### Documentación

- [Alcance BookingCore 1.0 (congelado)](docs/scope-1.0.md)
- [Dossier de auditoría H1–H6 (histórico; reunión previa a H7)](docs/audit-briefing-h1-h6.md)
- [Instalación 1.0 (ES/EN)](docs/installation.md)
- [Actualización, rollback y portabilidad (ES/EN)](docs/upgrade.md)
- [Guía de usuario (ES/EN)](docs/user-guide.md)
- [Política comercial (ES/EN)](docs/commercial-policy.md)
- [Changelog](CHANGELOG.md) y [Roadmap consolidado / TODO](TODO.md) / [Roadmap](docs/roadmap.md)
- [ADRs de auditoría](docs/adr/README.md)
- [Arquitectura](docs/architecture.md) · [Visión](docs/vision.md)
- [Seguridad y matriz de roles](docs/security.md) · [Autenticación](docs/authentication.md)
- [Operaciones: CLI, backups, monitorización y créditos](docs/operations.md) · [CLI operativa 1.0 y runbooks](docs/ops-cli.md) · [Restore con privacidad](docs/operations-privacy-restore.md)
- [Despliegue Netlify/Neon y portabilidad Docker](docs/deployment.md)
- [Calidad y pruebas](docs/quality.md) · [Procedencia de assets](docs/asset-provenance.md) · [Cuestiones legales abiertas](docs/legal-open-items.md) · [Inventario de licencias](docs/licenses-inventory.md)
- [Créditos y licencias de la demo](docs/demo-assets.md) · [Plantillas](src/templates/README.md) · [Glosario i18n](docs/i18n-glossary.md) · [Textos de licencias](licenses/README.md)
- [H4: clientes, privacidad, auth, notificaciones, CSV e i18n](docs/h4-clientes-privacidad-auth-notificaciones-csv-i18n.md)
- [Plan de trabajo (histórico, sustituido)](docs/plan-trabajo.md) · [Hallazgos de Dashild y Porto](docs/upstream-feedback.md)

### Comprobaciones

```sh
pnpm dashild doctor
pnpm lint
pnpm typecheck
pnpm test:unit              # Bun (256 pruebas, ~7 s)
pnpm test:integration       # Bun + PostgreSQL real (bases aisladas por worker)
pnpm test:quick             # unit + typecheck
pnpm test:all               # quick + integration + E2E
pnpm test:e2e               # wrapper: base E2E limpia, build y servidor gestionados
pnpm test:benchmark         # medición unit Node/Bun
pnpm test:coverage          # cobertura de unitarias
pnpm test:unit:node         # referencia Node/tsx
pnpm test:integration:node  # referencia Node/tsx
pnpm build
```

Los comandos de pruebas cargan el entorno automáticamente desde `TEST_ENV_FILE`, `.env.test.local`, `.env.test` o `.env.spike` (sin pisar variables exportadas, como en CI). Antes de tocar PostgreSQL comprueban que `DATABASE_URL`/`DIRECT_URL` apuntan a una base local de pruebas autorizada (`booking_core_testing*`) y rechazan producción. Los logs se guardan en `.test-logs/`. Para `PG_DUMP_BIN`/`PG_RESTORE_BIN` en hosts con cliente distinto al servidor, defínelos en el entorno de pruebas.

Para E2E basta con tener Playwright instalado (`pnpm exec playwright install chromium firefox webkit`): `pnpm test:e2e` prepara una base E2E limpia (`booking_core_testing_e2e_<run>`) con migración, owner y seed de la plantilla, reutiliza o construye el build de producción de Norte y arranca/para el servidor. Opciones: `E2E_TEMPLATE_SLUG=centro-estetica`, `E2E_SHARDS=2`, `E2E_SKIP_BUILD=1`, `E2E_KEEP_DB=1`, `E2E_REUSE_DB=1` (nombre estable `booking_core_testing_e2e`), `E2E_PORT=...`. El modo demo se mantiene con `pnpm test:e2e:demo` (servidor arrancado); `pnpm test:e2e:cross-browser` usa el mismo wrapper con base limpia, build y servidor gestionados (`E2E_SKIP_BUILD=1` reutiliza el build existente).

La suite incluye recursos, configuración, calendario, panel, área de cliente, notificaciones, accesibilidad con axe, cabeceras/SEO/PWA y humo en Firefox/WebKit. CI en `.github/workflows/ci.yml` (Actions por SHA, PostgreSQL por digest). **Estado de verificación (2026-12-28, bloque A, rama `feature/block-a-model-unique`):** `pnpm typecheck` OK; `pnpm lint` 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`); `pnpm test:integration` **143/143** en una pasada con PG16 alineado; `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm release:verify` OK; `pnpm db:verify` `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`. `pnpm test:unit` **256/256** y builds Norte/Centro **exit 0**; E2E real ejecutado (51 passed, 2 skipped demo, 0 failed); revisión final independiente de Sergio **apto sin bloqueantes P0 ni regresiones**, con P1-1 y P2-1…P2-4 corregidos con pruebas de regresión dirigidas en verde. La evidencia histórica de [docs/quality.md](docs/quality.md) del 2026-12-27 (Dashild `0.1.0-alpha.28`, esquema previo: unit 245/245, integración 134/134 en una pasada, E2E Norte 48/1 skipped y Centro 17/1 skipped, builds exit 0, Docker local no staging) se conserva como registro. La integración vigente es Dashild `0.1.0` estable (dependencia estable para 1.0 cumplida); los gates H7 y la validación en staging siguen pendientes.

---

## English

> **Development status:** `1.0.0-dev.1` (no tag or release). **Block A executed on 2026-12-28 on temporary branch `feature/block-a-model-unique` (integrated in `develop`):** single clean baseline `20261228120000_bookingcore_1_0_baseline` (28 historical migrations removed; no legacy columns/triggers; 4 roles/103 permissions), single model, canonical seeds, v2 portability and rewritten `db:verify`. Executed evidence: typecheck OK, lint 0 errors (1 pre-existing warning `.opencode/plugins/graphify.js`), integration **143/143** with aligned PG16 in one pass, `dashild doctor` 0/0 on 6 resources, `release:verify` OK, `db:verify` `ok:true`/`issues:[]`/`warnings:[]` on `booking_core_testing`; canonical seeds and demo reset green in integration. **Final verification:** unit **256/256**; Norte/Centro builds **exit 0**. **Sergio's independent final review:** **fit with no P0 blockers or regressions in authorisation/ownership/MFA/step-up/scope**; P1-1 pre-existing (passkey/recovery residuals in anonymisation: deletion/detection in `privacy.ts`/`scripts/privacy-restore.ts` and `userId` in `AnonymizationRecord.scope`) and P2-1…P2-4 (`interruptionReason` in audit allowlist, demo guard on partial updates, `staff.view_contact` on Staff contact write, `publiclyBookable` on online bookings) corrected with targeted regression tests green. **Real E2E executed:** 51 passed, 2 skipped demo, 0 failed. **Block A pending:** real staging validation; staging, legal and licence reviews pending; Dashild `0.1.0` stable was integrated on 2026-12-29. H1–H6 are not declared closed; `BC-CIERRE-B…E` in progress; full H7 pending. No 1.0 tag or release.

BookingCore is a **generic booking, service booking, resource occupancy and capacity management engine**, with **reusable sector templates** and **one independent installation per business** (no multitenancy/multi-site in 1.0). It is built with **Next.js 16, Prisma 7, Better Auth, Dashild `0.1.0` stable integrated and PostgreSQL 16+ with `btree_gist`**. It includes a public booking website, customer area, admin panel, email/in-app communications, privacy/audit, ES/EN internationalisation and two initial templates: **Norte Barbería** and **Centro de estética**.

Frozen 1.0 scope: [docs/scope-1.0.md](docs/scope-1.0.md). Out of 1.0: payments, WhatsApp/SMS, public API/webhooks, two-way calendar sync, embeddable widget, marketing/loyalty, multitenancy/multi-site and any licence activation/DRM server.

### Requirements

- **Node.js >= 22** and **pnpm 12** (the project pins `pnpm@12.29.0`).
- **PostgreSQL 16+** with the `btree_gist` extension (Lerd provides it locally; Neon or any managed/local PostgreSQL works in production).
- `pg_dump` and `pg_restore` compatible with the server for `ops:backup`/`ops:restore`.
- Optional: Docker/Compose for VPS; the repo ships `Dockerfile`, `docker-compose.yml`, `deploy/env.production.example` and systemd units.
- Repo tooling: `porto doctor`, `porto install --js --locked` for dependencies; otherwise `pnpm install --frozen-lockfile`.

### Installation and deployment

- **Clean 1.0 install guide (ES/EN):** [docs/installation.md](docs/installation.md).
- **Netlify/Neon and portability:** [docs/deployment.md](docs/deployment.md).
- **Ops CLI and Netlify/Docker/VPS runbooks:** [docs/ops-cli.md](docs/ops-cli.md).
- **Local development:**

```sh
porto detect
porto doctor
porto install --js --locked
cp .env.example .env.development.local
# Set DATABASE_URL, BETTER_AUTH_SECRET (>=32), BETTER_AUTH_URL and email if needed.
pnpm db:deploy          # applies the baseline and subsequent migrations in the selected revision
pnpm owner:create        # reads OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD (12–128) from the environment
pnpm db:verify           # anti-legacy guards, constraints/indexes/triggers/seeds and invariants
pnpm ops:doctor
pnpm dev
```

> **Block A:** the database is created from scratch from the baseline and subsequent migrations in the selected revision; there is no `db push` or migration/upgrade from `v0.1.0` (clean reinstall authorised). To validate before deploying, run `pnpm db:verify`.

- **Operational bootstrap** (recommended for clean installs; reads variables from the process and does not assume `.env.development.local`):

```sh
pnpm ops:bootstrap --ops-env-file /path/to/prod.env
# First run with OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD to create the owner.
pnpm ops:doctor --ops-env-file /path/to/prod.env
```

- **Netlify:** site connected to the repo + PostgreSQL with `sslmode=require`; production variables (`DATABASE_URL` pooled, `DIRECT_URL` direct, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, email via Resend or SMTP, `SCHEDULER_MODE=netlify`, `RETENTION_SCHEDULER_MODE`, `TRUST_PROXY=netlify`, `OPS_HEALTH_TOKEN`, `TEMPLATE_SLUG` if applicable). The build does not run migrations: run `pnpm ops:bootstrap`/`ops:upgrade --skip-build` from an operations machine, then deploy. Do not store `OWNER_*` permanently.
- **Docker/VPS:** copy the repo to `/opt/booking-core`, create `/etc/booking-core/booking-core.env` from `deploy/env.production.example` (mode `0600`), configure TLS at the reverse proxy and `TRUSTED_PROXY_IPS`, run `docker compose --env-file /etc/booking-core/booking-core.env up -d --build`, install the units in `deploy/systemd/` (`booking-core.service` and, with `SCHEDULER_MODE=external`, `booking-core-scheduler.timer`) and run `ops:bootstrap`, `owner:create` (first time) and `ops:doctor` inside the container. `MediaAsset` rows live in PostgreSQL; there is no media volume.

Full details, variables and verification: [docs/installation.md](docs/installation.md) and [docs/ops-cli.md](docs/ops-cli.md).

### Active template and templates

`TEMPLATE_SLUG` (or, if unset, `BusinessSettings.templateSlug`; default `norte-barberia`) selects the active template. Current valid values: `norte-barberia` and `centro-estetica` (the latter declares shared resources and group sessions). Precedence: `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia`.

- On an existing installation, switching templates is **not automatic**: business copy, services, staff, schedules and assets live in the database; update `BusinessSettings.templateSlug` through an explicit operation or migration coordinated with the installation seed/migration.
- Assets: Norte Barbería and Centro de estética use own illustrations declared by BookingCore (no Unsplash stock in the Norte repo; `credit` points to `/creditos`). Formal authorship/assignment confirmation by Daljomar and legal review remain pending (`BC-LIC-01`). See [docs/asset-provenance.md](docs/asset-provenance.md).
- Contract, selection and how to add templates: [src/templates/README.md](src/templates/README.md) and [ADR-003](docs/adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md).

### H5 administration (implemented and verified)

- **Calendar (`/dashboard/calendar`):** day/week/month/agenda/resource views and staff/resource timeline with CalendarKit; filters (staff, resource, service, category, status, type, sessions); booking/item, session, allocation, absence, block, closure, resource block, exception and conflict/capacity events; move/reschedule, resize and change staff/resource through transactional use cases with locks, audit, outbox and visual rollback; accessible list + dialog alternative without drag; ES/EN i18n. See [docs/user-guide.md](docs/user-guide.md).
- **Dashboard (`/dashboard`):** role/permission-aware widgets, `period`/`compare` filters, no-double-count metrics (bookings/statuses, services, cancellations/no-shows, customers, occupancy, shared/exclusive resources, sessions/seats, rankings), forecast/realized amounts and collections `—`, persistent `User.dashboardPreferences`, and header notification bell.
- **Reports (`/dashboard/reports` + `/api/reports/export`):** overview/staff/resources/sessions/catalog/financial reports with filters, period and comparison; safe CSV and PDF with MIT `pdf-lib` + OFL Lato; `report.view`/`report.export`/`report.financial` permissions; no-store export with sanitized errors and `report.viewed`/`report.exported` audit without PII.
- **H5 migrations:** `20261227110000_h5_dashboard_preferences` and `20261227110100_h5_report_permissions` (expand-compatible; applied by `db:deploy`/`ops:bootstrap`/`ops:upgrade`).
- **H5 verification (historical evidence: commits `b98ba35` and `d8d7fa4` (2026-12-27), no tags or release, with Dashild `0.1.0-alpha.28`):** unit 245/245; integration **134/134, 0 failures in one pass** (`/tmp/a28-integration.log`); E2E Norte 48 passed/1 skipped (demo)/0 failed in 6.1 min and Centro 17 passed/1 skipped/0 failed in 2.2 min; H5 E2E `tests/e2e/h5.spec.ts` 5/5 (calendar, dashboard, 6 reports+CSV/PDF+permissions+401/403/400+scope+mobile); Norte and Centro builds exit 0 (`/tmp/a28-build-norte.log`, `/tmp/a28-build-centro.log`). `BC-A11Y-01` implemented with explicit limit (axe/keyboard/focus/mobile/`prefers-reduced-motion`; manual screen-reader testing and host WebKit remain pending as a known host limitation; WebKit covered in ubuntu CI). Native CalendarKit desktop drag/resize was not automated for reliability; covered via the accessible dialog and domain/use cases, not a product failure. **Docker real validated locally with Docker+PostgreSQL 16 (not staging)** (`Dockerfile` with `openssl`/`ca-certificates` for OpenSSL 3.0 schema-engine); current integration is Dashild `0.1.0` stable (`latest` channel, tag `v0.1.0` on `812e249`; functionally identical to RC.3, no API/schema/migration changes; `dashild doctor` 0/0 on 6 resources and `diagnostics: []`; stable dependency for 1.0 satisfied); current Block A plus beta.1 evidence is integration 143/143 in one pass with aligned PG16, `db:verify`/`release:verify` ok and typecheck/lint/doctor green, with unit **256/256**, real E2E (51 passed, 2 skipped demo, 0 failed) and Norte/Centro builds **exit 0**, and Sergio's review **fit with no P0 blockers or regressions** (P1-1 and P2-1…P2-4 corrected with regression tests); H5 is not commercially closed.

### Demo and test data

The public demo is opt-in (`DEMO_MODE=true`) and **must never point at a database with real data**. `demo:seed`, `demo:cleanup` and `demo:reset` require `DEMO_MODE=true`, `DEMO_ALLOWED_DB_HOSTS` and `DEMO_ALLOWED_DB_NAMES` with **exact** host and dedicated database name match (fail-closed when missing or mismatched; hostname alone is not enough), plus their own variable (`DEMO_SEED=true` or `DEMO_CLEANUP=true`). Public credentials: `DEMO_ADMIN_EMAIL` and `DEMO_ADMIN_PASSWORD` (12–128); if `DEMO_MODE=true` but they are missing/invalid, `demoStaffChangeError` blocks any staff change in the panel.

```sh
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" DEMO_SEED=true pnpm demo:seed
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" DEMO_SEED=true DEMO_TEMPLATE_SLUG=centro-estetica pnpm demo:seed
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" DEMO_CLEANUP=true pnpm demo:cleanup
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" DEMO_CLEANUP=true pnpm demo:cleanup -- --template centro-estetica
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<demo-host>" DEMO_ALLOWED_DB_NAMES="<demo-db>" DEMO_TEMPLATE_SLUG=norte-barberia pnpm demo:reset
```

`DEMO_TEMPLATE_SLUG` accepts `norte-barberia` (default) or `centro-estetica`; unknown values are rejected. `demo:cleanup` selects the template via `--template` (priority), `DEMO_TEMPLATE_SLUG` or both safely when unset; it **only cleans a template when `BusinessSettings` proves its demo markers** (matching slug and at least 2 fictional seed values) and skips templates that do not prove them. `demo:reset` revalidates `DEMO_MODE=true`/isolation/credentials, wipes and reseeds the demo in one transaction (accounts, bookings, media and settings), recreates the shared admin account and applies the selected template. The Netlify Scheduled Function `netlify/functions/demo-reset.mts` runs it every 6 hours when `DEMO_MODE=true`; it suppresses real emails, blocks sensitive changes to the demo account, rate-limits writes/uploads and applies `noindex`. See [docs/deployment.md](docs/deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático).

### Operational scripts (`ops:*`)

| Script | Purpose |
| --- | --- |
| `pnpm ops:bootstrap` | Validates environment, runs migrations, `db:verify`, creates owner if credentials are present and validates template/storage. Idempotent. |
| `pnpm ops:doctor` | Read-only JSON/human diagnosis (environment, DB, migrations, email, scheduler, template, outbox/DLQ). |
| `pnpm ops:upgrade` | Preflight + mandatory verified backup + migrations + build/smoke; supports `--dry-run` and `--skip-build`; returns rollback instructions on failure. |
| `pnpm ops:backup` | `pg_dump --format=custom` with SHA-256 checksum and optional AES-256-GCM encryption (`BACKUP_ENCRYPTION_KEY`). |
| `pnpm ops:restore` | Restore with explicit target (`RESTORE_DATABASE_URL`/`--target-url`), `--yes --confirm <db>`, privacy reapplication and `db:verify`. `--dry-run` validates file/checksum/plan without creating the database or decrypting to disk; active-database guard compares `DATABASE_URL` and `DIRECT_URL` (`--replace-active` if it matches either). |
| `pnpm ops:version` | App/Dashild/package versions and local/applied migrations. |
| `pnpm ops:health` | Local health CLI and optional HTTP check against `/api/health`; `--strict` fails on `degraded`. |
| `pnpm ops:inventory` | Validates the installation inventory JSON (`docs/installations-inventory.example.json`) with no secrets. |

`ops:*` commands read process environment variables; to load a specific file use `--ops-env-file <path>` (`.env.development.local` is not assumed). The CLI redacts secrets from output and errors. CLI validation (`ops:doctor`/`ops:bootstrap`/`ops:health`) requires `OPS_HEALTH_TOKEN` **>= 24 characters** (short = warning/degraded; a known placeholder such as `cambia_*`, `REPLACE_ME` or `changeme` = error and blocks `ops:bootstrap`); the `/api/health` endpoint still fails closed with 404 without a valid token. Flags, validations and exit codes: [docs/ops-cli.md](docs/ops-cli.md).

**HTTP healthcheck:** `GET /api/health` requires `Authorization: Bearer <OPS_HEALTH_TOKEN>`. Without `OPS_HEALTH_TOKEN`, with a missing or wrong token it returns **404** (does not reveal the endpoint). With a valid token it returns version, DB status/latency, latest migration, outbox/DLQ counters and scheduler activity, without PII or secrets (`Cache-Control: no-store`); `200` with `status: ok|degraded` and `503` if DB/schema fail.

### Backup, restore and upgrade

- Take a **mandatory backup** before migrating or upgrading: `ops:upgrade` creates and verifies it (`pg_restore --list`), but `listVerified` is not a tested restore. On Neon also keep a branch/PITR; on VPS copy encrypted backups offsite (`BACKUP_DIR`, e.g. `/backups`).
- **Restore:** validate on an isolated database (`RESTORE_DATABASE_URL` + `--create-db --yes --confirm <db>`), then run privacy reapplication and verification. It runs `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` (B3 resolved; align PG16/PG18 client/server). `--dry-run` does not create the target database, connect or decrypt to disk: it validates the checksum, header/AES-GCM authentication when encrypted and returns the plan/warnings. If `<backup>.sha256` exists it is verified (mismatch or malformed aborts; missing warns `backup_checksum_missing`). For encrypted backups the checksum is computed over the encrypted file and GCM authenticates. `pg_restore` error tolerance is strict: only exact `transaction_timeout` and narrowly matched `does not exist, skipping`; any other error aborts. Restoring over the active database (matches `DATABASE_URL` **or** `DIRECT_URL`) requires an authorised window, paused traffic/workers and `--replace-active`. Backups older than anonymisations/redactions need the runbook [docs/operations-privacy-restore.md](docs/operations-privacy-restore.md). Local restore drill reference (not staging): backup internal 1.986 s / wall 2.852 s, restore wall 11.272 s, `db:verify` 845 ms; staging RPO/RTO pending.
- **Upgrade and rollback:** full ES/EN procedure in [docs/upgrade.md](docs/upgrade.md). **Single baseline (Block A):** an installation starts with `20261228120000_bookingcore_1_0_baseline` and applies subsequent migrations from the selected revision in `prisma/migrations/`; no supported upgrade/migration exists from `v0.1.0` or the pre-1.0 schema (clean reinstall authorised); from 1.0 onwards updates will be controlled migrations with mandatory backup. Never edit core/template in the installation: customisations live in the database (`BusinessSettings`, `MediaAsset`, configurable fields/templates) and deployment replaces the code. Roll back the app first (previous Netlify deploy / previous Docker tag); restore the database only if necessary and after validation; `ops:restore` is fail-closed and aligns the PostgreSQL major version. **Docker real validated locally with Docker+PostgreSQL 16 (not staging, previous schema)**; real RPO/RTO and Netlify/Neon/VPS production staging rehearsals are still pending (`BC-OPS-01`/`BC-TEST-01`).

### Business data export and import

Portability does not depend on an active licence or maintenance contract and excludes secrets, authentication accounts and tokens:

```sh
# Export to a new or empty directory
pnpm business:export --out /path/to/business-package [--actor <userId>]

# Validate without writing
pnpm business:import --in /path/to/business-package --dry-run

# Import into an empty database (or --replace with --yes/OPS_CONFIRM=1 in one transaction)
pnpm business:import --in /path/to/business-package --yes
pnpm business:import --in /path/to/business-package --replace --yes
```

The package contains a versioned `manifest.json` with checksums, `entities/*.ndjson` (business data, settings, catalogue, resources, sessions, series, consents, templates, etc.) and `media/*.bin` (`MediaAsset` bytes). **Current format: v2 (Block A)**; import rejects `formatVersion: 1` and legacy references `StaffServiceLegacyLink`/`_ServiceToStaff`, and validates single-model semantic invariants. Auth accounts (`User`, sessions, tokens, credentials), outbox/internal notifications, rate limits, `Hold` (documented exclusion), privacy/audit ledger and forbidden fields (secrets/tokens/userIds) are excluded; `privacy-export` is also v2. Export writes **`0700` directories and `0600` files** (respecting umask) because the package contains PII; it does **not** encrypt the content itself: protect the directory/transport with external encryption. Import applies hard limits: manifest <= **5 MiB**, per-entity NDJSON <= **200 MiB**, line <= **2 MiB**, <= **500,000 records/entity**, total media <= **1 GiB**, <= **2 MiB/file** and <= **10,000 media items**; sizes are checked before reading when `stat` is available and revalidated in memory, rejecting the package **without writing** if exceeded. Import is also transactional, validates manifest/checksums/references/forbidden fields and audits `business.exported`/`business.imported`; `Customer`/`Staff` are imported without `userId` and web accounts are recreated or invited afterwards. Usage and restoration details: [docs/upgrade.md](docs/upgrade.md#portabilidad-exportación-e-importación).

### Licences and compliance

- **`LICENSE-DRAFT.md`** is a **non-binding draft** of the proprietary licence/EULA for Daljomar's review and external legal validation; **it grants no rights** and must not be relied upon contractually until approved. BookingCore is not open source unless the rights holder expressly decides otherwise.
- **Commercial policy (ES/EN draft):** [docs/commercial-policy.md](docs/commercial-policy.md). Summary: one-off fee for installation and customisation + optional maintenance, with no mandatory annual renewal and no DRM/activation server; hosting/domain are separate; expiry does not block installation, data access or export; initially managed installations and a future licensed edition for third parties.
- **`THIRD_PARTY_NOTICES.md`**, `docs/licenses-inventory.{json,md}` (850 packages: 467 runtime/383 dev; 7 `review` findings, 0 blocked/unknown) and `licenses/` (complete MIT, ISC, Apache-2.0 and OFL-1.1 texts + `FONT-NOTICES.md`). Regenerate with `pnpm licenses:inventory`. Legal/DJ review of notices/texts, definitive `LICENSE`/EULA and review of LGPL (`@img/sharp-libvips-linux-x64`), CC-BY (`caniuse-lite`), MPL (`axe-core`/`@axe-core/playwright`/`lightningcss*`) and EPL (`elkjs`) findings remain pending.
- **Asset provenance:** [docs/asset-provenance.md](docs/asset-provenance.md) and [docs/legal-open-items.md](docs/legal-open-items.md). Norte Barbería and Centro de estética use own illustrations/assets declared by BookingCore; **no Unsplash stock remains in the repository**. Formal authorship/assignment confirmation by Daljomar and legal review remain pending. Never include secrets, PII or real data in demos, docs or releases.
- `BC-LIC-01` status: pending legal/DJ review, definitive `LICENSE`/EULA and formal authorship/assignment confirmation; see [TODO.md](TODO.md).

### Documentation

- [BookingCore 1.0 scope (frozen)](docs/scope-1.0.md)
- [H1–H6 audit briefing (historical; pre-H7 meeting)](docs/audit-briefing-h1-h6.md)
- [1.0 installation guide (ES/EN)](docs/installation.md)
- [Upgrade, rollback and portability (ES/EN)](docs/upgrade.md)
- [User guide (ES/EN)](docs/user-guide.md)
- [Commercial policy (ES/EN)](docs/commercial-policy.md)
- [Changelog](CHANGELOG.md), [consolidated roadmap / TODO](TODO.md) and [Roadmap](docs/roadmap.md)
- [Audit ADRs](docs/adr/README.md)
- [Architecture](docs/architecture.md) · [Vision](docs/vision.md)
- [Security and role matrix](docs/security.md) · [Authentication](docs/authentication.md)
- [Operations: CLI, backups, monitoring and credits](docs/operations.md) · [1.0 ops CLI and runbooks](docs/ops-cli.md) · [Privacy restore](docs/operations-privacy-restore.md)
- [Netlify/Neon deployment and Docker portability](docs/deployment.md)
- [Quality and tests](docs/quality.md) · [Asset provenance](docs/asset-provenance.md) · [Open legal items](docs/legal-open-items.md) · [Licence inventory](docs/licenses-inventory.md)
- [Demo credits and licences](docs/demo-assets.md) · [Templates](src/templates/README.md) · [i18n glossary](docs/i18n-glossary.md) · [Licence texts](licenses/README.md)
- [H4: customers, privacy, auth, notifications, CSV and i18n](docs/h4-clientes-privacidad-auth-notificaciones-csv-i18n.md)
- [Work plan (historical, superseded)](docs/plan-trabajo.md) · [Dashild and Porto findings](docs/upstream-feedback.md)

### Checks

```sh
pnpm dashild doctor
pnpm lint
pnpm typecheck
pnpm test:unit              # Bun (256 tests, ~7 s)
pnpm test:integration       # Bun + real PostgreSQL (isolated DBs per worker)
pnpm test:quick             # unit + typecheck
pnpm test:all               # quick + integration + E2E
pnpm test:e2e               # wrapper: clean E2E DB, build and server managed
pnpm test:benchmark         # Node/Bun unit benchmark
pnpm test:coverage          # unit coverage
pnpm test:unit:node         # Node/tsx reference
pnpm test:integration:node  # Node/tsx reference
pnpm build
```

Test commands load the environment automatically from `TEST_ENV_FILE`, `.env.test.local`, `.env.test` or `.env.spike` without overriding exported variables (as in CI). Before touching PostgreSQL they verify that `DATABASE_URL`/`DIRECT_URL` point to an authorised local test database (`booking_core_testing*`) and reject production. Logs are written to `.test-logs/`. Define `PG_DUMP_BIN`/`PG_RESTORE_BIN` in the test environment when the host client major differs from the server.

For E2E, install Playwright (`pnpm exec playwright install chromium firefox webkit`) and run `pnpm test:e2e`: it prepares a clean E2E database (`booking_core_testing_e2e_<run>`) with migration, owner and the template seed, reuses or builds the Norte production build and starts/stops the server. Options: `E2E_TEMPLATE_SLUG=centro-estetica`, `E2E_SHARDS=2`, `E2E_SKIP_BUILD=1`, `E2E_KEEP_DB=1`, `E2E_REUSE_DB=1` (stable `booking_core_testing_e2e` name), `E2E_PORT=...`. Demo mode stays available via `pnpm test:e2e:demo` (with a running server); `pnpm test:e2e:cross-browser` uses the same wrapper with a clean database, managed build and server (`E2E_SKIP_BUILD=1` reuses the existing build).

The suite covers resources, settings, calendar, panel, customer area, notifications, axe accessibility, headers/SEO/PWA and Firefox/WebKit smoke tests. CI is in `.github/workflows/ci.yml` (Actions pinned by SHA, PostgreSQL pinned by digest). **Verification status (2026-12-28, Block A, branch `feature/block-a-model-unique`):** `pnpm typecheck` OK; `pnpm lint` 0 errors (1 pre-existing warning `.opencode/plugins/graphify.js`); `pnpm test:integration` **143/143** in one pass with aligned PG16; `pnpm dashild doctor` 0/0 on 6 resources; `pnpm release:verify` OK; `pnpm db:verify` `ok:true`/`issues:[]`/`warnings:[]` on `booking_core_testing`. `pnpm test:unit` **256/256**; real E2E **51 passed, 2 skipped demo, 0 failed** in 19.5 min; Norte/Centro builds **exit 0**; Sergio's independent final review **fit with no P0 blockers or regressions**, with P1-1 and P2-1…P2-4 corrected with targeted regression tests green. Historical 2026-12-27 evidence in [docs/quality.md](docs/quality.md) (Dashild `0.1.0-alpha.28`, previous schema: unit 245/245, integration 134/134 in one pass, E2E Norte 48/1 skipped and Centro 17/1 skipped, builds exit 0, local Docker not staging) is kept as a record. Current integration is Dashild `0.1.0` stable (stable dependency for 1.0 satisfied); H7 gates and staging validation remain pending.
