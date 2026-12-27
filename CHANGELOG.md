# Changelog / Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/) y [Semantic Versioning](https://semver.org/). / Format based on Keep a Changelog and Semantic Versioning.

> **Estado de publicación:** la versión actual de `package.json` es **`0.1.0`**, en árbol de trabajo **pre-release**. **No existe tag, release de GitHub/Netlify ni publicación 1.0**; las entradas describen el estado del repositorio a 2026-12-27. El lanzamiento 1.0 requiere los gates H7 (`BC-TEST-01`, `BC-REL-01`, `BC-PUB-01`) y aprobación expresa de Daljomar. Estado detallado por tarea: [TODO.md](TODO.md).

## Español

### [0.1.0] — No publicado (working tree, 2026-12-27)

Release candidate interna en preparación; **no es una versión publicada**.

#### H1 — Seguridad y estabilización

- Acceso a reservas de invitado sin PII por referencia pública (`BookingAccessToken` hasheado/TTL/revocado, verificación separada de aprobación); contactos múltiples y teléfonos compartidos (`CustomerContact`); identidad/claim/merge con evidencia y confirmación dual; rate limit atómico en PostgreSQL, proxy de confianza (`TRUST_PROXY`/`TRUSTED_PROXY_IPS`), anti-enumeración y OTP con límites atómicos.
- Outbox transaccional `NotificationMessage` con claim `SKIP LOCKED`/lease/reintentos/backoff/DLQ y superseción; tokens fuera del outbox; guardas de escritura Dashild (denylist/allowlist, sin CRUD genérico sobre dominio). `BC-SEC-01` conserva estado parcial documentado en TODO.
- Dashild `0.1.0-alpha.27` con DSH-A–E integradas (seguridad/integridad, i18n declarativa, nullable/tri-state, relaciones transaccionales, autorización avanzada).

#### H2 — Fundamentos arquitectónicos y migraciones

- Esquema fundacional expand/backfill: `BookingItem`, `StaffAllocation`/`GiST`, `BookingEnvelope`/`BookingGap`, `Hold`, idempotencia, estados de ciclo de vida y snapshots (`BC-FND-01`..`04`, `BC-LIFE-01`).
- Catálogo/StaffService/variantes/packs/recursos base, motor único de disponibilidad/efectivos/políticas/locks, verificación `pnpm db:verify`, auditoría append-only/redactable, RBAC canónico y suite de regresión/migración con restore/rollback de copia.
- ADR-001..004 cerrados técnicamente; validaciones legales/DJ de ADR-002/ADR-003 y firmas siguen pendientes antes de comercializar.

#### H3 — Motor avanzado de reservas

- Horarios avanzados/DST con reglas, temporadas, excepciones y política estricta de márgenes (`Bpre`/`Bpost`/gap); análisis de impacto.
- Multiservicio, packs divisibles/indivisibles con prorrateo exacto, variantes y overrides por profesional; cotización con hash/versión/idempotencia y cambio de condiciones.
- Cancelaciones parciales/huecos internos, recursos exclusivos y compartidos (capacidad por máximo simultáneo con barrido bajo lock), sesiones grupales/plazas, recurrencia con límites y todo-o-nada, lista de espera FIFO (sin bloqueo ni reserva automática) y descarga ICS (sin feed/sync).

#### H4 — Clientes y comunicaciones

