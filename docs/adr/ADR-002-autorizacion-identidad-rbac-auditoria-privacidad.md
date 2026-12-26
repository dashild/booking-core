# ADR-002 — Autorización, identidad, RBAC, auditoría y privacidad

**Estado:** aprobado técnicamente por Jaime/BookingCore (2026-12-25); implementado el núcleo P0 (RBAC, identidad, tokens, outbox, guardas). Pendiente validación legal de textos/retención/DPA y firma de Daljomar/legal.  
**Prioridad:** P0 diseño. **Responsable:** Jaime/BookingCore + Daljomar (decisiones de negocio) + revisión legal.  
**Referencias:** rondas 1–5.1, 8, actas; `docs/security.md`, `docs/authentication.md`, `TODO.md` (`BC-SEC-*`, `BC-RBAC-01`, `BC-AUD-01`, `BC-CLIENTS-01`, `BC-PRIV-01`, `BC-AUTH-01`).

## Contexto

El modelo actual mezcla `User.role` con `Staff.panelRole`, usa políticas Dashild de recurso/CRUD como principal protección, carece de RBAC configurable/permisos de campo, expone reservas por referencia pública, reutiliza fichas por teléfono no verificado, vincula cuentas por email no verificado, confía en cabeceras proxy para rate limit y tiene auditoría limitada/mutable. Hay obligaciones de privacidad/portabilidad/anonimización.

## Decisiones aprobadas

### Identidad y cuentas

- `User` (Better Auth, email único/verificado, rol base) y `Customer` (ficha de negocio) separados, 1:1 opcional vía `Customer.userId`; puede haber `Customer` sin cuenta y `User customer` sin ficha (se completa perfil). `Staff`/`User` backoffice separados de `Customer`.
- Roles/permisos configurables: roles built-in + **roles personalizados** y **excepciones individuales** grant/deny con precedencia definida; permisos por operación/recurso/campo (`customer.view_contact/edit/history/internal_notes`, `merge`, `block_online`, `export`, `anonymize`, `import`, `reporting.financial`, `booking.override_*`, `staff.manage_others`, etc.); `staff` gestiona sus citas y las de otros solo si el negocio lo autoriza; `owner`/`receptionist`/`staff` según matriz; `customer` solo sus datos/reservas con scope.
- **Fuente única de autorización en dominio**: `Actor`/`PolicyEngine` puro, evaluador de permisos independiente de Dashild/Next; Dashild policies son adaptador que llama al mismo evaluador; `User.role` deja de duplicarse en `Staff.panelRole` como fuente de verdad (eliminar/derivar tras migración).
- **`CustomerContact` (phone/email) sin unicidad global**: teléfonos compartidos/familias; no identidad; reserva invitado no reutiliza ficha por teléfono; duplicados heurísticos, nunca auto-merge por teléfono.
- **Vinculación/claim**: auto-vinculación solo email verificado + único match para registros creados en flujo verificado; ficha/historial legacy `legacy_unverified` no se vincula automáticamente por enlace a correo actual ni por email verificado; claim por reserva/ficha con evidencia/OTP/revisión manual según ambigüedad; panel link exige verificación/evidencia/auditoría; cambio de email con verificación; nunca auto-exponer historial ajeno.
- **Fusión de clientes**: manual, auditada, en transacción/locks/idempotencia; conserva reservas/enrollments/consentimientos/notas/campos/alias; un solo `User` vinculado; **dos cuentas registradas solo con identidad comprobada y confirmación de ambos titulares** (o proceso legal/soporte autorizado con verificación de ambos); no transferir historiales privados sin comprobación; revocar sesiones/tokens de la absorbida; `mergedInto`/tombstone.
- **Reservas para terceros** (desactivadas por defecto): separar `bookedBy` (titular/pagador) de beneficiario/participantes (`beneficiaryCustomerId`/datos mínimos o `EnrollmentSeat`); titular gestiona su reserva; beneficiario accede tras verificar identidad; notificaciones/privacidad limitadas; sin campos clínicos/salud en 1.0.
- **Bloqueo online**: bloquea nuevas reservas online con motivo/duración opcional/permiso/auditoría; conserva login, historial, gestión de reservas existentes; reservas administrativas autorizadas permitidas (según política); no reutilizar `Customer.active` como bloqueo online.

