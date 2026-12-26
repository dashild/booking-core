# Calidad verificada — diciembre 2026

## Pruebas automáticas

| Suite | Comando | Resultado |
| --- | --- | --- |
| Unitarias | `pnpm test:unit` | 142/142 |
| Integración PostgreSQL | `source .env.spike && pnpm test:integration` | 116/116 |
| E2E Chromium (34 pruebas) | `pnpm test:e2e` | 34/34 |
| E2E modo demo (2 pruebas) | `DEMO_MODE=true` + `E2E_DEMO_MODE=true pnpm test:e2e:demo` | 2/2 |
| Cross-browser Firefox | `pnpm test:e2e:cross-browser -- --project=firefox` | 1/1 |
| Build de producción (estándar y demo) | `pnpm build` | correcto |
| Dashild | `pnpm dashild doctor` | 6 recursos, 0 errores, 0 avisos |
| Lint | `pnpm lint` | 0 errores (1 aviso preexistente en `.opencode/plugins/graphify.js`) |
| Typecheck | `pnpm typecheck` | correcto |
| Auditoría de dependencias | `pnpm audit --prod --audit-level high` | sin vulnerabilidades conocidas |
| Verificación de migración | `pnpm db:verify` | `ok: true`, `issues: []` |

> Nota: estos conteos corresponden a la verificación global previa a la ampliación H4 (passkeys, retención programada e i18n de dominio); los conteos definitivos y la verificación global final los actualizará Jaime.

Las pruebas de integración cubren carreras de reserva con GiST, propiedad de reservas, reprogramación y cancelación, vinculación de cuentas, invitaciones, reprogramación desde el panel, notificaciones (deduplicación, reintentos, aviso al negocio, reenvío manual), recordatorios, rate limiting por IP y el reset demo atómico sobre una base temporal (aislamiento por host, datos relativos representativos e invalidación de sesiones activas). H3 añade cobertura de horarios avanzados/DST/márgenes (`tests/unit/h3-schedules.test.ts`, `tests/integration/h3-schedules-series.integration.test.ts`), multiservicio/packs/parciales/huecos y recursos exclusivos/shared/grupos/resource-only (`tests/integration/h3-booking-resources.integration.test.ts`, `tests/unit/h3-group-sessions.test.ts`), sesiones grupales y lista de espera FIFO/ofertas/conversión (`tests/integration/h3-sessions-waitlist.integration.test.ts`), recurrencia atómica, límites y series de sesiones (`tests/unit/h3-series.test.ts`, `tests/integration/h3-schedules-series.integration.test.ts`) e ICS con escape/plegado/UID/estado (`tests/unit/h3-ics.test.ts`, `tests/e2e/h3.spec.ts`). H1 añade cobertura de acceso invitado/tokens/OTP, contactos compartidos/bloqueo online, identidad/claim/merge (pruebas `tests/unit/customer-identity.test.ts`, `tests/integration/customer-identity.integration.test.ts` y E2E `tests/e2e/customer-identity.spec.ts`), outbox transaccional (`tests/unit/notification-outbox.test.ts`, `tests/integration/notification-outbox.integration.test.ts`) RBAC canónico (`tests/unit/rbac.test.ts`, `tests/integration/rbac.integration.test.ts`, E2E `tests/e2e/rbac.spec.ts`) guardas CRUD/CSV/relaciones (`tests/unit/write-guards.test.ts`, `tests/integration/dashild-write-guards.integration.test.ts`) fundamentos de reservas (`tests/integration/foundation.integration.test.ts`, incluida migración/backfill legacy en esquema aislado) catálogo/recursos (`tests/unit/catalog.test.ts`, `tests/integration/catalog.integration.test.ts`) y motor de disponibilidad/efectivos/idempotencia/holds (`tests/unit/availability.test.ts`, `booking-policy.test.ts`, `capacity.test.ts`, `locks-idempotency.test.ts`, `sequence-errors.test.ts`, `tests/integration/availability-engine.integration.test.ts`) regresión de migraciones (`tests/integration/foundation-regression.integration.test.ts`, con fixture legacy, equivalencia de disponibilidad, restauración y rollback; verificación operativa con `pnpm db:verify`) y auditoría append-only/redactable (`tests/unit/audit.test.ts`, `tests/integration/audit.integration.test.ts`, E2E panel/cliente), y ciclo de vida (`tests/unit/booking-lifecycle.test.ts`, `tests/integration/booking-lifecycle.integration.test.ts`, E2E `tests/e2e/lifecycle.spec.ts`).