- Clientes/cuentas: contactos/verificación, claim legacy con revisión, fusión manual con confirmación dual, campos personalizados tipados sin salud/clínica, consentimientos versionados, modalidad pública (`guests`/`registered`/`both`), bloqueo online granular.
- Privacidad/derechos: `PrivacyRequest` + legal hold, exportación JSON con token temporal, rectificación, anonimización conservando estadísticas, retención programada (`dry_run` por defecto) y redacción de auditoría; runbook `docs/operations-privacy-restore.md`.
- Auth/sesiones: MFA TOTP + códigos de recuperación HMAC-SHA256 de un solo uso + passkeys WebAuthn (`@better-auth/passkey` `1.7.32`), step-up, sesiones revocables/límites y política `requireMfa`.
- Notificaciones: `EmailProvider` Resend/SMTP/outbox, plantillas ES/EN versionadas con preview/restore, recordatorios configurables 24 h/30 min, centro interno y preferencias.
- CSV de clientes (preview cifrado, confirmación parcial/atómica idempotente, exportación con token temporal y neutralización de fórmulas) e i18n ES/EN (`next-intl`) con locale de usuario independiente de formato/zona/moneda.
- **Pendientes:** revisión legal ES/EN/DJ, prueba con autenticador físico real, SMTP real contra proveedor, RPO/RTO/staging y `labelEs` como fallback de opciones custom; verificación global final de Jaime registrada en TODO.

#### H5 — Experiencia administrativa (pendiente)

- No completado en esta versión. Base existente: calendario día/semana/mes/agenda y widgets básicos.
- Pendientes: `BC-CAL-01` (calendario interactivo/timeline/drag/resize/móvil), `BC-DASH-01` (dashboard personalizable/estadísticas), `BC-REP-01` (informes CSV/PDF; en 1.0 cobros `—`), `BC-A11Y-01` (accesibilidad/teclado/móvil transversal).

#### H6 — Distribución y plantillas

