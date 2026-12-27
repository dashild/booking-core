# Seguridad, roles y límites

## Autenticación

- Better Auth con Prisma/PostgreSQL y una única sesión por navegador.
- `owner:create` es la única vía para crear el primer propietario; no existe ruta pública para crear roles altos. Los administradores pueden otorgar el rol `owner` a un miembro del personal desde **Personal → Acceso al panel**, con invitación por correo y protección para no eliminar al último administrador.
- El registro público de clientes está controlado por `BusinessSettings.publicRegistration` y se activa o desactiva en **Dashboard → Configuración → Reservas**.
- El endpoint HTTP de sign-up de Better Auth permanece desactivado: el registro de clientes es una Server Action que valida, limita intentos y crea `User`, `Account` y `Customer` en una transacción.
- Las cuentas invitadas por el panel usan un token aleatorio hasheado en la tabla `Verification`, con caducidad de 48 h. Al activar la cuenta se crea la contraseña y se verifica el email.
- La vinculación automática de un `Customer` a una cuenta nunca usa solo la coincidencia de correo: una cuenta nueva crea su propia ficha y las fichas legacy (`legacy_unverified`) quedan sin vincular hasta una reclamación verificada (OTP al contacto o reserva con correo verificado) y, si hay ambigüedad, revisión manual del propietario/recepción. La vinculación manual desde el panel exige cuenta verificada y contacto de correo verificado; la fusión de dos cuentas requiere identidad comprobada y confirmación OTP de ambos titulares, dejando auditoría (`CustomerMerge`) y tombstone (`mergedIntoId`). Nunca se vincula por teléfono.
- Las contraseñas tienen un mínimo de 12 caracteres. La recuperación y la verificación usan enlaces de un solo uso enviados por Resend.
- Los enlaces con token de verificación, recuperación o invitación no se registran completos en los logs de la aplicación.
- **MFA administrativo y passkeys (`BC-AUTH-01`):** Better Auth `1.7.32` con plugin `twoFactor` (TOTP) más códigos de recuperación de un solo uso almacenados como hash HMAC-SHA256 en `RecoveryCode` (nunca en claro ni con cifrado reversible; se muestran una vez al activar; backup codes internos del plugin vaciados). Passkeys/WebAuthn implementadas con `@better-auth/passkey` `1.7.32` (`PASSKEY_RP_ID`/`PASSKEY_ORIGIN` configurables, migración `20261226140000_h4_passkeys`, `model Passkey @@map("passkey")`): registro y gestión en `/dashboard/seguridad` con sesión fresca, login con passkey en panel y área cliente, auditoría `security.passkey_registered/removed/signed_in` + alertas sin exponer `credentialID`/claves. `BusinessSettings.requireMfa` sigue obligando el enrolamiento TOTP al personal no-cliente (la passkey es método adicional, no sustituye TOTP); el step-up exige contraseña actual + TOTP o código de recuperación si MFA está activa. Pendiente prueba con autenticador físico/E2E virtual authenticator.

## Matriz de autorización

| Recurso / acción | owner | receptionist | staff | customer |
| --- | --- | --- | --- | --- |
| Servicios: leer | Sí | Sí | Sí | No |
| Servicios: crear/editar | Sí | No | No | No |
| Clientes: leer/crear/editar | Sí | Sí | No | No |
| Cuentas de cliente: invitar/vincular/desvincular | Sí | Sí | No | No |
| Personal: leer | Todos | Todos | Solo su fila | No |
| Personal: crear/editar | Sí | No | No | No |
| Reservas: leer | Todas | Todas | Solo las suyas | Área `/cuenta` propia |
| Reservas: cambiar estado | Sí | Sí | Sí | No en panel |
| Reservas: reprogramar | Sí | Sí | Sí (propias) | Solo propias si la política lo permite |
| Notificaciones: ver y reenviar | Sí | Sí | No | No |
| Calendario | Sí | Sí | Sí | No |

El acceso a `/dashboard` devuelve 404 para `customer`. Las acciones del panel se resuelven en servidor con el cliente Prisma aplicado al ámbito de la política; el navegador no envía `where` ni el ámbito. Las reservas propias del cliente se comprueban siempre contra el `customerId` vinculado al usuario de la sesión.