### Invitados, OTP y tokens

- **Verificación de invitado por enlace o OTP** configurable; TTL corto, un solo uso, revocación, hash; **OTP**: CSPRNG, límite atómico de intentos por OTP/booking/contacto/IP, backoff/invalidación tras N fallos, comparación en tiempo constante, respuestas/tiempos uniformes, sin códigos/logs/hash expuestos, transacción en intentos concurrentes; reenvío limitado/invalida anteriores.
- **Verificación ≠ aprobación comercial**: `identityVerificationStatus` (`unverified/pending/verified/expired`) independiente del estado comercial; `autoConfirm=false`/aprobación manual permanece `pending_approval` tras verificar; holds `verificationExpiresAt`/`pendingExpiresAt`/`expiresAt` con caducidad configurable; expiración perezosa + scheduler; no confirmar automáticamente por verificar salvo regla expresa `autoConfirm` + verificación configurada; notificaciones separadas.
- **`BookingAccessToken`/guest access**: token aleatorio 32 bytes, hash SHA-256 en BD, propósito/scope estricto a booking, TTL/revocación/rotación/max usos, generado/rotado en el dispatch de la notificación; **nunca tokens en claro en outbox/notificaciones guardadas/logs/previews/snapshots**; enlace enviado permite ver/gestionar solo esa reserva; revocación en cancelación/cierre/fusión/anonimización/cambio contacto; confirmación pública por `reference` no muestra PII sin token.
- Protección enumeración: mensajes genéricos, tiempos uniformes, rate limits por IP+identificador, no revelar existencia de email/teléfono/cliente; `getClientIp` con proxy de confianza configurable (Netlify/VPS) sin confiar en headers arbitrarios; rate limit compartido (PostgreSQL/Redis); protección abuso demo/CSV/OTP/auth.

### Autenticación administrativa y sesiones

- **MFA opcional para todo el personal** (TOTP + códigos de recuperación de un solo uso con hash HMAC-SHA256 en `RecoveryCode` + passkeys WebAuthn vía `@better-auth/passkey` 1.7.32; ver addendum 2026-12-26); política del negocio que pueda exigirla; **reautenticación/step-up** para operaciones críticas (merge, bloqueo, export, anonimización, cambios rol/permisos, overrides precio/duración, acceso a notas según política) usando MFA si está activada; registrar métodos/uso/fallos; recuperación segura.
- **Sesiones activas**: listar/revocar una o todas (IP/UA/última actividad), límite/TTL, rotación, revocar en cambios de contraseña/email/rol/permisos/unlink/merge/anonimización/bloqueo, alertas de seguridad; cookies HttpOnly/Secure/SameSite; tokens no expuestos a JS; comprobar sesión en BD; `/dashboard` inaccesible para customer; cuentas admin no se crean por registro público (bootstrap CLI/invitación equipo).

### Pruebas de permisos y operaciones críticas

- RBAC por operación/registro/campo en dominio; Dashild no es única barrera; guardas en adaptadores CRUD/relaciones (BC-SEC-06); intentos de bypass/IDOR fallan; operaciones críticas con permiso específico, motivo obligatorio, preview/confirmación, locks/idempotencia/auditoría, reautenticación/step-up, rate limit; fusionar/bloquear/exportar/anonimizar no accesibles por CRUD genérico; auditoría de accesos/ediciones de notas/contacto.

### Auditoría

- **Append-only** y separada de datos mutables; eventos completos: transiciones (`started/completed/interrupted/no_show/expired/status_corrected`), términos/condiciones (`terms_changed`, precio/duración/servicios/staff), agenda/maestros/configuración, fusión/bloqueo/privacidad/exportaciones; actor real (`customer/admin/staff/system` + userId/staffId/rol/requestId/canal cuando aplique), motivo, `oldValues/newValues` **allowlist sanitizada** (sin notas/PII completas/secretos/tokens/contraseñas), timestamps.
- **Redacción de PII**: procedimiento autorizado `AuditRedaction` con motivo/base legal/actor; reemplazo por marcador/hash irreversible conservando evento/orden/invariantes operativas y registrando la propia redacción; no update/delete ordinario; sin cascada destructiva; opción futura crypto-shredding; pruebas de integridad tras redactar.