- **Plantillas (`BC-TPL-01`, base implementada con pendientes compartidos):** contrato `TemplateDefinition` validado en `src/templates/`, registro con `norte-barberia` y `centro-estetica` (recursos compartidos/sesiones grupales declarados), assets propios de Centro de estética, copy ES/EN, selección `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia` y migración `20261227100000_h6_template_slug`. Verificado en working tree: builds `TEMPLATE_SLUG=norte-barberia` y `centro-estetica` exit 0; E2E Norte 42 passed/1 skipped (incluye `h6.spec.ts` 7 passed + demo skipped y `accessibility.spec.ts` 5/5 axe WCAG 2.0/2.1/2.2 A/AA); E2E+axe Centro 12 passed/1 skipped (sin violaciones axe en rutas públicas, assets propios sin `/images/barber/`); la suite E2E completa H1–H5 solo se ejecutó bajo Norte. Pendientes compartidos: accesibilidad transversal H5 (`BC-A11Y-01`) y gates H7 (`BC-TEST-01`/`BC-REL-01`, staging Netlify/Docker/VPS).
- **Demos (`BC-DEMO-01`, implementado base):** seed de ambas plantillas (`demo-seed-norte.ts`/`demo-seed-centro.ts`), `DEMO_TEMPLATE_SLUG` fail-closed, reset atómico y aislado (`DEMO_MODE`, `DEMO_ADMIN_*`, `DEMO_ALLOWED_DB_HOSTS`), protecciones demo/noindex/correos suprimidos y reset cada 6 h en Netlify. Endurecido H6: `demo:seed`/`demo:cleanup` exigen `DEMO_MODE=true` + `DEMO_ALLOWED_DB_HOSTS` (además de `DEMO_SEED`/`DEMO_CLEANUP`); cleanup es consciente de plantilla y solo elimina con marcadores/IDs demo acreditados en `BusinessSettings`; `demoStaffChangeError` fail-closed sin credenciales demo válidas; tests de integración cubren Norte y Centro (re-ejecutados 8/8 en bloque afectado).
- **Operaciones (`BC-OPS-01`, implementado base; staging/Docker/VPS real pendiente):** CLI `scripts/ops` (`ops:bootstrap`, `doctor`, `upgrade`, `backup`, `restore`, `version`, `health`, `inventory`), `Dockerfile`/`docker-compose.yml`, `deploy/env.production.example`, unidades systemd, inventario y runbooks [docs/ops-cli.md](docs/ops-cli.md), [docs/installation.md](docs/installation.md), [docs/upgrade.md](docs/upgrade.md). Endurecido H6: `GET /api/health` fail-closed (404 sin token válido), `OPS_HEALTH_TOKEN` >= 24 en CLI/doctor con rechazo de placeholders; backups `pg_dump --format=custom` con checksum y AES-256-GCM opcional; restore `--dry-run` sin crear base ni descifrar a disco, guard `DATABASE_URL`+`DIRECT_URL`, verificación `.sha256` si existe, tolerancia estricta de errores `pg_restore`, timeouts de probe/`pg_dump`/`--list`; privacidad reaplicada y `db:verify`. Pendientes: staging real Netlify/Docker/VPS, restore drill/RPO-RTO, SMTP real y residuales B3/B6/B7/B9.
- **Portabilidad (`BC-DIST-01`, implementado base):** `exportBusinessData`/`importBusinessData` y CLIs `scripts/export-business.ts`/`import-business.ts` (`pnpm business:export`/`business:import`), manifiesto v1 con checksums, entidades NDJSON, media binaria, exclusión de auth/secretos/auditoría/outbox y campos prohibidos; export crea directorios `0700`/ficheros `0600` (PII, sin cifrado propio); import transaccional con límites `BUSINESS_IMPORT_LIMITS` (manifiesto 5 MiB, NDJSON/entidad 200 MiB, línea 2 MiB, 500.000 registros/entidad, media total 1 GiB, 2 MiB/fichero, 10.000 elementos) y rechazo sin escribir si se superan; disponible sin licencia o mantenimiento activos.
- **Licencias (`BC-LIC-01`, pendiente legal/assets):** `LICENSE-DRAFT.md` (borrador no vinculante), `THIRD_PARTY_NOTICES.md` generado, `docs/licenses-inventory.{json,md}` (845 paquetes: 462 runtime/383 dev) vía `scripts/licenses-inventory.ts`/`pnpm licenses:inventory` y `docs/asset-provenance.md`. `licenses:inventory --check` sale con código 1 esperado por 7 hallazgos `review` (0 blocked/unknown; runtime LGPL-3.0-or-later en `@img/sharp-libvips-linux-x64` y CC-BY-4.0 en `caniuse-lite`; dev MPL-2.0 en `axe-core`/`@axe-core/playwright`/`lightningcss*` y EPL-2.0 en `elkjs`). Pendientes: revisión legal/DJ, `LICENSE`/EULA definitivos, sustitución de fotos Unsplash de Norte Barbería, textos OFL completos, autoría/cesión y revisión de hallazgos. No paraliza desarrollo; bloquea comercialización.
- **Documentación (`BC-DOC-01`, implementado base con revisión final pendiente):** README bilingüe, `docs/installation.md`, `docs/upgrade.md`, `docs/user-guide.md`, `docs/commercial-policy.md`, `docs/ops-cli.md`, `docs/architecture.md`, `docs/quality.md`, `docs/security.md`, este CHANGELOG y actualización de TODO/enlaces; sin código, esquema, tests ni cambios de secretos. Pendiente: revisión final documental, prueba en instalación limpia real y validación legal/DJ de política comercial y textos legales.
- **Accesibilidad H6 verificada:** tokens semánticos de estado en `TemplateTheme` (`danger`/`success`/`warning`/`info`) con ratios >=4.94 en ambos temas; derivados ajustados (`--tpl-border-strong`/control 60%, `--tpl-primary-border` 80%, `muted` sin opacidad, etc.); foco global `:focus-visible`; menú móvil accesible; `DemoBanner` tras `{children}`; eliminación de `barber-page`/`barber-display` en rutas compartidas; `global-error` con fallback de tema Norte; `tests/unit/accessibility-tokens.test.ts`; axe dual Norte/Centro sin violaciones en rutas públicas. Pendiente `BC-A11Y-01` (H5) para auditoría transversal/panel/operaciones móviles.
- **Endurecimiento de seguridad H6 (revisión independiente sin bloqueantes/críticos):** guardas de demo anteriores, `isSecretLikeKey` ampliado, timeouts de `pg_dump`/probe, exclusión de auth/secretos/auditoría/outbox en portabilidad y límites/permisos citados. Riesgos residuales documentados en [docs/security.md](docs/security.md): M8 (aislamiento demo valida hostname, no nombre de base), B3 (`pg_restore` sin `--single-transaction`), B6 (secreto en argv de `curl` systemd), B7 (Actions por tag mayor/imagen postgres sin digest) y B9 (`onRequestError` no redacta URLs/tokens en `error.message`). Pendientes: staging Netlify/Docker/VPS, restore drill/RPO-RTO, SMTP real, autenticador físico real, `BC-LIC-01` legal/DJ (no paraliza desarrollo; bloquea comercialización), H5 y H7.
- **Evidencia de verificación H6 (working tree 2026-12-27, sin commits/tags ni release):** `pnpm test:unit` 207/207; `pnpm test:integration` 130/130 (0 fallos/saltados) antes del endurecimiento + integraciones afectadas `demo-reset`/`ops`/`business-export` 8/8 OK en bases aisladas (no se tocó `booking_core_testing`); E2E Norte 42 passed/1 skipped/0 failed (4.4 min; base aislada creada/eliminada, `BusinessSettings` id=1 `locale=es-ES`/`name=Norte Barbería`, `next start`, `RESEND_API_KEY=""` outbox); E2E+axe Centro 12 passed/1 skipped/0 failed (58 s); builds Norte y Centro exit 0; `typecheck` OK; `lint` 0 errores (1 warning preexistente ajeno `.opencode/plugins/graphify.js`); `db:verify` `ok:true`/`issues:[]`; `dashild doctor` 0/0 en 6 recursos; `audit --prod --audit-level high` sin vulnerabilidades; `licenses:inventory --check` exit 1 esperado por 7 hallazgos `review`. H6 queda como implementado base / pendientes declarados; H5/H7 abiertos.

