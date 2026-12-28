# Dossier de auditoría H1–H6 — reunión previa a H7 con Alex

> **Documento histórico (2026-12-27):** este dossier refleja la situación previa a la auditoría 1.1. **Ha sido superado por la Ronda 1.1 (2026-12-28): H1–H6 no se declaran cerrados, 18 tareas reabiertas y plan de cierre en `TODO.md`/`roadmap.md`.** Se conserva como evidencia de la reunión anterior.

**Proyecto:** BookingCore 1.0 (pre-release `0.1.0`)  
**Fecha de referencia:** 2026-12-27  
**Rama de trabajo:** `feature/h1-security-stabilization`  
**Estado de referencia:** H1–H6 implementados y verificados técnicamente en el árbol de trabajo comprometido en `b98ba35` (cierre de deudas H1–H6 y experiencia administrativa H5) y `d8d7fa4` (evidencia final, licencias y cierre documental). No hay tag ni release publicada. Este dossier es un cambio documental adicional; su commit no tiene hash asignado en este documento y no se inventa.

> **Aviso de alcance:** este documento resume evidencia técnica y decisiones pendientes para la reunión previa a H7. **No declara cierre comercial, release 1.0 ni aceptación de riesgos externos.** H7 (`BC-TEST-01`, `BC-REL-01`, `BC-PUB-01`) **no ha iniciado** y la reunión con Alex está pendiente.

## English executive summary