### Privacidad, derechos y retención

- Mapa de PII: `Customer/CustomerContact/customFields/notas`, `User/Account/Session/Verification`, `Booking/customerNotes/internalNotes/reasons`, snapshots, `BookingEvent`, `NotificationMessage/BookingNotification` (recipient/subject/text/html), `idempotency`, `EnrollmentSeat`, `Waitlist`, `GuestAccessToken`, `MediaAsset`, logs/proveedores/backups/exportaciones.
- **Exportación** de datos del cliente (self-service verificado o personal con permiso, JSON/CSV/ZIP, auditoría, enlace temporal no-store), **rectificación** verificada, **`PrivacyRequest`** (solicitud/revisión/aprobación/ejecución, motivo/legal hold, auditoría), **anonimización** conservando reservas/importes/estadísticas/auditoría no-PII, redactando PII en live/eventos/notificaciones/outbox/idempotencia/tokens/media/backups/custom fields según política, revocando acceso/tokens; **retina/retención** programada con dry-run/auditoría; backups cifrados offsite y **reaplicación de redacciones/PrivacyRequests tras restore**; consentimientos versionados (servicio vs comercial) y evidencia de aceptación (no solo checkbox actual).
- Sin campos clínicos/salud en 1.0; notas internas separadas y con permisos; crear base legal/DPA con proveedores; clientes pueden exportar datos aunque terminen contrato/servicio.
- **Técnico vs legal**: el diseño técnico se implementa; plazos de retención, bases jurídicas, textos legales ES/EN, DPA, derechos/consumidores, menores/terceros, marcas/licencias deben validarlos especialistas legales antes de comercializar.

## Requisitos PostgreSQL/implementación

- FKs reales para `CustomerContact`, `BookingAccessToken`, `Consent`, `PrivacyRequest`, `CustomerMerge`, `AuditEvent`/eventos; constraints/unique/append-only (permisos/triggers); sin polimórficos sin FK; sanitización de auditoría en servidor; `expiresAt`/intentos OTP atómicos bajo lock/condición.
- Migración de `Customer.phone` a `CustomerContact`, `User.role` único, datos legacy marcados; no auto-vincular historial legacy; backfill de roles/permisos/owner.
- Tests: matrices RBAC/IDOR/campos/roles custom/excepciones; token/OTP/rate limit/proxy; claim/merge dual/identidades/teléfonos compartidos; verificación≠aprobación/holds; MFA/step-up/sesiones; auditoría/redacción/anonimización/restore; export/import; bypass CRUD/relations; ci.

## Decisiones técnicas cerradas e implementadas (2026-12-25)