#### H7 — Release candidate y publicación (no iniciado)

- `BC-TEST-01` (plan integral/CI/staging), `BC-REL-01` (gates/RC) y `BC-PUB-01` (publicación 1.0 y etiqueta/release) siguen **pendientes**. No hay tag ni release publicada.

### Notas de compatibilidad y seguridad

- La entrega de notificaciones es **at-least-once** (no exactly-once garantizado por el proveedor); los tokens nunca se guardan en el outbox.
- `publicBookingMode` mantiene compatibilidad legacy sin backfill destructivo; los campos clínicos/salud están excluidos en 1.0; los pagos online y WhatsApp/SMS están fuera de 1.0.
- Nunca edites core/plantilla en una instalación; las personalizaciones van en BD/configuración y los upgrades se documentan en [docs/upgrade.md](docs/upgrade.md).

---

## English

### [0.1.0] — Unreleased (working tree, 2026-12-27)

Internal release candidate in preparation; **not a published version**.

#### H1 — Security and stabilisation

- Guest booking access without PII through public reference (hashed/TTL/revocable `BookingAccessToken`, verification separate from approval); multiple contacts and shared phones (`CustomerContact`); identity/claim/merge with evidence and dual confirmation; atomic PostgreSQL rate limiting, trusted proxy (`TRUST_PROXY`/`TRUSTED_PROXY_IPS`), anti-enumeration and atomic-limit OTP.
- Transactional `NotificationMessage` outbox with `SKIP LOCKED` claim/lease/retries/backoff/DLQ and supersession; tokens kept out of the outbox; Dashild write guards (denylist/allowlist, no generic CRUD over domain). `BC-SEC-01` keeps its documented partial status in TODO.
- Dashild `0.1.0-alpha.27` with DSH-A–E integrated (security/integrity, declarative i18n, nullable/tri-state, transactional relations, advanced authorisation).