La matriz está cubierta por `tests/unit/policies.test.ts`, `tests/integration/rbac.integration.test.ts`, las pruebas de integración de propiedad/acciones y los E2E de cliente y panel.

### RBAC canónico (BC-RBAC-01)

- `User.role` (clave de `Role`) es la única fuente de autorización; `Staff.panelRole` solo es un espejo de presentación.
- `Role`/`RolePermission`/`UserPermission` guardan roles integrados (seed) y personalizados, catálogo de permisos y excepciones individuales `allow`/`deny`. Precedencia: **deny > allow > permisos del rol > flag de negocio**; un permiso desconocido se ignora y se deniega por defecto.
- El evaluador puro `src/domain/rbac.ts` y `loadAuthorization`/`requireUserPermission` se usan en `getCurrentUser` (permisos de sesión), en los casos de uso de dominio y en el adaptador `policies.ts` de Dashild; no existe un segundo RBAC. Los permisos de campo/contacto/notas/merge/bloqueo se aplican en hooks/casos de uso y el adaptador oculta columnas/campos no permitidos.
- `BusinessSettings.allowStaffOtherAgendas` concede a `staff` `booking.view_others` y `calendar.view_others` (ver/agendas y citas de otros) salvo excepción `deny`.
- La gestión de roles/excepciones está disponible en el dominio (`createCustomRole`, `updateCustomRolePermissions`, `deleteCustomRole`, `assignUserRole`, `setUserPermissionException`, `removeUserPermissionException`); su UI se integrará con la pantalla de seguridad de `BC-AUTH-01`.
- **Guardas de escritura Dashild (BC-SEC-06):** el runtime envuelve `save/remove/relationAction/relationMutation/relationImportCsv/importCsv/exportCsv` con una denylist fail-closed de modelos de dominio/fundacionales (`Booking`, `BookingItem`, `Allocation`, `Hold`, `GroupSession`, `Enrollment`, `Series`, `Schedule*`, `StaffService`, `Pack`, `Resource`, `Waitlist`, `NotificationMessage`, `User`), allowlist de campos genéricos para `Customer`/`Staff`/`Service`, rechazo de nested writes y de campos congelados/importes, y allowlist de relaciones (`Staff:services` con `staff.manage`; `Staff.user` y relaciones de `Booking` bloqueadas). El CSV genérico (import/export) y el borrado genérico quedan deshabilitados; las mutaciones críticas pasan por casos de uso de dominio.

## Límites de intentos

| Flujo | Límite | Almacenamiento |
| --- | --- | --- |
| Reserva pública | 20 intentos / 15 min por IP | `RateLimitEvent` (PostgreSQL) |
| Registro público de cliente | 10 / 30 min por IP | `RateLimitEvent` (PostgreSQL) |
| Aceptar invitación | 10 / 30 min por IP | `RateLimitEvent` (PostgreSQL) |
| Reprogramar desde `/cuenta` | 20 / 15 min por IP | `RateLimitEvent` (PostgreSQL) |
| API de Better Auth (global) | 100 peticiones / 60 s por IP | PostgreSQL (`RateLimitEvent` compartido) |
| Inicio de sesión (IP) | 20 / 60 s | PostgreSQL (`RateLimitEvent` compartido) |
| Fallos de inicio de sesión (cuenta+IP) | 5 / 5 min y 8 / 30 min | PostgreSQL (`RateLimitEvent` compartido) |
| Fallos de inicio de sesión (cuenta) | 15 / 15 min entre IPs | PostgreSQL (`RateLimitEvent` compartido) |
| Solicitud de recuperación / envío de verificación | 5 / 15 min | PostgreSQL (`RateLimitEvent` compartido) |
| Restablecer contraseña | 10 / 15 min | PostgreSQL (`RateLimitEvent` compartido) |
| Cambio de contraseña / correo (Better Auth) | 5 / 15 min | PostgreSQL (`RateLimitEvent` compartido) |
| Endpoints MFA (`/two-factor/*`) | 5 / 60 s por IP (verificación de login 15 / 60 s) | PostgreSQL (`RateLimitEvent` compartido) |
| Reautenticación/step-up | 10 / 15 min por usuario | PostgreSQL (`RateLimitEvent` compartido) |
| Acciones MFA del panel | 10-20 / 15 min por usuario | PostgreSQL (`RateLimitEvent` compartido) |