- **RBAC:** `User.role` (texto con FK a `Role.key`) es la fuente única; `Staff.panelRole` es solo espejo. `Role`/`RolePermission`/`UserPermission` con catálogo de 40 permisos, roles integrados seed y personalizados, excepciones `allow`/`deny` (precedencia deny > allow > rol > `allowStaffOtherAgendas`), evaluador puro `src/domain/rbac.ts` compartido por dominio y adaptador Dashild. Permisos de campo/contacto/notas aplicados en hooks/recursos; UI de gestión de roles/excepciones pendiente con `BC-AUTH-01`.
- **Identidad y contactos:** `CustomerContact` normalizado sin unicidad global, `CustomerIdentityVerification`, `CustomerAccountLink`, `CustomerMerge`/`mergedIntoId`; registro crea ficha propia; claim por OTP/booking verificado con revisión en ambigüedad; vínculo manual con evidencia verificada; merge con locks/idempotencia y doble confirmación OTP para dos cuentas; `BookingAccessToken`/`GuestVerification` con hash, TTL, intentos atómicos y revocación.
- **Red/abuso:** `getClientIp` con `TRUST_PROXY`/redes confiables, rate limit compartido PostgreSQL (Better Auth y formularios), OTP con límite atómico, `SCHEDULER_MODE`/`SCHEDULER_SECRET` con endpoint externo autenticado e idempotencia.
- **Outbox e integridad de escrituras:** `NotificationMessage` transaccional con claim `SKIP LOCKED`, lease, backoff, DLQ/alerta, supersesión/versión, tokens fuera del outbox y semántica at-least-once; guardas `write-guards` fail-closed para CRUD/CSV/relaciones Dashild sobre modelos críticos y allowlists de campos/relaciones; hooks/casos de uso autorizan por el mismo RBAC.
- **Auditoría (`BC-AUD-01`):** `AuditEvent` ampliada (`actorRole`, `channel`, `customerVisible`, `redactedAt`, `redactionCount`) con snapshots old/new sanitizados por allowlist (sin notas/contacto/tokens/PII), actor real y motivo. `AuditRedaction` registra cada redacción; triggers PostgreSQL bloquean update/delete arbitrarios y permiten solo la redacción controlada o el `ON DELETE SET NULL` de `bookingId` (el evento nunca se elimina en cascada). La redacción usa tombstones JSON con HMAC-SHA256 irreversible y exige `audit.redact`; las vistas exigen `audit.view` (panel) o propiedad + `customerVisible` (cliente). `BookingEvent` legacy se mantiene.
- **Privacidad/derechos:** pendientes `BC-PRIV-01` (export/rectificación/PrivacyRequest/anonimización/retención/consentimientos versionados), dependiente de `BC-AUD-01`/`BC-CLIENTS-01`.

## Addendum de alcance BC-AUTH-01 (decisión vigente, 2026-12-26)

- **MFA 1.0 para personal:** TOTP mediante el plugin `twoFactor` de Better Auth `1.7.32` + **códigos de recuperación de un solo uso almacenados como hash HMAC-SHA256 en la tabla `RecoveryCode`** + **passkeys WebAuthn mediante `@better-auth/passkey` `1.7.32`** (upgrade `better-auth` `1.7.30` → `1.7.32`). Los códigos de recuperación nunca se guardan en claro ni con cifrado reversible; se muestran una sola vez al activar MFA; los backup codes internos del plugin de Better Auth se mantienen vaciados. Migraciones aditivas `20261226130000_h4_hashed_recovery_codes` (`RecoveryCode`) y `20261226140000_h4_passkeys` (`model Passkey @@map("passkey")`, con `credentialID`, `publicKey`, `counter >= 0`, `deviceType`, `backedUp`, `transports`, `aaguid`, FK a `User` e índices por `userId` y `credentialID`).
- **Passkeys/WebAuthn en 1.0:** `src/lib/auth.ts` configura `passkey({ rpID, rpName: "Booking Core", origin })`; `PASSKEY_RP_ID` y `PASSKEY_ORIGIN` son configurables (por defecto hostname/origen de `BETTER_AUTH_URL`; `PASSKEY_ORIGIN` admite URLs `http`/`https` separadas por coma). `passkeyClient()` se registra en `src/lib/auth-client.ts`.
  - **Registro y gestión:** desde `/dashboard/seguridad` con **sesión fresca** (la ceremonia exige sesión reciente; si no, la UI muestra aviso para reautenticarse), listar/renombrar/eliminar passkeys propias con comprobación de ownership y DTO minimizado (sin `publicKey` ni `credentialID`).
  - **Login:** botón de passkey en el login del panel y en el login del área cliente.
  - **Auditoría/alertas:** `security.passkey_registered`, `security.passkey_removed` y `security.passkey_signed_in` más `security.alert` en registro/eliminación/inicio/fallos de autenticación; `credentialID` se registra solo como hash SHA-256, nunca en claro, y no se exponen claves.
  - **`requireMfa` del negocio:** sigue exigiendo **TOTP** al personal no-cliente (no a cuentas `customer`); la passkey es un método de acceso adicional y no sustituye el enrolamiento TOTP obligatorio; el enrolamiento pendiente bloquea acciones críticas y redirige a la pantalla de seguridad.
  - **Step-up:** exige contraseña actual más TOTP o código de recuperación cuando el usuario tiene MFA activa.
  - **Límite verificado:** opciones/challenge, `Verification`, registro inválido, fallo de autenticación, invalidación de borrado y helpers de ownership/auditoría están cubiertos por pruebas; el **E2E con autenticador virtual WebAuthn/CDP está verificado** (`tests/e2e/passkey.spec.ts`: alta, renombrado, login sin contraseña y borrado); **falta la prueba con un autenticador físico real**, que queda como pendiente/limitación declarada.