#### H2 — Architectural foundations and migrations

- Expand/backfill foundation schema: `BookingItem`, `StaffAllocation`/`GiST`, `BookingEnvelope`/`BookingGap`, `Hold`, idempotency, lifecycle states and snapshots (`BC-FND-01`..`04`, `BC-LIFE-01`).
- Base catalogue/StaffService/variants/packs/resources, single availability/effective/policy/lock engine, `pnpm db:verify` checks, append-only/redactable audit, canonical RBAC and migration regression suite with backup restore/rollback.
- ADR-001..004 technically closed; legal/DJ validation of ADR-002/ADR-003 and signatures still pending before commercialising.

#### H3 — Advanced booking engine

- Advanced schedules/DST with rules, seasons, exceptions and strict margin policy (`Bpre`/`Bpost`/gap); impact analysis.
- Multi-service, divisible/indivisible packs with exact cent proration, variants and per-staff overrides; quote with hash/version/idempotency and terms change.
- Partial cancellations/internal holes, exclusive and shared resources (maximum simultaneous capacity via locked sweep), group sessions/seats, recurrence with limits and all-or-nothing, FIFO waitlist (no slot hold or auto-booking) and ICS download (no feed/sync).

#### H4 — Customers and communications

- Customers/accounts: contacts/verification, legacy claim with review, manual merge with dual confirmation, typed custom fields without clinical/health data, versioned consents, public mode (`guests`/`registered`/`both`), granular online block.
- Privacy/rights: `PrivacyRequest` + legal hold, JSON export with temporary token, rectification, anonymisation preserving statistics, scheduled retention (`dry_run` by default) and audit redaction; runbook `docs/operations-privacy-restore.md`.
- Auth/sessions: TOTP MFA + single-use HMAC-SHA256 recovery codes + WebAuthn passkeys (`@better-auth/passkey` `1.7.32`), step-up, revocable sessions/limits and `requireMfa` policy.
- Notifications: `EmailProvider` Resend/SMTP/outbox, versioned ES/EN templates with preview/restore, configurable 24 h/30 min reminders, internal centre and preferences.
- Customer CSV (encrypted preview, idempotent partial/atomic confirmation, temporary-token export and formula neutralisation) and ES/EN i18n (`next-intl`) with user locale independent from regional format/timezone/currency.
- **Pending:** ES/EN legal/DJ review, physical authenticator test, real SMTP provider test, RPO/RTO/staging and `labelEs` fallback for custom options; Jaime's final global verification recorded in TODO.

#### H5 — Admin experience (pending)

- Not completed in this version. Existing foundation: day/week/month/agenda calendar and basic widgets.
- Pending: `BC-CAL-01` (interactive calendar/timeline/drag/resize/mobile), `BC-DASH-01` (customisable dashboard/statistics), `BC-REP-01` (CSV/PDF reports; in 1.0 payments shown as `—`), `BC-A11Y-01` (cross-cutting accessibility/keyboard/mobile).

#### H6 — Distribution and templates