H4 (2026-12-26): ampliado con `better-auth`/`@better-auth/passkey` `1.7.32`, passkeys WebAuthn (migración `20261226140000_h4_passkeys`, `passkey.integration.test.ts`, `passkey-security.test.ts`), códigos de recuperación HMAC-SHA256 en `RecoveryCode`, retención programada `RETENTION_SCHEDULER_MODE` con dry-run por defecto y dedupe 24 h (`privacy-retention-scheduler` unitario/integración) e i18n ES/EN ampliada con errores de dominio traducidos. Verificación global final: unit 150/150, integración 123/123, E2E 35/35 (incluye `tests/e2e/passkey.spec.ts` con virtual authenticator WebAuthn: alta, renombrado, login sin contraseña y borrado), build, `db:verify`, `dashild doctor`, lint, typecheck y audit verdes. Pendientes declarados: revisión legal ES/EN/DJ, prueba con autenticador físico real, prueba SMTP real y restore drill/RPO-RTO en staging.

H3 verificado (2026-12-26): `pnpm test:unit` 86/86, `pnpm test:integration` 55/55, `pnpm test:e2e` 26/26 (incluye `tests/e2e/h3.spec.ts` para ICS autenticado/token/cancelación y acciones de panel), `pnpm build`, `pnpm db:verify` (`ok: true`, sin constraints/índices/triggers faltantes), `pnpm dashild doctor` (0 errores/0 avisos), `pnpm lint` (0 errores) y `pnpm typecheck`. Migraciones H3 `20261226100000_h3_engine_foundation`, `20261226101000_h3_booking_item_variant`, `20261226103000_h3_release_hole_booking_gist` y `20261226104000_h3_occupancy_exempt` aplicadas en `booking_core_testing`; datos legacy conservados y verificados.

WebKit no arranca en el host local Arch Linux porque el binario de Playwright para Ubuntu requiere `libicu74`, `libxml2` y `libjxl` con ABI de Ubuntu. El workflow `.github/workflows/ci.yml` instala Chromium, Firefox y WebKit con `--with-deps` en `ubuntu-latest` y ejecuta `pnpm test:e2e:cross-browser` para cubrir Safari/WebKit en CI.

## Accesibilidad

- Auditoría automática con `@axe-core/playwright` y etiquetas WCAG 2.0/2.1 A y AA:
  - 0 violaciones en `/`, `/reservar`, páginas legales, `/creditos` y accesos de cliente.
  - 0 violaciones graves o críticas en login y páginas del panel Dashild.
- Enlace “Saltar al contenido” como primer foco con teclado y `id="contenido"` en las páginas públicas y de cliente.
- `prefers-reduced-motion` desactiva animaciones, transiciones y scroll suave.
- Contraste ajustado en textos secundarios del área pública y del avatar/panel.
- Limitación upstream conocida: el sidebar de Dashild `0.1.0-alpha.19`/`alpha.20` genera avisos moderados `region` de axe (contenido fuera de landmarks). No es bloqueante y se corrige aguas arriba en el shell del panel.

## Lighthouse / Core Web Vitals (producción, móvil)

Medido con Lighthouse 13.9.1 contra https://booking.lidaka.xyz el 22 de diciembre de 2026:

| Página | Rendimiento | Accesibilidad | Buenas prácticas | SEO | LCP | CLS | TBT |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 90 | 100 | 100 | 100 | 1,9 s | 0,003 | 390 ms |
| `/reservar` | 90 | 100 | 100 | 100 | 0,9 s | 0,003 | 370 ms |

Medidas aplicadas: hero con `srcset` WebP y `fetchPriority="high"`, preload del hero y fuentes locales, fuentes `font-display: swap`, imágenes con dimensiones y `loading="lazy"`, y CSS crítico mínimo fuera del panel.

## Seguridad

- `pnpm audit --prod --audit-level high`: sin vulnerabilidades conocidas tras fijar `mysql2 >=3.27.0` en `pnpm-workspace.yaml`.
- Cabeceras de producción verificadas con `curl -I`: CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`.
- Matriz de autorización cubierta en `tests/unit/policies.test.ts`; `customer` recibe 404 en `/dashboard`.
- Límites de intentos adicionales para login, recuperación, verificación y restablecimiento en Better Auth, además de los límites por IP en PostgreSQL para reserva/registro/invitación/reprogramación.
- Modo demo: aislamiento fail-closed por `DEMO_ALLOWED_DB_HOSTS`, bloqueo de endpoints auth sensibles y de ascensos a owner, ficha del administrador demo inactiva, correos reales suprimidos, rate limiting adicional en escrituras/subidas, `noindex`/`robots.txt` sin indexación y reset solo ejecutable por la Scheduled Function (sin ruta pública). Cubierto por tests unitarios, de integración y E2E de demo.

## Scheduled Function en producción

- Recurso desplegado: `booking-notifications` con `schedule: "*/5 * * * *"` (confirmado vía API de Netlify).
- Logs de producción: ejecuciones correctas cada 5 minutos con `{"ok":true,"remindersQueued":0,"delivered":0}`, duración ~0,8 s y ~218 MB de memoria por ejecución.
- Uso de Netlify consultado el 22/12/2026: 4.165 / 125.000 invocaciones de funciones y 2.524 / 360.000 segundos de runtime en el ciclo, sin acercarse a los límites.

---

## BookingCore 1.0 — Estrategia de pruebas y gates (aprobada en auditoría)

> Lo anterior es el registro histórico verificado de la base. El plan objetivo para 1.0 está en [TODO.md](../TODO.md) (`BC-TEST-01`, `BC-REL-01`), [scope-1.0.md](scope-1.0.md) y ADR-001…004.

### Matriz de pruebas

- **Dominio/estados/snapshots:** matriz completa de transiciones por actor/tiempo/permiso; inicio anticipado, no-show con tolerancia, `interrupted`, finalización/liberación temprana, corrección de terminales con motivo/auditoría/revalidación; snapshots históricos/inmutables; condiciones combinadas/pack; errores con códigos. Unit + integración PG.
- **Disponibilidad/márgenes/horarios/DST:** reglas semanales/temporadas/excepciones/festivos/bloqueos/precedencia/contradicciones; buffers `Bpre/D/Bpost/G`, envelope, margen fuera de horario estricto sin recorte; DST primavera/otoño/ambiguas/inexistentes; impacto de cambios de agenda; migración horarios. Unit + integración + E2E.
- **Recursos:** requisitos múltiples/grupos/específicos, selección combinaciones, horarios/bloqueos/mantenimiento, resource-only; exclusivo GiST; **shared capacity por máximo de ocupación simultánea con barrido** probado con solapes parciales/cantidades/concurrencia; visibilidad.
- **Multiservicio/variantes/packs:** precedencia `StaffServiceVariant>StaffService>ServiceVariant>Service`, null vs 0, secuencias/márgenes/compatibilidad/orden, packs sum/fixed prorrateo exacto, divisibles/indivisibles, parcial/envelope/gaps/huecos compatibles, cotización/hash/versión/confirmación atómica, sin doble conteo.
- **Recurrencia/grupos:** reglas diaria/semanal/quincenal/mensual, límites 60/1 año, meses 29-31, conflictos preview, confirmación atómica todo-o-nada concurrente, occurrenceKey único, modificación una/siguientes/todas, pasado inmutable; `GroupSession` capacidad/seats/participantes/precios/mínimo solo aviso/asistencia/no-show/concurrencia cupo.
- **Concurrencia real PostgreSQL:** crear simultáneo staff; reprogramar simultáneo; cancelar vs crear; confirmar vs expirar; capacidad shared solapada; sesiones cupo; dos schedulers outbox; rollback/locks editor Dashild; versión/idempotencia/doble submit.
- **Auth/permisos/clientes/invitados:** registro/login/invitación/reset/verificación; vinculación/claim legacy/fusión dos cuentas/teléfonos compartidos; tokens/OTP/rate limit/proxy/anti-enumeración; MFA/step-up/sesiones; RBAC/roles custom/excepciones/IDOR/campos; verificación≠aprobación; bloqueo online conserva historial; privacidad/export/anonimización/restore reaplica redacción; CSV seguridad.
- **Notificaciones/outbox:** outbox atómico, claim `SKIP LOCKED`/lease/retry/DLQ, crash entre commit y dispatch, superseción de obsoletos, recordatorios múltiples (24h/30min default), series/sesiones/waitlist, plantillas ES/EN var allowlist/sanitización/preview/reset, tokens fuera del outbox, semántica at-least-once documentada.
- **Calendario/dashboard/informes:** timeline staff/recursos, eventos items/sessions/blocks/margins/capacity/conflicts, drag/resize/create/change staff-resource vía quote/casos de uso/locks/permisos/rollback visual, rango/DST/paginación/N+1; dashboard widgets por rol/preferencias/fórmulas sin doble conteo/timezone/previsto vs realizado vs cobrado `—`; informes permisos/filtros/CSV+PDF ES/EN/límites/auditoría.
- **i18n/a11y/móvil:** claves ES/EN completas, panel usuario vs negocio/formato/timezone/moneda, emails/plantillas; axe WCAG A/AA en páginas/panel/calendario, teclado/foco/contraseña, 320–430px, operaciones esenciales móvil sin drag, cross-browser Chromium/Firefox/WebKit.
- **Instalación/actualización/recuperación:** build/CI; instalación limpia y upgrade/rollback/restore en **Netlify y Docker/VPS**; migración expand/backfill/contract con legacy honesto; scheduler/email Resend+SMTP; backup/restore con reaplicación de redacciones; inventario/healthchecks; dos plantillas E2E/axe/build; demos protegidas.
- **Rendimiento/seguridad:** datasets sintéticos (p. ej. miles de reservas/staff/recursos), ausencia N+1 (contar queries), límites de tiempo/memoria paginación, pruebas de carga/estrés moderadas, `pnpm audit --prod --audit-level high`, escaneo de secretos/PII, revisión de dependencias/licencias.

### CI, regresión y recuperación

- CI obligatoria en PR: `dashild doctor`, lint, typecheck, unit, integration PostgreSQL real, build, audit, E2E, cross-browser; smoke de dos plantillas; fixtures legacy; golden tests de fórmulas/precios; contract tests Dashild A–D; pruebas de fallo/rollback/restore.
- Gates de release: P0 seguridad/integridad; ADR/constraints; Dashild A–D integradas; funcionalidad 1.0 completa congelada; concurrencia/anti-doble-reserva; E2E/a11y/móvil/rendimiento; ES/EN; dos plantillas; instalación/upgrade/restore Netlify+Docker; docs ES/EN; licencias/NOTICE/assets/legal; demos limpias; aprobación expresa Daljomar.
- No se declara 1.0 hasta cumplir todos los gates; implementación requiere autorización adicional separada de esta consolidación documental.