- **Criterios de aceptación del addendum:** los códigos de recuperación no son legibles ni reversibles en BD, son de un solo uso y se muestran una sola vez; los backup codes internos del plugin están vacíos; passkeys/WebAuthn funcionan con rpID/origin configurables, registro con sesión fresca, login en panel/cliente y auditoría/alertas sin secretos; el virtual authenticator WebAuthn está verificado E2E; no se anuncia la autenticación con autenticador físico como verificada hasta completar esa prueba.

## Decisiones técnicas pendientes de validar

- Mecanismo MFA y política de step-up/sesiones (`BC-AUTH-01`): **cerrado por el addendum 2026-12-26** (TOTP + códigos de recuperación HMAC-SHA256 en `RecoveryCode` + passkeys WebAuthn vía `@better-auth/passkey` 1.7.32; `requireMfa` mantiene TOTP obligatorio para personal). Pendiente de verificación: prueba con autenticador físico real (virtual authenticator WebAuthn ya cubierto en E2E).
- Reaplicación de `AuditRedaction` tras restore/backup y anonimización completa en `BC-PRIV-01`; el formato append-only/trigger/redacción con tombstone HMAC queda cerrado en `BC-AUD-01` (posible hash chain/crypto-shredding futuro fuera de 1.0).
- Algoritmo/evidencia de claim legacy en casos límite y plazos/disputas; política legal de retención/anonimización/plazos por jurisdicción.
- Política de MFA obligatoria por negocio: `requireMfa` obliga el enrolamiento TOTP al personal no-cliente y el step-up exige contraseña + TOTP/código de recuperación si MFA está activa (addendum 2026-12-26); la passkey es método de acceso adicional y no sustituye TOTP. Quedan acceso a historial de terceros/beneficiarios y consentimiento de menores.
- Alcance exacto de exportación de notas internas/documentos y uso de proveedores externos.
- Encargo de UI de gestión de roles/excepciones y sesiones/MFA (`BC-AUTH-01`).

## Consecuencias y criterios de aceptación

- Base para `BC-SEC-01..06`, `BC-RBAC-01`, `BC-AUD-01`, `BC-CLIENTS-01`, `BC-PRIV-01`, `BC-AUTH-01`, `BC-CSV-01`, `BC-OPS-01`, `BC-LIC-01`.
- Aceptación: P0 seguridad/integridad cerrados y verificados (no solo documentados); sin fugas/IDOR/bypass; identidad/merge/claim/teléfonos correctos; OTP/tokens/rate limits fuertes; verificación≠aprobación; auditoría append-only/redactable; privacidad/export/anonimización/retención probadas con restore; MFA/step-up/sesiones; licencias/legal revisados; CI/seguridad/E2E.

## Estado de implementación

Núcleo P0 implementado en H1: auth Better Auth, RBAC canónico, contactos compartidos, identidad/claim/merge, tokens/OTP/rate limit/proxy, outbox transaccional, guardas de escritura Dashild, `AuditEvent` base y `Booking`/`BookingItem`/`StaffAllocation` fundacionales. H2 añade auditoría append-only/redactable (`BC-AUD-01`). Pendientes de H2/H4: MFA/step-up/sesiones (`BC-AUTH-01`), privacidad/derechos/retención y reaplicación de redacciones tras restore (`BC-PRIV-01`), UI de roles/excepciones y validación legal/firma. Addendum de alcance `BC-AUTH-01` vigente (2026-12-26): MFA 1.0 = TOTP + códigos de recuperación de un solo uso con hash HMAC-SHA256 en `RecoveryCode` + passkeys WebAuthn vía `@better-auth/passkey` 1.7.32 (`better-auth` 1.7.32, migración `20261226140000_h4_passkeys`), con `requireMfa` manteniendo TOTP obligatorio para personal; pendiente prueba con autenticador físico real (E2E con virtual authenticator ya cubierto).