- **Templates (`BC-TPL-01`, base implemented with shared pending):** validated `TemplateDefinition` contract in `src/templates/`, registry with `norte-barberia` and `centro-estetica` (shared resources/group sessions declared), own Centro de estética assets, ES/EN copy, selection `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia` and migration `20261227100000_h6_template_slug`. Verified in working tree: builds `TEMPLATE_SLUG=norte-barberia` and `centro-estetica` exit 0; E2E Norte 42 passed/1 skipped (includes `h6.spec.ts` 7 passed + demo skipped and `accessibility.spec.ts` 5/5 axe WCAG 2.0/2.1/2.2 A/AA); E2E+axe Centro 12 passed/1 skipped (no axe violations on public routes, own assets without `/images/barber/`); full H1–H5 E2E suite was run only under Norte. Shared pending: cross-cutting H5 accessibility (`BC-A11Y-01`) and H7 gates (`BC-TEST-01`/`BC-REL-01`, Netlify/Docker/VPS staging).
- **Demos (`BC-DEMO-01`, base implemented):** seeds for both templates (`demo-seed-norte.ts`/`demo-seed-centro.ts`), fail-closed `DEMO_TEMPLATE_SLUG`, atomic isolated reset (`DEMO_MODE`, `DEMO_ADMIN_*`, `DEMO_ALLOWED_DB_HOSTS`), demo protections/noindex/suppressed emails and 6-hourly Netlify reset. H6 hardening: `demo:seed`/`demo:cleanup` require `DEMO_MODE=true` + `DEMO_ALLOWED_DB_HOSTS` (plus `DEMO_SEED`/`DEMO_CLEANUP`); cleanup is template-aware and only removes demo markers/IDs proven in `BusinessSettings`; `demoStaffChangeError` is fail-closed without valid demo credentials; integration tests cover Norte and Centro (re-run 8/8 in affected batch).
- **Operations (`BC-OPS-01`, base implemented; Netlify/Docker/VPS real staging pending):** `scripts/ops` CLI (`ops:bootstrap`, `doctor`, `upgrade`, `backup`, `restore`, `version`, `health`, `inventory`), `Dockerfile`/`docker-compose.yml`, `deploy/env.production.example`, systemd units, inventory and runbooks [docs/ops-cli.md](docs/ops-cli.md), [docs/installation.md](docs/installation.md), [docs/upgrade.md](docs/upgrade.md). H6 hardening: `GET /api/health` fail-closed (404 without valid token), `OPS_HEALTH_TOKEN` >= 24 in CLI/doctor with placeholder rejection; `pg_dump --format=custom` backups with checksum and optional AES-256-GCM; restore `--dry-run` creates no database and decrypts nothing to disk, guard `DATABASE_URL`+`DIRECT_URL`, `.sha256` verification when present, strict `pg_restore` error tolerance, probe/`pg_dump`/`--list` timeouts; privacy reapplication and `db:verify`. Pending: real Netlify/Docker/VPS staging, restore drill/RPO-RTO, real SMTP and residuals B3/B6/B7/B9.
- **Portability (`BC-DIST-01`, base implemented):** `exportBusinessData`/`importBusinessData` and CLIs `scripts/export-business.ts`/`import-business.ts` (`pnpm business:export`/`business:import`), v1 manifest with checksums, NDJSON entities, binary media, exclusion of auth/secrets/audit/outbox and forbidden fields; export creates `0700` directories/`0600` files (PII, not encrypted by itself); transactional import with `BUSINESS_IMPORT_LIMITS` (5 MiB manifest, 200 MiB NDJSON/entity, 2 MiB line, 500,000 records/entity, 1 GiB total media, 2 MiB/file, 10,000 items) rejecting without writing when exceeded; available without an active licence or maintenance contract.
- **Licences (`BC-LIC-01`, pending legal/assets):** non-binding `LICENSE-DRAFT.md`, generated `THIRD_PARTY_NOTICES.md`, `docs/licenses-inventory.{json,md}` (845 packages: 462 runtime/383 dev) via `scripts/licenses-inventory.ts`/`pnpm licenses:inventory` and `docs/asset-provenance.md`. `licenses:inventory --check` exits 1 as expected for 7 `review` findings (0 blocked/unknown; runtime LGPL-3.0-or-later in `@img/sharp-libvips-linux-x64` and CC-BY-4.0 in `caniuse-lite`; dev MPL-2.0 in `axe-core`/`@axe-core/playwright`/`lightningcss*` and EPL-2.0 in `elkjs`). Pending: legal/DJ review, definitive `LICENSE`/EULA, Unsplash photo replacement for Norte Barbería, complete OFL texts, authorship/assignment and finding review. Does not block development; blocks commercialisation.
- **Documentation (`BC-DOC-01`, base implemented with final review pending):** bilingual README, `docs/installation.md`, `docs/upgrade.md`, `docs/user-guide.md`, `docs/commercial-policy.md`, `docs/ops-cli.md`, `docs/architecture.md`, `docs/quality.md`, `docs/security.md`, this CHANGELOG and TODO/link updates; no code, schema, tests or secret changes. Pending: final documentation review, real clean-install verification and legal/DJ validation of commercial policy and legal texts.
- **Verified H6 accessibility:** semantic state tokens in `TemplateTheme` (`danger`/`success`/`warning`/`info`) with ratios >=4.94 in both themes; tuned derived tokens (`--tpl-border-strong`/control 60%, `--tpl-primary-border` 80%, `muted` without opacity, etc.); global `:focus-visible`; accessible mobile menu; `DemoBanner` after `{children}`; removal of `barber-page`/`barber-display` on shared routes; `global-error` with Norte theme fallback; `tests/unit/accessibility-tokens.test.ts`; dual Norte/Centro axe with no violations on public routes. Pending `BC-A11Y-01` (H5) for cross-cutting/panel/mobile operations audit.
- **H6 security hardening (independent review with no blockers/criticals):** demo guards above, expanded `isSecretLikeKey`, `pg_dump`/probe timeouts, auth/secrets/audit/outbox exclusion and limits/permissions in portability. Residual risks documented in [docs/security.md](docs/security.md): M8 (demo isolation validates hostname, not database name), B3 (`pg_restore` without `--single-transaction`), B6 (secret in `curl` argv in systemd), B7 (Actions by major tag/postgres image without digest) and B9 (`onRequestError` does not redact URLs/tokens in `error.message`). Pending: Netlify/Docker/VPS staging, restore drill/RPO-RTO, real SMTP, physical authenticator, `BC-LIC-01` legal/DJ (does not block development; blocks commercialisation), H5 and H7.
- **H6 verification evidence (working tree 2026-12-27, no commits/tags or release):** `pnpm test:unit` 207/207; `pnpm test:integration` 130/130 (0 failures/skips) before hardening + affected integrations `demo-reset`/`ops`/`business-export` 8/8 OK on isolated databases (`booking_core_testing` untouched); E2E Norte 42 passed/1 skipped/0 failed (4.4 min; isolated DB created/dropped, `BusinessSettings` id=1 `locale=es-ES`/`name=Norte Barbería`, `next start`, `RESEND_API_KEY=""` outbox); E2E+axe Centro 12 passed/1 skipped/0 failed (58 s); Norte and Centro builds exit 0; `typecheck` OK; `lint` 0 errors (1 pre-existing unrelated warning `.opencode/plugins/graphify.js`); `db:verify` `ok:true`/`issues:[]`; `dashild doctor` 0/0 on 6 resources; `audit --prod --audit-level high` no vulnerabilities; `licenses:inventory --check` exits 1 as expected for 7 `review` findings. H6 remains base implemented / declared pending; H5/H7 open.

#### H7 — Release candidate and publication (not started)

- `BC-TEST-01` (comprehensive test plan/CI/staging), `BC-REL-01` (gates/RC) and `BC-PUB-01` (1.0 publication and tag/release) remain **pending**. No tag or release has been published.

### Compatibility and security notes

- Notification delivery is **at-least-once** (not provider-guaranteed exactly-once); tokens are never stored in the outbox.
- `publicBookingMode` keeps legacy compatibility without destructive backfill; clinical/health fields are excluded in 1.0; online payments and WhatsApp/SMS are out of 1.0.
- Never edit core/template in an installation; customisations live in DB/settings and upgrades are documented in [docs/upgrade.md](docs/upgrade.md).