Los límites de Better Auth y de los formularios usan el mismo almacén atómico en PostgreSQL (`RateLimitEvent` + advisory lock), por lo que se comparten entre instancias/serverless. El login añade backoff por cuenta+IP y por cuenta sobre los fallos, sin contar intentos correctos. En modo `TRUST_PROXY="proxy"` es obligatorio declarar `TRUSTED_PROXY_IPS`; sin esa lista se falla cerrado a `local` y se ignora `X-Forwarded-For`/`X-Real-IP`. Las mutaciones MFA (`enable`, `disable`, `generate-backup-codes`, `get-totp-uri`) están bloqueadas por HTTP y solo se ejecutan desde Server Actions auditadas; `verify-totp`/`verify-backup-code` por HTTP solo se permiten en el reto de login con cookie `two_factor` y sin sesión. Las sesiones tienen límite absoluto desde `Session.createdAt` según `BusinessSettings.sessionMaxAgeDays` además del refresco deslizante, y `maxConcurrentSessions` se aplica con advisory lock por usuario.

## Cabeceras y transporte

`next.config.ts` envía en todas las respuestas:

- `Content-Security-Policy`: `default-src 'self'`, scripts/estilos propios e inline (Next.js los necesita), imágenes `https:` para permitir logos externos configurados, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` y `frame-ancestors 'none'`. En desarrollo se añaden `unsafe-eval`, `ws:` y `wss:` para HMR.
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
- `Strict-Transport-Security` con `max-age` de dos años.

`poweredByHeader` está desactivado y las cookies de sesión de Better Auth son `HttpOnly` y `SameSite=Lax`; en producción, sobre HTTPS, se marcan `Secure`.

## Secretos y operación

- `.env*` está ignorado; solo se versiona `.env.example`.
- Usa una `RESEND_API_KEY` de producción distinta de la de desarrollo. La clave local puede apuntar a una cuenta de pruebas; no la reutilices en Netlify.
- `BETTER_AUTH_SECRET` debe ser un valor aleatorio de al menos 32 bytes y diferente por entorno.
- La base de datos de producción se configura en variables de Netlify; las migraciones se ejecutan con `DIRECT_URL`.
- No publiques el panel de demo con credenciales de propietario reales: para una demo comercial crea un usuario con permisos limitados o un entorno separado.
- Consulta [operaciones](operations.md) para backups, restauración y monitorización.

---

## BookingCore 1.0 — Seguridad y privacidad objetivo (auditoría cerrada)

> La sección anterior describe la seguridad de la base implementada. Esta sección consolida requisitos aprobados y P0 pendientes; detalle en [ADR-002](adr/ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md) y tareas `BC-SEC-*`, `BC-RBAC-01`, `BC-AUD-01`, `BC-CLIENTS-01`, `BC-PRIV-01`, `BC-AUTH-01` en [TODO.md](../TODO.md).

### Hallazgos P0 actuales (mitigación inmediata, sin esperar refactor)

1. **Acceso a reservas por `reference` pública:** `/reservar/confirmacion?ref=...` muestra nombre/servicio/profesional/fecha/precio sin autenticación ni rate limit. Sustituir por `BookingAccessToken` hasheado/TTL/revocable/scoped a la reserva; confirmación sin PII sin token; gestión de invitado por enlace/OTP seguro.
2. **Reutilización de ficha por teléfono no verificado:** la reserva pública busca/reutiliza `Customer` por teléfono único y el teléfono no prueba identidad; un tercero podría asociar reservas/historial ajeno. Migrar a `CustomerContact` sin unicidad global, permitir teléfonos compartidos y no reutilizar ficha por teléfono sin verificación.
3. **Vinculación manual/legacy no verificada:** `linkCustomerAccount` permite vincular cuenta por email no verificado; un enlace a correo histórico no verificado no acredita titularidad; no auto-vincular historial legacy; claim por reserva/ficha con evidencia/OTP/revisión; fusión de dos cuentas solo con identidad comprobada y confirmación de ambos titulares.
4. **Cabeceras proxy y rate limiting:** `clientIp()` confía en `x-nf-client-connection-ip`/`cf-connecting-ip`/`x-forwarded-for` sin validar proxy; en VPS/Docker permite spoofing. Configurar `TRUST_PROXY`/redes de confianza, usar IP de socket/proxy confiable, rate limit compartido (PostgreSQL/Redis) y anti-enumeración. Límites de Better Auth en memoria no se comparten entre instancias.
5. **Notificaciones no transaccionales:** creación de reserva/evento y notificación fuera de la misma transacción; entrega síncrona en la petición; `deliverPendingNotifications` sin claim/lease; riesgo de pérdida/doble envío; tokens podrían quedar en mensajes. Implementar outbox transaccional, claim atómico/lease/retry/DLQ, superseción/versión, tokens fuera del cuerpo almacenado/preview/logs, scheduler único autenticado/idempotente y semántica **at-least-once** del proveedor documentada (nunca exactly-once garantizado).
6. **Vulnerabilidades OTP y tokens:** OTP corto requiere límite atómico de intentos, backoff, invalidación tras N fallos, hash+CSPRNG, TTL/uso único, comparación constante y respuestas/tiempos uniformes; tokens de acceso con hash, TTL, revocación/rotación, scope estricto.
7. **Protección CRUD/relaciones Dashild:** las políticas de recurso no garantizan invariantes de negocio; retirar recursos críticos del CRUD genérico, guardar adaptadores (`save/delete/relationAction/import`) con allowlist/denylist y aplicar autorización de dominio por caso de uso. DSH-A completa (incluida integridad de formularios/datos) es P0; autorización sobre valores finales; compatibilidad no justifica mantener inseguridad.

### Requisitos aprobados

- **Verificación ≠ aprobación comercial:** invitado verifica correo/OTP (enlace/OTP configurable) y la reserva sigue pendiente si requiere aprobación manual/`autoConfirm=false`; holds con `verificationExpiresAt`/`pendingExpiresAt`/`expiresAt` y expiración perezosa+scheduler; no extensión indefinida.
- **Bloqueo online granular:** bloquea nuevas reservas online con motivo/duración opcional/permiso/auditoría; conserva login/historial/gestión de reservas existentes y permite reservas administrativas autorizadas; no confundir con `Customer.active`.
- **RBAC canónico en dominio:** roles personalizados, permisos, excepciones individuales grant/deny, `staff` otras citas/agendas solo si el negocio lo autoriza, permisos de campo/contacto/historial/notas internas/export/merge/bloqueo; `User.role` fuente única; adapter Dashild delega en el mismo evaluador; no dos RBAC.
- **MFA opcional para todo el personal** (TOTP + códigos de recuperación de un solo uso con hash HMAC-SHA256 en `RecoveryCode`, mostrados una vez y con backup codes internos del plugin vaciados + passkeys WebAuthn vía `@better-auth/passkey` 1.7.32 con `PASSKEY_RP_ID`/`PASSKEY_ORIGIN`, registro con sesión fresca y login panel/cliente) con política de negocio que pueda exigirla: `requireMfa` obliga el enrolamiento TOTP al personal no-cliente (la passkey no sustituye TOTP); **reautenticación/step-up** para operaciones críticas (merge, bloqueo, export, anonimización, roles/permisos, overrides precio/duración, notas según política) exigiendo contraseña + TOTP/código de recuperación si MFA está activa; gestión/revocación de sesiones activas (listar, cerrar una/todas, revocar en cambios sensibles, alertas). Pendiente prueba con autenticador físico/E2E virtual authenticator.
- **Auditoría append-only y redactable (`BC-AUD-01`):** eventos completos con actor real (rol/canal/usuario), old/new sanitizado allowlist (sin notas, contacto ni tokens), motivo; inmutabilidad por triggers y permisos `audit.view`/`audit.redact`; redacción PII controlada con `AuditRedaction`, tombstone HMAC-SHA256 y evento `audit.redacted`; sin cascada destructiva (el borrado de una reserva solo anula `bookingId`); vistas panel (`/dashboard/audit`) y cliente (`/cuenta/citas/[id]` con `customerVisible` y ownership); notas internas separadas.
- **Privacidad/derechos:** exportación de datos, rectificación verificada, `PrivacyRequest`, anonimización conservando reservas/importes/estadísticas/auditoría no-PII, retención programada/dry-run, consentimientos versionados; mapa de PII en BD/eventos/snapshots/notificaciones/outbox/idempotencia/tokens/media/logs/proveedores/backups; backups cifrados/offsite y reaplicación de redacciones tras restore; exportación completa del negocio sin bloqueo por licencia.
- **Seguridad de entrada/abuso:** validación server-side, límites de import/export/OTP/auth, CSV injection, XSS en plantillas (variables allowlist/HTML sanitizado), rate limits compartidos, cabeceras CSP/HSTS ya existentes, media sin EXIF/PII, logs sin tokens/PII. Matiz H6: `onRequestError` todavía no redacta URLs/tokens en `error.message` (residual B9, ver sección H6).
- **Legal/licencias:** EULA/licencia, `LICENSE`/`THIRD_PARTY_NOTICES`, OFL/MIT/Apache, sustituir fotos Unsplash en plantilla comercial, revisión GDPR/LOPDGDD/DPA/retención/consumo/marcas antes de comercializar.

### Criterios verificables

- Ningún endpoint/acción permite leer/modificar datos sin permiso/ownership/token válido; tests IDOR por rol/registro/campo; sin PII por referencia; tokens/OTP no expuestos en logs/outbox/respuestas.
- Sin dobles reservas ni sobrecapacidad: GiST staff/exclusivo, barrido max simultáneo shared, contador/lock sesión, locks ordenados/idempotencia/versión; pruebas de concurrencia real.
- Sin corrupción: constraints FKs/CHECK/GiST/contadores, migración expand/backfill/contract legacy honesta, snapshots inmutables, auditoría append-only; rollback/backup probado.
- Sin pérdida de notificaciones: outbox atómico/claim/lease/reintentos/DLQ/superseción; semántica at-least-once documentada; reenvío seguro.
- Privacidad: export completo, anonimización sin romper estadísticas/auditoría y sin login/tokens residuales, restore reaplica redacción; tests de residuos PII.
- Gates en [TODO.md](../TODO.md) H1/H7 y `docs/quality.md`.

---

## Estado H6 — Endurecimiento de seguridad y riesgos residuales (2026-12-27, working tree)

> Revisión independiente de seguridad H6 **sin bloqueantes ni críticos**. Evidencia de pruebas y estáticos en [quality.md](quality.md); runbooks operativos en [ops-cli.md](ops-cli.md) e [installation.md](installation.md). Sin commits, tags ni release publicada; los residuales siguientes deben revisarse antes de comercializar/1.0.

### Controles implementados

- **Healthcheck fail-closed (`GET /api/health`):** requiere `Authorization: Bearer <OPS_HEALTH_TOKEN>` comparado en tiempo constante; sin token, token incorrecto o sin `OPS_HEALTH_TOKEN` configurado responde **404** sin revelar el endpoint. La CLI (`ops:doctor`/`ops:bootstrap`/`ops:health`) valida >= 24 caracteres (ausente/corto = aviso/`degraded`; placeholder conocido = error) y rechaza placeholders (`cambia_*`, `REPLACE_ME`, `changeme`). Respuesta JSON sin PII/credenciales (`Cache-Control: no-store`), `200` con `ok|degraded` o `503` si BD/esquema fallan. Detalle en [ops-cli.md](ops-cli.md) e [installation.md](installation.md).
- **Backups y restore (`ops:backup`/`ops:restore`):** `pg_dump --format=custom --no-owner --no-privileges` con credenciales por `PGPASSWORD` (no en `argv`), checksum SHA-256 junto al archivo (modo `0600`) y cifrado AES-256-GCM `BCBK1` opcional con `BACKUP_ENCRYPTION_KEY` >= 16 sin placeholder (el `.sha256` se calcula sobre el archivo cifrado final y el texto plano temporal se elimina). `ops:restore` exige destino explícito (`RESTORE_DATABASE_URL`/`--target-url`, nunca `DATABASE_URL` implícito), `--yes` + `--confirm <base>` (o `OPS_CONFIRM=<base>`), rechaza bases de sistema y compara el destino con `DATABASE_URL` **y** `DIRECT_URL` (si coincide con cualquiera exige `--replace-active` en ventana autorizada). Verifica `<backup>.sha256` si existe (mismatch o malformado abortan; ausencia avisa `backup_checksum_missing`), autentica GCM (clave incorrecta falla) y en `--dry-run` **no crea la base destino, no conecta a PostgreSQL ni descifra a disco** (solo valida archivo/checksum/cabecera-GCM/herramientas/plan); el descifrado a temporal privado y `CREATE DATABASE` ocurren solo en ejecución real. Tolerancia estricta de errores `pg_restore` (solo `transaction_timeout` exacto y la forma acotada `does not exist, skipping`; cualquier otro error aborta, incluso con status 0). Timeouts: probe 5 s, `pg_dump` 30 min, `pg_restore --list` 60 s y `pg_restore` real 30 min. Tras restaurar se ejecutan migraciones si procede, `privacy-restore --apply` y `db:verify`.
- **Guardas de demo (seed/cleanup/reset):** `scripts/seed-demo.ts` exige `DEMO_SEED=true` **y** `DEMO_MODE=true` y llama `assertDemoDatabaseIsolation()`; `scripts/cleanup-demo.ts` exige `DEMO_CLEANUP=true`, `DEMO_MODE=true` y aislamiento siempre, es consciente de plantilla (`--template` > `DEMO_TEMPLATE_SLUG` > ambas) y **solo elimina una plantilla si `BusinessSettings` acredita el slug y al menos 2 marcadores ficticios**, omitiendo las demás; `demo:reset` revalida `DEMO_MODE`/aislamiento/credenciales en dominio. `demoStaffChangeError` es fail-closed: si `DEMO_MODE=true` con credenciales demo ausentes/inválidas bloquea cualquier cambio de personal. Se mantienen supresión de correos reales, bloqueo de endpoints auth sensibles y ascensos a owner, ficha admin inactiva, rate limits de escritura/subida, `noindex`/`robots.txt` y reset solo por Scheduled Function (sin ruta pública). `DEMO_ALLOWED_DB_HOSTS` es obligatorio y falla cerrado si falta o no coincide el host.
- **Exportación/importación de negocio:** excluye cuentas/auth (`User`, sesiones, tokens, passkeys, recovery codes, `Role*`, `UserPermission`), outbox/notificaciones internas, rate limits, holds/idempotencia, ledger de privacidad/auditoría, CSV staging/tokens y campos prohibidos (`*UserId`/`*ById`, tokens, secretos, hashes). Exige actor `settings.manage` o `system` de operación y audita `business.exported`/`business.imported` sin PII. La exportación crea directorios `0700` y ficheros `0600` (respetando umask) porque el paquete contiene PII; **no cifra** el contenido (proteger directorio/transporte). La importación valida manifiesto/checksums/referencias/campos prohibidos y aplica límites duros `BUSINESS_IMPORT_LIMITS` (manifiesto 5 MiB, NDJSON/entidad 200 MiB, línea 2 MiB, 500.000 registros/entidad, media total 1 GiB, 2 MiB/fichero, 10.000 elementos), comprobando tamaño antes de leer si hay `stat` y revalidando en memoria; si se superan se rechaza **sin escribir**, y toda la importación es transaccional. No depende de licencia/mantenimiento activos.
- **Plantillas validadas:** solo se cargan manifiestos registrados en `src/templates/registry.ts` que cumplen `TemplateDefinition` (slug, semver, locales, tokens de tema permitidos, assets locales, SEO/seed/features, `copyNamespace`); el slug de selección tiene CHECK en BD (`20261227100000_h6_template_slug`). La plantilla solo aporta presentación/copy/assets/seed, nunca dominio, validaciones críticas ni Server Actions; selección `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia`. Los tokens de tema derivan contraste WCAG y los tokens semánticos de estado se validan en `tests/unit/accessibility-tokens.test.ts`. Procedencia/licencias de assets en [asset-provenance.md](asset-provenance.md), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) y [LICENSE-DRAFT.md](../LICENSE-DRAFT.md) (borrador no vinculante).
- **CI y Docker:** CI de GitHub Actions ejecuta `dashild doctor`, lint, typecheck, unit, integración PostgreSQL, build, audit y E2E; Dockerfile multi-stage Node 22/pnpm con usuario no root `node`, `next start`, healthcheck y sin volumen de media (`MediaAsset` en PostgreSQL); `docker-compose.yml` con PostgreSQL 16 local y app en `127.0.0.1`; configuración de entorno fuera del repo y secretos redactados por la CLI ops. Detalle y límites de plataforma en [installation.md](installation.md) y [ops-cli.md](ops-cli.md).

### Riesgos residuales H6 (pendientes, no bloquean desarrollo pero sí revisión antes de 1.0/comercializar)

| ID | Riesgo | Recomendación / estado |
| --- | --- | --- |
| **M8** | `DEMO_ALLOWED_DB_HOSTS` valida solo el hostname, no el nombre de base: en un mismo host PostgreSQL otra base podría pasar el guard si se configura mal el entorno. | Validar también identidad de base (nombre/esquema o allowlist `host/base`) antes de seed/cleanup/reset; usar base/instancia dedicada, backup previo y verificar nombre exacto en el runbook. Pendiente. |
| **B3** | `ops:restore` ejecuta `pg_restore` sin `--single-transaction`: un fallo a mitad puede dejar la base destino parcialmente restaurada. | Restaurar siempre en base aislada con backup previo; evaluar `--single-transaction`/estrategia equivalente compatible con `--clean --if-exists` y documentar limpieza/reintento del destino; nunca sobre base activa sin ventana. Pendiente. |
| **B6** | La unidad systemd del scheduler pasa `SCHEDULER_SECRET` en el `argv` de `curl`, visible para usuarios del host en la lista de procesos. | Evitar el secreto en argumentos: usar `curl --config`/archivo de cabecera con permisos `0600` o wrapper que lea el entorno y envíe la cabecera sin exponerla en `argv`; restringir acceso al host y rotar el secreto si se sospecha exposición. Pendiente. |
| **B7** | CI usa GitHub Actions por tag mayor (`@v4`) y `docker-compose.yml`/CI usan imagen `postgres:16`/`postgres:16-bookworm` sin digest: menor reproducibilidad y superficie de cadena de suministro. | Fijar Actions a SHA completo de commit (con actualización automatizada Dependabot/Renovate), fijar imágenes por digest (`@sha256:...`) y mantener auditoría/actualizaciones controladas. Pendiente. |
| **B9** | `src/instrumentation.ts` (`onRequestError`) registra `error.message` (hasta 500 caracteres) sin redactar URLs, tokens o datos sensibles; `request.path` sí elimina la query, pero el mensaje puede filtrar secretos. | No afirmar que los logs están libres de secretos; redactar/sanear URLs, tokens y patrones sensibles antes de registrar (o registrar solo código/clase sanitizada), revisar acceso/retención de logs en Netlify/Neon y pruebas de fuga. Pendiente; afirmaciones de docs corregidas. |

- **Otros pendientes legales/operativos:** `BC-LIC-01` (revisión legal/DJ de `LICENSE-DRAFT`/EULA, sustitución de fotos Unsplash, textos OFL completos, copyrights/autoría y revisión de los 7 hallazgos `review` del inventario) no paraliza desarrollo técnico pero bloquea comercialización; staging real Netlify/Docker/VPS, restore drill/RPO-RTO, SMTP real y autenticador físico real siguen pendientes; H5 (`BC-CAL-01`, `BC-DASH-01`, `BC-REP-01`, `BC-A11Y-01`) y H7 (`BC-TEST-01`, `BC-REL-01`, `BC-PUB-01`) abiertos.