BookingCore H1–H6 are technically implemented and verified in the committed working state (`b98ba35`, `d8d7fa4`; pre-release `0.1.0`, no tag or release). Final evidence: unit 245/245; integration 134/134 in a single pass; E2E Norte 48 passed/1 skipped/0 failed and E2E Centro 17/1/0; Norte and Centro production builds exit 0; typecheck, lint, `db:verify`, `dashild doctor` (0/0 on 6 resources) and production audit are clean; licence inventory is reproducible (850 packages: 467 runtime/383 dev, 7 `review`, 0 blocked/unknown). Dashild `0.1.0-alpha.28` is integrated (#25–#28 closed upstream and integrated). Docker was validated locally with PostgreSQL 16 (bootstrap with 28 migrations and owner, healthchecks, backup/checksum and real `--single-transaction` restore with privacy reapplication and verification); **staging Netlify/Neon/VPS, staging RPO/RTO, real external SMTP, physical WebAuthn authenticator, legal/DJ review, definitive LICENSE/EULA and formal authorship/assignment confirmation remain external pending items**. Known limits: manual screen-reader testing and host WebKit cross-browser testing are pending; native CalendarKit desktop drag/resize is not automated, but reschedule/change staff/duration/conflict/rollback are covered through the accessible dialog and domain/integration use cases. H1–H6 technical acceptance is requested; H7 is next and **not started**.

---

## 1. Resumen ejecutivo

- **H1–H6** están implementados y verificados técnicamente en el estado comprometido (`b98ba35`, `d8d7fa4`), sin tag ni release. La documentación de evidencia está en [docs/quality.md](quality.md), [docs/security.md](security.md), [docs/architecture.md](architecture.md), [CHANGELOG.md](../CHANGELOG.md) y [TODO.md](../TODO.md).
- **H7 no ha iniciado.** `BC-TEST-01`, `BC-REL-01` y `BC-PUB-01` siguen pendientes; la reunión previa con Alex es el objeto de este dossier.
- **Dashild `0.1.0-alpha.28` está integrado** (`dashild upgrade --to 0.1.0-alpha.28`, `@dashild/{core,admin,cli,prisma}@0.1.0-alpha.28`, `dashild.json` `stackVersion` alpha.28, doctor 0/0). Las issues upstream #25–#28 están cerradas e integradas y #20 cerrada; ver [docs/upstream-feedback.md](upstream-feedback.md).
- **Evidencia técnica final:** unit 245/245; integración 134/134 en una pasada; E2E Norte 48/1 skipped/0 y Centro 17/1 skipped/0; builds Norte y Centro exit 0; estáticos limpios; auditoría sin vulnerabilidades; inventario de licencias reproducible (850 paquetes, 7 `review`, 0 blocked/unknown); Docker real validado localmente con PostgreSQL 16 (**no staging**).
- **Deudas técnicas conocidas resueltas:** M8 (`DEMO_ALLOWED_DB_NAMES`), B3 (`pg_restore --single-transaction`), B6 (`LoadCredential` + script sin secreto en `argv`), B7 (Actions por SHA/Postgres por digest/Compose endurecido), B9 (redacción en `onRequestError`), y las deudas H4 de campana, etiquetas por locale y `BC-SEC-01`.
- **Pendientes externos que requieren Daljomar, legal, staging, hardware o credenciales:** staging Netlify/Neon/VPS y RPO/RTO de staging; restore drill real en staging; proveedor SMTP externo real; autenticador físico real; revisión legal/DJ, titular/NIF/domicilio/jurisdicción y `LICENSE`/EULA definitivos; confirmación formal de autoría/cesión de assets propios y procedencia; revisión de 7 hallazgos de licencias (`review`). Nada de esto se presenta como cerrado.

---

## 2. Tabla de estado H1–H6

Leyenda: **técnico cerrado** significa implementado, con evidencia automatizada y documentado en el árbol comprometido; **validación externa/pendiente** significa que requiere acción fuera del código o una aceptación formal antes de comercializar/1.0.

| Hito | Tareas/IDs principales | Estado técnico | Evidencia principal | Validación externa / pendiente |
| --- | --- | --- | --- | --- |
| **H1 — Seguridad y estabilización** | `BC-SEC-01`…`BC-SEC-06`; `ADR-002`; outbox, rate limit y guardas Dashild | **Técnico cerrado.** `BC-SEC-01` implementado (token hasheado/TTL/revocado/scope, verificación separada de aprobación, holds, teléfono no vincula ficha); outbox `SKIP LOCKED`/lease/DLQ; rate limit PostgreSQL; guardas de escritura Dashild | `tests/integration/guest-access.integration.test.ts` (6), `tests/unit/notification-outbox.test.ts`, `tests/integration/notification-outbox.integration.test.ts`, `tests/integration/rate-limit.integration.test.ts`, `tests/unit/write-guards.test.ts`, `tests/integration/dashild-write-guards.integration.test.ts`; [docs/security.md](security.md), [docs/quality.md](quality.md) | Validación legal/DJ de `ADR-002` y operación de credenciales productivas; sin deuda técnica abierta conocida en el código verificado |
| **H2 — Fundamentos arquitectónicos y migraciones** | `ADR-001`–`ADR-004`; `BC-FND-01`…`04`; `BC-RBAC-01`, `BC-AUD-01`, `BC-LIFE-01` | **Técnico cerrado.** Esquema expand/backfill con `BookingItem`, `StaffAllocation`/GiST, `BookingEnvelope`/`BookingGap`, `Hold`, idempotencia, estados, snapshots, RBAC canónico, auditoría append-only/redactable y máquina de vida | `pnpm db:verify` `ok:true`/`issues:[]`; `tests/integration/foundation.integration.test.ts`, `foundation-regression.integration.test.ts`, `availability-engine.integration.test.ts`, `booking-lifecycle.integration.test.ts`, `tests/unit/audit.test.ts`, `rbac.test.ts`; migraciones en `prisma/migrations/` | `ADR-002`/`ADR-003`: validación legal/DJ y firmas antes de comercializar; `ADR-001`/`ADR-004` cerrados técnicamente |
| **H3 — Motor avanzado de reservas** | `BC-AVL-01`, `BC-CAT-01`, `BC-BOOK-01`, `BC-PARTIAL-01`, `BC-RES-01`, `BC-GRP-01`, `BC-REC-01`, `BC-WL-01`, `BC-ICS-01` | **Técnico cerrado.** Horarios/DST, catálogo/variantes/StaffService, multiservicio/packs/cotización, cancelaciones parciales/huecos, recursos exclusivos/shared con barrido bajo lock, sesiones grupales, recurrencia, waitlist FIFO e ICS | Tests unitarios/integración/E2E H3 (`tests/unit/h3-*`, `tests/integration/h3-*`, `tests/e2e/h3.spec.ts`); verificación histórica H3 en [docs/quality.md](quality.md); [docs/architecture.md](architecture.md) | Sin deuda técnica abierta conocida; cubierto por la validación externa global de staging/legal de H6 |
| **H4 — Clientes y comunicaciones** | `BC-CLIENTS-01`, `BC-PRIV-01`, `BC-AUTH-01`, `BC-NOTIF-01`, `BC-CSV-01`, `BC-I18N-01`, `BC-SEC-01` | **Técnico cerrado.** Contactos/claim/merge; privacidad, export/anonimización/retención; MFA TOTP/recuperación HMAC/passkeys WebAuthn; notificaciones internas y outbox; CSV; i18n ES/EN. Deudas resueltas: campana en header, `labelEn`/`labelEs` por locale, SMTP local TCP (2 pruebas) | `tests/unit/passkey-security.test.ts`, `tests/integration/passkey.integration.test.ts`, `tests/integration/privacy*.integration.test.ts`, `tests/integration/customer-csv.integration.test.ts`, `tests/unit/customer-extension-format.test.ts` (2), `tests/unit/smtp-provider.test.ts` (2); detalle en [docs/h4-clientes-privacidad-auth-notificaciones-csv-i18n.md](h4-clientes-privacidad-auth-notificaciones-csv-i18n.md) | Revisión legal ES/EN/DJ; autenticador físico real (solo virtual authenticator E2E); **proveedor SMTP externo real** (solo servidor TCP local validado); RPO/RTO y staging |
| **H5 — Experiencia administrativa** | `BC-CAL-01`, `BC-DASH-01`, `BC-REP-01`, `BC-A11Y-01` | **Técnico cerrado con límites declarados.** Calendario/timeline con mutaciones transaccionales; dashboard con widgets/preferencias/campana; informes CSV/PDF con permisos y auditoría; `BC-A11Y-01` con axe/teclado/foco/móvil/`prefers-reduced-motion` | `tests/unit/calendar-admin.test.ts` (4), `dashboard-metrics.test.ts` (13), `reports.test.ts` (5), `reports-csv.test.ts` (2), `reports-pdf.test.ts` (3); integración `calendar-admin`, `dashboard-metrics`, `reports` (1 cada una); E2E `tests/e2e/h5.spec.ts` 5/5; migraciones `20261227110000_h5_dashboard_preferences` y `20261227110100_h5_report_permissions` | Límite explícito: prueba manual con lector de pantalla y cross-browser WebKit en host pendientes (WebKit se cubre en CI ubuntu); drag/resize nativo de CalendarKit en escritorio no automatizado (cubierto por diálogo accesible y casos de uso/dominio) |
| **H6 — Distribución y plantillas** | `BC-TPL-01`, `BC-DEMO-01`, `BC-OPS-01`, `BC-DIST-01`, `BC-LIC-01`, `BC-DOC-01` | **Técnico avanzado/cerrado** en plantillas, demos, operación, portabilidad y documentación; residuales M8/B3/B6/B7/B9 resueltos; Docker real validado **localmente**; assets Norte/Centro declarados propios; licencias técnicas completas | E2E Norte 48/1 skipped/0 y Centro 17/1 skipped/0; builds Norte/Centro exit 0; `tests/unit/templates.test.ts`, `accessibility-tokens.test.ts`, `ops.test.ts`, `log-redaction.test.ts` (4), `dashild-write-guards`; `tests/integration/demo-reset.integration.test.ts`, `ops.integration.test.ts`, `business-export.integration.test.ts`; [docs/installation.md](installation.md), [docs/ops-cli.md](ops-cli.md), [docs/upgrade.md](upgrade.md), [docs/legal-open-items.md](legal-open-items.md) | **No cerrado para comercialización:** staging Netlify/Neon/VPS y RPO/RTO de staging pendientes; revisión legal/DJ, `LICENSE`/EULA definitivos, titular/NIF/domicilio/jurisdicción; confirmación formal autoría/cesión de assets propios; 7 hallazgos `review` de licencias; Docker solo local, no staging |
| **H7 — Release candidate y publicación** | `BC-TEST-01`, `BC-REL-01`, `BC-PUB-01` | **No iniciado.** Siguiente hito tras la reunión con Alex | `TODO.md` sección H7; gates en [docs/roadmap.md](roadmap.md) y [docs/scope-1.0.md](scope-1.0.md) | Requiere checklist de entrada, validación de staging/accesos, decisiones legales/licencias y aprobación expresa de Daljomar; no hay tag ni release |

### Deudas técnicas resueltas y separación de pendientes

- **Resueltas y documentadas:** M8 (`DEMO_ALLOWED_DB_NAMES` exacto junto a `DEMO_ALLOWED_DB_HOSTS`), B3 (`pg_restore --single-transaction`, con nota de alineación PG16/PG18), B6 (`LoadCredential` root:root `0600` + `booking-core-scheduler.sh` `0755` + `env -i curl --config -`), B7 (Actions por SHA, PostgreSQL por digest, Compose endurecido), B9 (`onRequestError` con `log-redaction.ts`), deudas H4 (campana, `labelEs`/`labelEn` por locale, `BC-SEC-01`, SMTP local) y deudas H5 (`BC-CAL-01`/`BC-DASH-01`/`BC-REP-01` implementadas y verificadas). Detalle en [docs/security.md](security.md) y [docs/quality.md](quality.md).
- **Técnico cerrado** no equivale a **cerrado comercialmente**: los pendientes externos de H6 y los límites de H5/H4 siguen requiriendo aceptación o validación antes de 1.0.

---

## 3. Evidencia verificada final

Evidencia registrada en [docs/quality.md](quality.md) (fecha de verificación 2026-12-27; sin tag ni release publicada; esta redacción documental no ejecutó pruebas):

- **Unitarias:** `pnpm test:unit` **245/245**.
- **Integración:** suite completa **134/134, 0 fallos en una sola pasada** (`/tmp/a28-integration.log`).
- **E2E Norte:** **48 passed, 1 skipped (demo), 0 failed** en **6.1 min** (`/tmp/a28-e2e-norte.log`), incluye H5 5/5, H6 7+demo skipped, accesibilidad axe 5/5 (WCAG 2.0/2.1/2.2 A/AA) y regresión H1–H4/H3.
- **E2E Centro:** `h6.spec.ts` + `accessibility.spec.ts` + `h5.spec.ts` → **17 passed, 1 skipped (demo), 0 failed** en **2.2 min**; sin violaciones axe públicas; panel/H5 funcionan con Centro.
- **Builds:** `TEMPLATE_SLUG=norte-barberia pnpm build` y `TEMPLATE_SLUG=centro-estetica pnpm build` → **exit 0** (`/tmp/a28-build-norte.log`, `/tmp/a28-build-centro.log`).
- **Estáticos:** `pnpm typecheck` OK; `pnpm lint` 0 errores (1 warning preexistente ajeno `.opencode/plugins/graphify.js`); `pnpm db:verify` `ok:true`/`issues:[]`; `pnpm dashild doctor` 0/0 en 6 recursos; `pnpm audit --prod --audit-level high` sin vulnerabilidades.
- **Licencias:** `pnpm licenses:inventory --check` sale con código 1 **esperado** por 7 hallazgos `review` sobre **850 paquetes** (467 runtime/383 dev; 0 blocked/unknown).
- **Docker real (validación local con Docker + PostgreSQL 16, no staging):** `Dockerfile` corregido con `openssl`/`ca-certificates` en etapa base para `schema-engine-debian-openssl-3.0.x`; imagen `booking-core-h5-app` + `postgres:16-bookworm@sha256:13549a9...`; contenedores `db` y `app` healthy; `ops:bootstrap` aplicó **28 migraciones y creó owner**; `GET /` 200; `/api/health` 404 sin token y 200 con Bearer; `ops:version`/`ops:doctor` 0 errores (3 avisos esperados de entorno de prueba); `ops:backup` generó dump custom de **285.125 bytes** + `.sha256` en `/backups` (`0600`); `ops:restore --dry-run` confirmó el plan sin crear base ni restaurar; `ops:restore` real con `--file`, `--target-url`, `--create-db`, `--yes --confirm booking_core_restore` aplicó `--single-transaction`, migraciones, privacy-restore y `verifyMigrationData` (`ok:true`/`issues:[]`; owner 1 y 28 migraciones; BusinessSettings 0 porque la BD origen de prueba no la tenía); contenedores y volúmenes eliminados (`docker compose down -v`).
- **No validado todavía:** staging Netlify/Neon/VPS productivo, despliegue/upgrade/rollback/restore reales en staging, medición de RPO/RTO en staging y restore drill en staging. La medición local de restore drill es solo una referencia y no equivale a staging.

---

## 4. Cambios técnicos clave H5/H4/H6 y Dashild `0.1.0-alpha.28`

### H5 — Calendario, dashboard, informes y accesibilidad

- **Calendario (`BC-CAL-01`):** `src/domain/calendar-admin.ts` y `src/domain/calendar-events.ts`; vistas día/semana/mes/agenda/recurso, timeline de profesionales/recursos con CalendarKit, filtros, eventos (reservas/items, sesiones, allocations, ausencias, bloqueos, cierres, resource blocks, excepciones y conflictos/capacidad), reprogramación/mover, redimensionado y cambio de profesional/recurso mediante casos de uso transaccionales con locks, auditoría, outbox y rollback visual; alternativa de lista + diálogo accesible sin drag. **Límite honesto:** el drag/resize nativo de CalendarKit en escritorio no se automatizó por fiabilidad; está cubierto por diálogo accesible y casos de uso/dominio en integración, no es un fallo de producto.
- **Dashboard (`BC-DASH-01`):** `src/domain/dashboard-metrics.ts`; widgets por rol/permisos, filtros `period`/`compare`, métricas sin doble conteo, importes previsto/realizado separados y cobros `—`, preferencias persistentes `User.dashboardPreferences` (migración `20261227110000_h5_dashboard_preferences`), `saveWidgetPreferencesAction` con `WidgetPreferencesSaveResult`/`runtime.saveWidgetPreferences` y campana de notificaciones en header.
- **Informes (`BC-REP-01`):** `src/domain/reports.ts` + `src/domain/reports/**`; página `/dashboard/reports` y `GET /api/reports/export` con CSV seguro (escape/neutralización de fórmulas/BOM, límite 20.000 filas de documento/50.000 CSV) y PDF con `pdf-lib@1.17.1` + `@pdf-lib/fontkit@1.1.1` MIT y Lato OFL embebida; `no-store`, errores 400/401/403/404/500 saneados, permisos `report.view`/`report.export`/`report.financial` (migración `20261227110100_h5_report_permissions`), auditoría `report.viewed`/`report.exported` sin PII. E2E cubre 6 informes, CSV/PDF, permisos, 401/403/400, scope recepción/staff y móvil.
- **Accesibilidad (`BC-A11Y-01`):** axe automático WCAG 2.0/2.1/2.2 A/AA en rutas públicas de Norte/Centro sin violaciones; teclado/foco/móvil/`prefers-reduced-motion` revisados estáticamente y en E2E/axe. **Límite explícito:** prueba manual con lector de pantalla y cross-browser WebKit en host pendientes (limitación conocida del host; WebKit se cubre en CI ubuntu).

### H4 — Deudas resueltas

- `BC-SEC-01` implementado con `guest-access.integration.test.ts` (6 pruebas), sin PII por referencia pública, verificación separada de aprobación, tokens hasheados/TTL/revocados y holds expirables.
- Campana de notificaciones en header (`panel.headerSlot`/`src/dashild/widgets/notification-bell.tsx`), contador de no leídas, oculta sin `notification.view`.
- Etiquetas de opciones custom por locale (`src/lib/customer-extension-format.ts`: `labelEn` para `en*`, fallback `labelEs`/valor; `tests/unit/customer-extension-format.test.ts` 2).
- SMTP validado localmente contra servidor TCP efímero (`tests/unit/smtp-provider.test.ts`, 2: sin auth y `SMTP_URL` con AUTH PLAIN/LOGIN). **El proveedor SMTP externo real sigue pendiente.**

### H6 — Residuales, Docker y licencias

- **M8/B3/B6/B7/B9 resueltos:** `DEMO_ALLOWED_DB_NAMES` exacto junto a `DEMO_ALLOWED_DB_HOSTS`; `pg_restore --single-transaction` (con nota de alineación cliente/servidor PG16/PG18); systemd `LoadCredential` root:root `0600` + `booking-core-scheduler.sh` `0755` con `env -i curl --config -`; Actions por SHA, PostgreSQL por digest y Compose endurecido (`no-new-privileges`, `cap_drop: ALL`, `read_only`+tmpfs, `SCHEDULER_SECRET` obligatorio con external); `onRequestError` redacta mensaje/digest/path con `src/lib/log-redaction.ts` (4 tests).
- **Docker local validado:** `Dockerfile` con `openssl`/`ca-certificates` en etapa base para `schema-engine-debian-openssl-3.0.x`; `pnpm-workspace.yaml` incluye `0.1.0-alpha.28` en `minimumReleaseAgeExclude` y deniega builds opcionales `@parcel/watcher`/`@swc/core` para que `pnpm install --frozen-lockfile` funcione sin aprobación interactiva; bootstrap/health/backup/restore/dry-run verificados localmente con PostgreSQL 16. **No sustituye staging Netlify/Neon/VPS.**
- **Assets y licencias:** Norte Barbería y Centro de estética usan ilustraciones/assets propios declarados (Norte con SVG/WebP/JPG propios, sin stock Unsplash en el repo); confirmación formal de autoría/cesión por Daljomar pendiente. `licenses/` contiene MIT/ISC/Apache-2.0/OFL-1.1 y `FONT-NOTICES.md`; `THIRD_PARTY_NOTICES.md` e inventario reproducible (850 paquetes, 7 `review`, 0 blocked/unknown); informes con `pdf-lib`/`@pdf-lib/fontkit` MIT y Lato OFL. Detalle en [docs/legal-open-items.md](legal-open-items.md), [docs/asset-provenance.md](asset-provenance.md) y [docs/commercial-policy.md](commercial-policy.md).

### Dashild `0.1.0-alpha.28` integrado

- Integrado con `pnpm dashild upgrade --to 0.1.0-alpha.28`: `@dashild/{core,admin,cli,prisma}@0.1.0-alpha.28`, `dashild.json` `stackVersion` alpha.28, metadata Prisma regenerado; `pnpm dashild doctor` 0/0 en 6 recursos. `pnpm-workspace.yaml` con alpha.28 en `minimumReleaseAgeExclude` y builds opcionales `@parcel/watcher`/`@swc/core` denegados.
- Integración adaptada: `jsonFieldWidgetPreferences({ model: "User", field: "dashboardPreferences" })` en `panel.ts`; `saveWidgetPreferencesAction` con `WidgetPreferencesSaveResult`/`runtime.saveWidgetPreferences`; navegación tipada `PageDefinition<TUser>`; retirado `src/app/dashboard/panel-a11y.tsx`, skip link propio y overrides de contraste/dateRange/tablas porque alpha.28 los cubre nativamente (`AdminShell` skip link `#dashild-main-content`, captions/scope, alternativas de chart, labels `dateRange`, contraste AA); `panel-a11y.css` conserva solo `:focus-visible` del panel y reglas de CalendarKit (UndoToast oculto y objetivos táctiles).
- Upstream: #25–#28 cerradas e integradas; #20 cerrada; repositorio upstream sin tags nuevos posteriores. Ver [docs/upstream-feedback.md](upstream-feedback.md).

---

## 5. Riesgos y limitaciones abiertas

1. **Staging real y recuperación:** staging Netlify/Neon/VPS productivo no ejecutado; despliegue/upgrade/rollback/restore reales en staging pendientes; RPO/RTO de staging no medidos; restore drill real en staging pendiente. Docker real solo validado localmente; el restore drill local es referencia, no equivalencia de staging.
2. **SMTP:** adaptador SMTP validado localmente contra servidor TCP efímero (2 pruebas); **proveedor SMTP externo real pendiente** (Resend/SMTP en staging y producción).
3. **Autenticador físico:** passkeys WebAuthn verificadas con virtual authenticator E2E; **prueba con autenticador físico real pendiente**.
4. **Legal/DJ:** revisión legal/DJ pendiente de `LICENSE-DRAFT`/EULA, condiciones comerciales, privacidad, términos, cookies, aviso legal, consentimientos ES/EN, DPA/subencargados, consumo, marcas y fiscalidad; identificar titular/entidad legal, NIF, domicilio, país, jurisdicción y ley aplicable; **`LICENSE`/EULA definitivos no existen/publicados**; `LICENSE-DRAFT.md` es borrador no vinculante.
5. **Assets propios:** confirmación formal de autoría/cesión por Daljomar pendiente para logotipo/iconos/favicon, 14 SVG + derivados de Centro de estética y nuevos SVG + derivados de Norte Barbería; documentado en [docs/asset-provenance.md](asset-provenance.md); sin stock Unsplash en el repo, pero no se certifican como assets propios definitivos hasta la confirmación y revisión legal.
6. **Licencias (`BC-LIC-01`):** 7 hallazgos `review` sobre 850 paquetes (467 runtime/383 dev; 0 blocked/unknown): `@img/sharp-libvips-linux-x64` LGPL-3.0-or-later (runtime opcional de `sharp`/Next.js), `caniuse-lite` CC-BY-4.0 (runtime), y en desarrollo `axe-core`/`@axe-core/playwright`/`lightningcss*` MPL-2.0 y `elkjs` EPL-2.0. Requieren revisión legal y decisiones de aviso/relink/retención antes de comercializar; textos MIT/ISC/Apache-2.0/OFL-1.1 y avisos ya están en `licenses/`/`THIRD_PARTY_NOTICES.md`.
7. **Accesibilidad y automatización:** `BC-A11Y-01` implementado con límite explícito (prueba manual con lector de pantalla y cross-browser WebKit en host pendientes; WebKit en CI ubuntu); drag/resize nativo de CalendarKit en escritorio no automatizado por fiabilidad, cubierto por diálogo accesible y casos de uso/dominio (no es fallo de producto).
8. **Deudas/documentos que no bloquean código pero sí comercialización:** `BC-LIC-01` (legal/DJ, `LICENSE`/EULA, autoría/cesión, hallazgos `review`), staging/RPO-RTO, SMTP externo, autenticador físico, aprobación de textos/política comercial y cierre documental comercial. Otras limitaciones funcionales documentadas en la guía de usuario (p. ej., UI de administración de roles/permisos personalizados y gestión avanzada de ocurrencias/series/sesiones expuesta principalmente por acciones/dominio) deben considerarse en la planificación de H7, sin confundirlas con deuda técnica de H1–H6.

---

## 6. Checklist de entrada a H7 y decisiones que se piden a Daljomar/Alex

### Decisiones y confirmaciones solicitadas

- [ ] **Aceptación técnica H1–H6:** Daljomar y Alex confirman que H1–H6 se aceptan como técnicamente implementados/verificados en `b98ba35`/`d8d7fa4` (sin declarar cierre comercial).
- [ ] **Accesos y validación de staging:** facilitar accesos/credenciales y ventana para staging Netlify/Neon y VPS productivo; definir responsable y fecha de los ensayos de instalación, upgrade, rollback, restore drill y medición de RPO/RTO en staging.
- [ ] **Decisiones legales/licencias:** titular/entidad, NIF, domicilio, país, jurisdicción/ley/tribunales; revisión legal externa de EULA/condiciones/privacidad/cookies/aviso legal/consentimientos/DPA/consumo/marcas/fiscalidad; decisión sobre los 7 hallazgos `review` y publicación de `LICENSE`/EULA definitivos.
- [ ] **Autoría/cesión de assets:** confirmación formal de Daljomar y documentación de autoría/cesión de assets propios (logos/iconos, Centro, Norte) y procedencia/licencias de fuentes.
- [ ] **Aceptación escrita de riesgos residuales:** staging/RPO-RTO, SMTP externo, autenticador físico, límites de accesibilidad/automatización y riesgos legales/licencias pendientes antes de iniciar H7/RC.
- [ ] **Riesgos y criterios de H7:** aprobar el alcance de H7 y los criterios de parada; decidir si se autoriza preparar RC en paralelo a la validación externa o si H7 espera a que se cierren staging/legal/licencias.

### Criterios para iniciar H7 (`BC-TEST-01`, `BC-REL-01`, `BC-PUB-01`)

- [ ] **`BC-TEST-01`:** plan de pruebas integral y CI con matriz de unit/integración PostgreSQL/E2E dos plantillas/cuenta/panel/calendario/dashboard/informes/privacidad/CSV/PDF/IDOR/a11y/axe/móvil/cross-browser/rendimiento sin N+1/límites/fallos/recuperación e instalación-upgrade-restore en Netlify y VPS; CI reproducible y verde.
- [ ] **`BC-REL-01`:** checklist completo de gates de [docs/roadmap.md](roadmap.md) y [docs/scope-1.0.md](scope-1.0.md): P0 seguridad/integridad; ADR/constraints; Dashild A–D integrados y probados (estado actual A–E/alpha.28); funcionalidad 1.0 congelada; concurrencia/anti-doble-reserva; E2E/a11y/móvil/rendimiento; migración/backfill/rollback; instalación/upgrade/restore en Netlify y VPS con reaplicación de redacciones; documentación ES/EN; licencias/NOTICE/assets/legal revisados; demos protegidas sin datos reales; RC semver/changelog y aprobación expresa de Daljomar.
- [ ] **`BC-PUB-01`:** publicación 1.0 solo tras Gate de release; etiqueta/release/changelog; demos/documentación públicas; inventario de instalaciones; captación post-1.0 en Bellavista; contratos/licencia/mantenimiento opcional; soporte/incidencias y plan de actualizaciones; sin servidor de licencias/DRM.
- [ ] **Evidencia que debe aportar Alex:** informe de auditoría independiente con alcance y metodología, matriz de hallazgos/severidades, verificación de gates 1–7, evidencias revisadas, riesgos residuales aceptados o bloqueos, y recomendación explícita de autorización/denegación para iniciar RC/publicación.
- [ ] **Evidencia que debe aportar BookingCore/Jaime:** resultados reproducibles de CI/unit/integración/E2E/builds/axe/audit/licencias, logs de staging y restore drill/RPO-RTO, inventario de versiones/artefactos, checklist de gates y registro de riesgos aceptados.

---

## 7. Referencias y enlaces internos

**Documentación base del dossier**

- [TODO.md](../TODO.md) — alcance, IDs, estados, H7 y dependencias Dashild.
- [CHANGELOG.md](../CHANGELOG.md) — cambios H1–H6, H5 y deudas resueltas.
- [docs/quality.md](quality.md) — evidencia final de pruebas, accesibilidad y Docker local.
- [docs/security.md](security.md) — controles, residuales H6 resueltos, H5 y pendientes externos.
- [docs/architecture.md](architecture.md) — arquitectura, H5/H6 y Dashild alpha.28.
- [docs/upgrade.md](upgrade.md) — actualización, rollback, portabilidad y restore.
- [docs/installation.md](installation.md) — instalación Netlify/Docker/VPS y validación local Docker.
- [docs/operations.md](operations.md) · [docs/ops-cli.md](ops-cli.md) · [docs/operations-privacy-restore.md](operations-privacy-restore.md) — operación, CLI y restore con privacidad.
- [docs/upstream-feedback.md](upstream-feedback.md) — Dashild #20/#25–#28, alpha.28 integrado y verificación.
- [docs/legal-open-items.md](legal-open-items.md) · [docs/commercial-policy.md](commercial-policy.md) · [docs/asset-provenance.md](asset-provenance.md) — legal, comercial y assets.
- [docs/scope-1.0.md](scope-1.0.md) · [docs/roadmap.md](roadmap.md) · [docs/adr/README.md](adr/README.md) — alcance congelado, gates y ADR.
- [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) · [licenses/README.md](../licenses/README.md) · [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) — licencias y borrador no vinculante.
- [src/templates/README.md](../src/templates/README.md) — contrato de plantillas.
- [docs/h4-clientes-privacidad-auth-notificaciones-csv-i18n.md](h4-clientes-privacidad-auth-notificaciones-csv-i18n.md) — detalle técnico H4.

**Pruebas de referencia**

- Unitarias: [`tests/unit/calendar-admin.test.ts`](../tests/unit/calendar-admin.test.ts), [`dashboard-metrics.test.ts`](../tests/unit/dashboard-metrics.test.ts), [`reports.test.ts`](../tests/unit/reports.test.ts), [`reports-csv.test.ts`](../tests/unit/reports-csv.test.ts), [`reports-pdf.test.ts`](../tests/unit/reports-pdf.test.ts), [`customer-extension-format.test.ts`](../tests/unit/customer-extension-format.test.ts), [`smtp-provider.test.ts`](../tests/unit/smtp-provider.test.ts), [`log-redaction.test.ts`](../tests/unit/log-redaction.test.ts), [`licenses-inventory.test.ts`](../tests/unit/licenses-inventory.test.ts).
- Integración: [`guest-access.integration.test.ts`](../tests/integration/guest-access.integration.test.ts), [`calendar-admin.integration.test.ts`](../tests/integration/calendar-admin.integration.test.ts), [`dashboard-metrics.integration.test.ts`](../tests/integration/dashboard-metrics.integration.test.ts), [`reports.integration.test.ts`](../tests/integration/reports.integration.test.ts), [`ops.integration.test.ts`](../tests/integration/ops.integration.test.ts), [`business-export.integration.test.ts`](../tests/integration/business-export.integration.test.ts), [`demo-reset.integration.test.ts`](../tests/integration/demo-reset.integration.test.ts).
- E2E: [`tests/e2e/h5.spec.ts`](../tests/e2e/h5.spec.ts), [`h6.spec.ts`](../tests/e2e/h6.spec.ts), [`accessibility.spec.ts`](../tests/e2e/accessibility.spec.ts), [`passkey.spec.ts`](../tests/e2e/passkey.spec.ts).
