# H4 — Clientes, privacidad, autenticación, notificaciones, CSV e i18n

Documentación técnica de implementación de las tareas **BC-CLIENTS-01**, **BC-PRIV-01**,
**BC-AUTH-01**, **BC-NOTIF-01**, **BC-CSV-01** y **BC-I18N-01**.

**Estado:** redacción verificada contra el código actual de la rama
`feature/h1-security-stabilization` (H4 en `cea8ffd`/`2c050da`; deudas posteriores en `b98ba35`/`d8d7fa4`).
**Fecha de verificación documental:** 2026-12-26 (actualizada con passkeys/WebAuthn,
retención programada e i18n de dominio). **Actualización commits `b98ba35`/`d8d7fa4` (2026-12-27):**
se documentan deudas H4 ya resueltas (campana de notificaciones en header del panel,
etiquetas de opciones custom por locale en `src/lib/customer-extension-format.ts`,
`BC-SEC-01` implementado con `tests/integration/guest-access.integration.test.ts` de
6 pruebas y adaptador SMTP validado contra servidor TCP local efímero en
`tests/unit/smtp-provider.test.ts`; el proveedor SMTP externo real sigue pendiente).
El resto del documento conserva el registro técnico H4 de 2026-12-26.
**Alcance:** documentación técnica; no modifica código, tests, esquema/migraciones ni
catálogos `src/messages`. No se ejecutaron suites de pruebas en esta redacción; los
comandos de verificación se incluyen para el cierre de Jaime.

Referencias relacionadas:

- [Roadmap y estado TODO](../TODO.md)
- [Arquitectura](architecture.md)
- [Seguridad](security.md)
- [Operaciones](operations.md)
- [Runbook de restore con privacidad](operations-privacy-restore.md)
- [Glosario i18n](i18n-glossary.md)
- [ADRs](adr/README.md): [ADR-002](adr/ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md),
  [ADR-003](adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md),
  [ADR-004](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md)

---

## 0. Resumen de implementación

| Tarea | Implementación principal | Rutas / UI | Migración / modelos | Pruebas existentes (no ejecutadas aquí) |
| --- | --- | --- | --- | --- |
| **BC-CLIENTS-01** | `src/domain/customer-contacts.ts`, `customer-contact-verification.ts`, `customer-identity.ts`, `customer-extensions.ts`, `public-booking-extensions.ts`; acciones panel en `src/dashild/actions/customer-accounts.ts` | `/dashboard/clientes-extensiones`, `/cuenta/reclamar`, `/cuenta/confirmar-fusion`, `/cuenta/perfil`, `/reservar` | `20261226110000_h4_clients_privacy_auth_notifications` (`CustomerContactVerification`, `CustomFieldDefinition`, `CustomerCustomFieldValue`, `ConsentDefinition`, `CustomerConsent`, `CustomerPreference`, `BookingBeneficiary`, `PublicBookingMode` y flags de `BusinessSettings`) | `tests/unit/customer-extensions.test.ts`, `settings-public-booking.test.ts`; `tests/integration/customer-extensions.integration.test.ts`, `customer-extensions-ui.integration.test.ts`, `customer-contacts.integration.test.ts`, `customer-identity.integration.test.ts` |
| **BC-PRIV-01** | `src/domain/privacy.ts`, `src/lib/privacy-export.ts`, `src/lib/privacy-actions-core.ts`, `src/lib/scheduler.ts`, `scripts/privacy-restore.ts`, `scripts/lib/privacy-restore.ts` | `/dashboard/privacidad`, `/cuenta/privacidad`, `/api/privacy-export/[token]` | Misma migración H4 (`PrivacyRequest`, `PrivacyRequestEvent`, `AnonymizationRecord`, `RetentionPolicy`, `RetentionRun`) | `tests/unit/privacy.test.ts`, `privacy-ui.test.ts`, `privacy-restore.test.ts`, `privacy-retention-scheduler.test.ts`; `tests/integration/privacy.integration.test.ts`, `privacy-ui.integration.test.ts`, `privacy-retention-scheduler.integration.test.ts` |
| **BC-AUTH-01** | `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/lib/recovery-codes.ts`, `src/lib/passkey-security.ts`, `src/lib/webauthn.ts`, `src/domain/auth-security.ts`, `src/lib/auth-security.ts`, `src/app/api/auth/[...all]/route.ts`, revocaciones en `src/dashild/hooks.ts` y `src/domain/rbac.ts` | `/dashboard/seguridad` (MFA, passkeys, sesiones), `/login` + reto 2FA (`src/components/auth/two-factor-challenge-form.tsx`), `PasskeyLoginButton` (`src/components/auth/passkey-login-button.tsx`) en panel y cliente | `twoFactor`, `User.twoFactorEnabled`, `Session.lastActiveAt`, `BusinessSettings.requireMfa/stepUpMinutes/maxConcurrentSessions/sessionMaxAgeDays`; `20261226120000_h4_builtin_role_permissions`; `20261226130000_h4_hashed_recovery_codes` (`RecoveryCode`); `20261226140000_h4_passkeys` (`model Passkey @@map("passkey")`) | `tests/unit/auth-security.test.ts`, `passkey-security.test.ts`; `tests/integration/auth-security.integration.test.ts`, `passkey.integration.test.ts` |
| **BC-NOTIF-01** | `src/lib/email.ts`, `src/lib/booking-notifications.ts`, `src/lib/notification-internal.ts`, `src/lib/notification-center.ts`, `src/domain/notification-{outbox,templates,reminders,preferences,access}.ts`, `src/lib/scheduler.ts` | `/dashboard/notificaciones`, `/cuenta/notificaciones`; Scheduled Function `netlify/functions/booking-notifications.mts`; `POST /api/scheduler/notifications` | Misma migración H4 (`NotificationTemplate`, `NotificationTemplateVersion`, `NotificationReminderRule`, `NotificationPreference`, `InternalNotification`) | `tests/unit/notification-h4.test.ts`, `notification-ui.test.ts`; `tests/integration/notifications-h4.integration.test.ts`, `notifications-ui.integration.test.ts`, `notification-outbox*.test.ts` |
| **BC-CSV-01** | `src/domain/csv.ts`, `src/domain/customer-csv.ts`, `src/dashild/actions/customer-csv.ts` | `/api/csv-export/[token]`; acciones `Customer.previewCustomerCsv`, `confirmCustomerCsvImport`, `createCustomerCsvExport` | Misma migración H4 (`CsvImportJob`, `CsvImportRow`, `CsvExportToken`) | `tests/unit/csv.test.ts`; `tests/integration/customer-csv.integration.test.ts` |
| **BC-I18N-01** | `next-intl` en `next.config.ts`; `src/i18n/config.ts`, `request.ts`, `messages.ts`, `translate-domain-error.ts`; catálogos `src/messages/es.json` y `en.json`; `src/lib/transactional-email-locale.ts` | `LocaleSelector` (`src/components/i18n/locale-selector.tsx`) en cuenta; páginas públicas/legales/panel/cuenta localizadas (incluidas seguridad, reclamación y fusión) | Sin migración propia; `User.locale`/`Customer.locale` añadidos en H4 | `tests/unit/i18n.test.ts`, `transactional-email-i18n.test.ts`; `tests/integration/transactional-emails-i18n.integration.test.ts` |

### Pendientes transversales explícitos

- **Validación legal ES/EN/DJ:** los textos legales ES/EN y los textos de
  consentimiento son traducciones de contenido aprobado, no asesoramiento legal.
  Requieren revisión jurídica profesional en la jurisdicción aplicable y aprobación
  de Daljomar antes de publicar/comercializar. Ver
  [glosario i18n §4](i18n-glossary.md) y la sección 8.
- **Passkeys/WebAuthn (implementadas; pendiente autenticador físico):** WebAuthn
  vía `@better-auth/passkey` `1.7.32` (con `better-auth` actualizado de `1.7.30` a
  `1.7.32`), `model Passkey @@map("passkey")`, migración
  `20261226140000_h4_passkeys`, rpID/origen configurables
  (`PASSKEY_RP_ID`/`PASSKEY_ORIGIN`), registro con sesión fresca en
  `/dashboard/seguridad`, login passkey en panel y cliente, auditoría
  `security.passkey_registered/removed/signed_in` y alertas. **Pendiente real:**
  prueba con un autenticador físico real (E2E con virtual authenticator WebAuthn ya cubierto por `tests/e2e/passkey.spec.ts`);
  opciones/challenge, `Verification`, invalidación, ownership y helpers sí están
  cubiertos por tests unitarios/integración. Ver §4.1 y [ADR-002](adr/ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md).
- **RPO/RTO/staging:** no hay medición real de RPO/RTO ni ensayo de restore con
  privacidad en staging; pendiente documentado en
  [operations-privacy-restore.md §1 y §5](operations-privacy-restore.md).
- **SMTP real:** el proveedor SMTP está implementado con `nodemailer`; el adaptador
  se validó localmente contra un servidor TCP efímero (`tests/unit/smtp-provider.test.ts`,
  2 pruebas: sin auth y `SMTP_URL` con AUTH PLAIN/LOGIN), pero **el proveedor SMTP
  externo real sigue pendiente**.
- **`publicBookingMode` legacy:** se mantiene compatibilidad retroactiva para filas
  y formularios previos sin el campo; no se ha hecho un backfill destructivo ni
  migración contract.
- **Retención programada:** conectada al scheduler mediante
  `runScheduledRetention` con `RETENTION_SCHEDULER_MODE`: `dry_run` por defecto
  (no borra), `execute` solo si se configura exactamente, `off` desactiva; dedupe
  por política+modo con ventana de 24 h UTC y auditoría `privacy.retention_run`;
  la ejecución manual del panel/dominio sigue disponible.
- **Límites de cobertura i18n:** ampliada con ES/EN en seguridad, reclamación,
  fusión, passkeys y errores de dominio traducidos con
  `translateDomainMessage`; las etiquetas de opciones custom en perfil ya se
  resuelven por locale (`src/lib/customer-extension-format.ts`: `labelEn` para `en*`,
  fallback `labelEs`/valor; `tests/unit/customer-extension-format.test.ts` 2).
  Queda pendiente la validación legal de textos.

---

## 1. Esquema y migraciones H4

Migraciones nuevas:

1. `prisma/migrations/20261226110000_h4_clients_privacy_auth_notifications/migration.sql`
   (expand aditivo, con checks y FKs):
   - Enums: `PublicBookingMode`, `CustomFieldType`, `ConsentPurpose`,
     `PrivacyRequestType`, `PrivacyRequestStatus`, `NotificationChannel`,
     `NotificationReminderScope`, `NotificationPreferenceCategory`,
     `CustomerContactVerificationChannel`, `CustomerContactVerificationPurpose`.
   - `BusinessSettings`: `publicBookingMode` (default `both`),
     `allowThirdPartyBookings` (default `false`), `requireMfa` (default `false`),
     `stepUpMinutes` (default 15, CHECK 1–1440),
     `maxConcurrentSessions` (default 10, CHECK 1–100),
     `sessionMaxAgeDays` (default 7, CHECK 1–365).
   - `User`: `locale`, `twoFactorEnabled`; `Session.lastActiveAt`;
     `Customer.locale`.
   - Tablas: `twoFactor`, `CustomFieldDefinition`, `CustomerCustomFieldValue`,
     `ConsentDefinition`, `CustomerConsent`, `CustomerPreference`,
     `BookingBeneficiary`, `CustomerContactVerification`, `PrivacyRequest`,
     `PrivacyRequestEvent`, `AnonymizationRecord`, `RetentionPolicy`,
     `RetentionRun`, `NotificationTemplate`, `NotificationTemplateVersion`,
     `NotificationReminderRule`, `NotificationPreference`,
     `InternalNotification`, `CsvImportJob`, `CsvImportRow`, `CsvExportToken`.
2. `prisma/migrations/20261226120000_h4_builtin_role_permissions/migration.sql`:
   siembra permisos built-in H4 (`customer.import`, `customer.manage_custom_fields`,
   `customer.edit_custom_fields`, `privacy.view`, `privacy.review`,
   `privacy.execute`, `privacy.retention`, `security.view`,
   `security.manage_sessions`, `notification.manage`) para `owner` y los
   correspondientes de recepción (`customer.import`, `customer.edit_custom_fields`).
3. `prisma/migrations/20261226130000_h4_hashed_recovery_codes/migration.sql`
   (addendum BC-AUTH-01): crea `RecoveryCode` (`codeHash` único no vacío,
   `usedAt`, `createdAt`, FK a `User` con `ON DELETE CASCADE` e índice
   `userId, usedAt`) para códigos de recuperación de un solo uso con hash
   HMAC-SHA256. No usa cifrado reversible ni backup codes internos del plugin.
4. `prisma/migrations/20261226140000_h4_passkeys/migration.sql`:
   crea `passkey` (`id`, `name`, `publicKey`, `userId`, `credentialID`,
   `counter` con CHECK `>= 0`, `deviceType`, `backedUp`, `transports`,
   `createdAt`, `aaguid`, CHECK de campos no vacíos, FK a `User` con
   `ON DELETE CASCADE`, índices por `userId` y `credentialID`) para
   `model Passkey @@map("passkey")` de `@better-auth/passkey` 1.7.32.

No hay semilla SQL de plantillas/reglas/consentimientos: los valores por defecto se
crean de forma idempotente en código (`ensureDefaultTemplates`,
`ensureDefaultReminderRules`, `ensureDefaultConsentDefinitions`).

---

## 2. BC-CLIENTS-01 — Clientes y cuentas

### 2.1 Contactos y verificación

- Los contactos viven en `CustomerContact` (múltiples por cliente, `isPrimary` por
  tipo, `verifiedAt`, `verificationSource`). `Customer.phone/email` se mantienen como
  espejo del contacto primario mediante `syncPrimaryContacts` y el trigger de BD;
  los teléfonos pueden compartirse entre fichas (no hay unicidad global de teléfono).
- Casos de uso en `src/domain/customer-contact-verification.ts`:
  `addCustomerContact`, `updateCustomerContact`, `removeCustomerContact`,
  `setPrimaryCustomerContact`, `startCustomerContactVerification`,
  `verifyCustomerContactCode`. Todos auditan (`customer.contact_*`) sin PII y
  respetan `customer.edit_contact` / propiedad del cliente.
- Verificación de contacto: `CustomerContactVerification` guarda `codeHash` (HMAC
  SHA-256 ligado al id con `BETTER_AUTH_SECRET`) y `tokenHash` (SHA-256), nunca el
  código/token en claro. Límites: TTL 30 min, máximo 5 intentos, 3 solicitudes por
  contacto+propósito cada 15 min; al iniciar se consumen las pendientes anteriores.
  El éxito marca `verifiedAt` y `verificationSource` (`email_verification` /
  `sms_verification`), consume la verificación y audita sin PII.
- UI/acciones: `/dashboard/clientes-extensiones` (`src/app/dashboard/clientes-extensiones/actions.ts`
  y `src/lib/customer-extension-operations.ts`); el código/token se devuelve **una
  sola vez** a la acción del panel.
- **Límite actual:** el canal SMS existe en el enum pero **no hay proveedor SMS** y
  la verificación de contacto no envía el código por correo/SMS desde el dominio;
  el panel muestra el código/token generado para verificarlo. No confundir con la
  verificación de identidad legacy (2.2), que sí envía OTP por correo.

### 2.2 Identidad, claim legacy y fusión

Implementado en `src/domain/customer-identity.ts` y
`src/domain/customer-invitations.ts` (base) + acciones
`src/dashild/actions/customer-accounts.ts`:

- **Vinculación automática:** solo por coincidencia única de email verificado
  (`linkCustomerForVerifiedUser`); las fichas `legacy_unverified` no se vinculan solas.
  `isVerifiedIdentityLink` exige `User.emailVerified` **y** contacto de correo
  verificado; el teléfono nunca se usa como identidad.
- **Claim legacy:** `startCustomerClaim` / `startCustomerClaimByIdentifier` crean una
  `CustomerIdentityVerification` (`purpose: claim_customer`, OTP 6 dígitos, TTL 15 min,
  máximo 5 intentos). Si otras fichas comparten contacto, `requiresReview = true`
  (`claimNeedsReview`) y queda `awaiting_review` para revisión manual
  (`reviewCustomerClaim`, permiso `customer.review_claim`). También existe
  `claimCustomerFromVerifiedBooking` para reclamar desde una reserva con correo
  verificado. El envío del OTP se hace en `src/app/cuenta/actions.ts` con
  `sendCustomerClaimCodeEmail`; rutas `/cuenta/reclamar` y panel
  (`listCustomerClaims` / `reviewCustomerClaim` / `rejectCustomerClaim`).
- **Detección de duplicados:** `detectCustomerDuplicates` es heurística (email,
  teléfono compartido como pista) y **nunca fusiona automáticamente**.
- **Fusión manual:** `mergeCustomers` exige `customer.merge` y motivo, bloquea filas
  en orden canónico por id, mueve reservas/items/eventos/contactos/series/
  inscripciones/listas de espera/holds y conserva resumen en `CustomerMerge` con
  `idempotencyKey`; marca la ficha origen con `mergedIntoId` (tombstone) y audita.
  Si ambas fichas tienen cuentas distintas, `requestAccountMergeConfirmations`
  exige identidades verificadas y envía OTP (15 min, 5 intentos) a **ambos**
  titulares; `confirmAccountMerge` registra cada confirmación y la fusión solo se
  completa cuando ambos confirman. La cuenta absorbida se elimina y sus sesiones se
  revocan; no se pierden reservas ni inscripciones.
- **Desvinculación/invitación:** `unlinkCustomerAccount` revoca sesiones y enlaces;
  invitaciones con token hasheado en `Verification` (48 h) se mantienen sobre la
  base existente.
- **Rutas cliente:** `/cuenta/reclamar` (formularios `ClaimLegacyForm` y
  `ClaimHistoryForm`) y `/cuenta/confirmar-fusion` (`MergeConfirmForm`), protegidas
  por `requireCustomerUser`.

### 2.3 Campos personalizados (sin clínica en 1.0)

`src/domain/customer-extensions.ts`:

- `CustomFieldDefinition` tipado: `text | number | date | boolean | select`, clave
  slug `^[a-z][a-z0-9_-]{0,63}$`, etiquetas i18n `{ es, en? }`, opciones de `select`
  (máx. 100, valor/label), `required`, `active`, `archivedAt`, `visibleToCustomer`,
  `displayOrder`. Valores en `CustomerCustomFieldValue` (JSONB validado por tipo;
  `null`/vacío elimina la fila; texto máx. 500; fecha ISO/`YYYY-MM-DD`).
- **Bloqueo clínico:** `assertNoClinicalFieldTerms` / `containsClinicalFieldTerms`
  rechazan términos de salud/clínica (ES/EN normalizados sin acentos) en clave,
  etiquetas y opciones; error `clinical_field_blocked`.
- Permisos: `customer.manage_custom_fields` para definiciones,
  `customer.edit_custom_fields` para valores; lectura de cliente solo campos
  `visibleToCustomer` (`getCustomerCustomFieldValues` con `viewer`). Cambiar el tipo
  de un campo con valores guardados se rechaza.
- UI panel: pestaña dentro de `/dashboard/clientes-extensiones`; cliente:
  `/cuenta/perfil` muestra campos visibles.

### 2.4 Consentimientos versionados y preferencias

- `ConsentDefinition` (slug único, `purpose: service|marketing|cookies`, `version`,
  `title`/`body` i18n, `required`, `active`) y `CustomerConsent` por
  cliente+definición+versión con evidencia saneada (`sanitizeConsentEvidence`,
  allowlist sin PII).
- Valores por defecto (`DEFAULT_CONSENT_DEFINITIONS`, versión `1.0`): `service`
  obligatorio; `marketing` y `cookies` opcionales. `hasCurrentConsent` exige la
  versión vigente activa y no retirada: cambiar la versión invalida el consentimiento
  anterior. Retirada registra `withdrawnAt` y audita `customer.consent_withdrawn`.
  Acciones: `recordCustomerConsent` / `listCustomerConsents`, panel y cuenta
  (`/cuenta/perfil`, `/dashboard/clientes-extensiones`).
- **Preferencias del cliente** (`CustomerPreference`, una por cliente; defaults
  conservadores: `channelEmail=true`, `channelInApp=true`, `remindersEnabled=true`,
  `securityAlerts=true`; marketing queda fuera). Locale permitido en dominio:
  `es | en | es-ES | en-US`; `updateCustomerPreferences` sincroniza `Customer.locale`.
  Se actualizan desde panel y desde `/cuenta/perfil` (`preferencias-actions.ts`).

### 2.5 Reservas para terceros

`src/domain/public-booking-extensions.ts` + `BookingBeneficiary`:

- Flag **`BusinessSettings.allowThirdPartyBookings` con default `false`** en esquema
  y validación (`bookingSettingsSchema`). `validateThirdPartyRequest` exige el flag
  activo y nombre/apellidos + al menos email o teléfono válidos; **nunca crea ni
  vincula un `Customer`**.
- `attachBookingBeneficiary` (permiso `booking.manage`, desde
  `/dashboard/clientes-extensiones`) adjunta beneficiario a una reserva existente
  (una por reserva), genera token aleatorio de 32 bytes con solo hash persistido y
  TTL 7 días, audita `booking.third_party_requested`.
- `verifyBookingBeneficiaryToken` verifica en transacción con `FOR UPDATE`, revoca
  el token al éxito o al expirar y audita `booking.beneficiary_verified`; devuelve
  solo datos mínimos del beneficiario.
- **Límite actual:** el flujo público `/reservar` no expone un formulario de
  terceros; la implementación H4 cubre flag, adjuntar beneficiario a una reserva
  existente y verificar su acceso desde panel.

### 2.6 Modalidad pública y compatibilidad legacy

- Enum `PublicBookingMode = guests | registered | both`; `BusinessSettings`
  default `both`.
- `resolvePublicBookingCapabilities` (función pura) deriva capacidades efectivas:
  - `onlineBooking=false` desactiva todo.
  - Sin `publicBookingMode` (legacy/forms antiguos): si `allowGuests=false` →
    `registered`; en caso contrario → `both`. Esto preserva el comportamiento previo.
  - `guests`: solo invitados (si `allowGuests`), sin registrados.
  - `registered`: registrados existentes aunque `publicRegistration=false`; alta
    pública solo si `publicRegistration=true`.
  - `both`: invitados (si `allowGuests`) + registrados.
- `validatePublicBookingModeSettings` y `bookingSettingsError` rechazan
  combinaciones incoherentes (p. ej. `guests` sin `allowGuests` con reserva online,
  `guests` con registro público, `both` sin invitados ni registro; requiere franja
  de apertura si online). `/reservar` y `reservar/actions.ts` usan las capacidades
  efectivas. Pruebas: `tests/unit/settings-public-booking.test.ts`,
  `tests/integration/customer-extensions-ui.integration.test.ts`.

### 2.7 Bloqueo online granular

`src/domain/customer-contacts.ts`:

- Campos en `Customer`: `onlineBookingBlocked`, `onlineBookingBlockedUntil`,
  `onlineBookingBlockReason`, `onlineBookingBlockedAt`, `onlineBookingBlockedById`.
  `CustomerBlockEvent` registra `blocked`/`unblocked` con motivo, hasta y actor.
- `blockCustomerOnline` exige permiso `customer.block_online` (cuando hay actor),
  motivo no vacío y fecha futura si existe; audita `customer.blocked_online`;
  `unblockCustomerOnline` revierte y audita. Acciones Dashild `Customer.blockCustomerOnline`
  / `unblockCustomerOnline` con **step-up + política MFA**.
- Efecto: solo **nuevas reservas online**. `createBooking` rechaza si
  `source === "online"` y `isCustomerOnlineBlocked(customer, now)`; además
  `assertEmailNotBlockedForOnlineBooking` bloquea por email (contacto normalizado o
  campo legacy, nunca teléfono) aunque la reserva sea de invitado con ficha nueva.
  El historial, login y gestión de citas existentes se conservan; las reservas
  administrativas (`source` panel/staff) no se bloquean.

---

## 3. BC-PRIV-01 — Privacidad, derechos y retención

Dominio: `src/domain/privacy.ts`; helpers de token/export:
`src/lib/privacy-export.ts`; acciones UI: `src/lib/privacy-actions-core.ts`,
`src/lib/privacy-ui.ts`; panel `/dashboard/privacidad`; área cliente
`/cuenta/privacidad`; descarga `/api/privacy-export/[token]`; runbook
[operations-privacy-restore.md](operations-privacy-restore.md).

### 3.1 `PrivacyRequest` y legal hold

- Tipos `export | rectification | erasure | anonymization | access | portability`;
  estados `pending → review → approved → executing → completed`, con
  `rejected`/`cancelled` según transición (`PRIVACY_REQUEST_TRANSITIONS`); terminales
  `completed | rejected | cancelled`.
- Alta self-service: cliente verificado (`role=customer`, `emailVerified`) con ficha
  activa no fusionada; solo puede operar sobre su ficha; alta administrativa exige
  `privacy.review` o `privacy.execute`. `idempotencyKey` único compatible con la
  misma solicitud; cada cambio escribe `PrivacyRequestEvent` + `AuditEvent` con
  actor real y sin PII. Motivo obligatorio; `legalHold` exige motivo
  (`legalHoldReason`).
- `setPrivacyRequestLegalHold` permite activar/desactivar con motivo y auditoría.
  Una solicitud con `legalHold=true` **no puede ejecutarse** (`executePrivacyRequest`
  lanza `legal_hold`) y queda excluida de retención.
- `executePrivacyRequest` exige `privacy.execute`; en UI de panel, anonimización y
  supresión exigen confirmación explícita (`confirm=true`). La ejecución mapea:
  - `export` / `access` / `portability` → emite enlace JSON temporal;
  - `anonymization` / `erasure` → `anonymizeCustomerInTransaction`;
  - `rectification` → `rectifyCustomerDataInTransaction` con campos del formulario o
    `metadata.rectification`.
- Permisos UI: `privacy.view` (listar), `privacy.review` (review/decisión/legal
  hold/cancelar), `privacy.execute` (exportar/rectificar/anonimizar), y step-up
  obligatorio en acciones críticas (`assertStepUpFromHeaders`).

### 3.2 Exportación verificada y token temporal

- `exportCustomerData` (admin, `privacy.execute`) y `exportOwnCustomerData`
  (self-service verificado) emiten el token a través de
  `issuePrivacyExportToken`: token aleatorio de 32 bytes (`base64url`), **solo se
  persiste hash SHA-256** en `CsvExportToken` con `kind="privacy_export"`, TTL
  por defecto 15 min, configurable con `PRIVACY_EXPORT_TTL_MINUTES` o por llamada,
  acotado a máximo 120 min.
- `consumePrivacyExportToken` es de un solo uso (update condicional
  `consumedAt IS NULL`), rechaza revocado/caducado/consumido, construye el JSON con
  `buildCustomerPrivacyExport`. Cualquier error responde 404 JSON genérico con
  `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, `nosniff`,
  `Referrer-Policy: no-referrer`; la descarga es `Content-Disposition: attachment`
  y `application/json; charset=utf-8`.
- Contenido exportado: datos de cliente, cuenta, contactos, consentimientos,
  preferencias, campos personalizados, reservas (con items, eventos y notificaciones),
  series, inscripciones a sesiones, lista de espera y notificaciones internas.
  **Excluye deliberadamente** notas internas (`Customer/Booking/Series.internalNotes`),
  PII de terceros (beneficiarios, nombres de plazas, otras fichas), motivos de
  bloqueo interno, tokens, hashes de verificación, sesiones y secretos.
- Toda emisión y consumo se audita (`privacy.exported`, sin token en claro).

### 3.3 Rectificación, anonimización y reaplicación

- `rectifyCustomerData` (permiso `privacy.execute`, motivo obligatorio): campos
  permitidos `firstName`, `lastName`, `phone`, `email` (o `null`), `locale` (o
  `null`) con normalización (`normalizePrivacyRectification`), sincroniza contactos
  primarios y audita `privacy.rectified` sin valores PII.
- `anonymizeCustomer` / `anonymizeCustomerInTransaction`:
  - Anonimiza `Customer` (nombre genérico, teléfono/contacto `redacted:<id>`, email
    `null`, notas `null`, `active=false`, bloqueo limpiado, `userId=null`,
    `identityStatus=legacy_unverified`), contactos, verificaciones de contacto,
    valores custom, evidencia de consentimiento, preferencias (locale), eventos de
    bloqueo, verificaciones de identidad, vínculos, fusiones, reservas/items/eventos
    (notas y motivos), beneficiarios, series, inscripciones/plazas, lista de espera,
    holds, verificaciones de invitado, tokens de acceso a reserva, mensajes de
    notificación, notificaciones internas, registros de idempotencia, artefactos CSV
    (jobs/filas/errores/tokens) y `CsvExportToken`.
  - Conserva reservas, importes, estadísticas y auditoría no-PII; elimina sesiones,
    cuentas credenciales, 2FA y verificaciones del usuario cliente; revoca tokens de
    exportación.
  - Registra `AnonymizationRecord` (scope/fields sin valores PII), es idempotente
    (`alreadyAnonymized`) y audita `privacy.anonymized` con contadores allowlist.
- `reapplyPrivacyAnonymizations` recorre `AnonymizationRecord` con `customerId`,
  bloquea cada cliente (`FOR UPDATE`) en su propia transacción, comprueba residuos
  con la función canónica (`customerHasResidualPii`), reaplica el scrub si hay PII,
  actualiza `reappliedAt` y audita `privacy.anonymized` con `method: "reapply"` y
  contadores sin PII. Es reejecutable.
- Script operativo `scripts/privacy-restore.ts` (helpers puros en
  `scripts/lib/privacy-restore.ts`): `--dry-run`/`--verify` (por defecto, solo
  lectura) y `--apply`; salida JSON sin PII/IDs; dry-run recorre
  `AnonymizationRecord`, informa residuales y resumen del ledger; `--apply` delega
  en el dominio y añade evento operativo `privacy.retention_run` (`mode:
  "restore_reapply"`, `scope: "privacy_restore"`). Ver límites y pasos completos en
  [operations-privacy-restore.md](operations-privacy-restore.md). La reaplicación de
  `AuditRedaction` tras un restore es **manual** y está documentada allí.

### 3.4 Retención y redacción de auditoría

- `RetentionPolicy` (`scope` en `notification_message | internal_notification |
  privacy_request | csv_import_job`, `retentionDays` 1–3650, `action=delete`,
  `enabled`, `legalHoldAware`) y `RetentionRun` (`mode: dry_run | execute`,
  `cutoff`, `counts`, `report`, actor). `runRetentionPolicy` con
  `privacy.retention` (o actor sistema cuando se invoca desde scheduler/ops);
  dry-run solo cuenta sin borrar; execute borra y audita `privacy.retention_run`.
  Las solicitudes no terminales nunca se eliminan en `privacy_request`; con
  `legalHoldAware=true` (default) también se excluyen las que tienen
  `legalHold=true` (con `legalHoldAware=false` no se aplica ese filtro).
- `runScheduledRetention` (dominio, invocado por `runScheduler` en cada tick):
  resuelve `RETENTION_SCHEDULER_MODE` (`dry_run` por defecto; `execute` solo si la
  variable es exactamente `execute`; `off` desactiva; valores desconocidos fallan
  cerrado a `dry_run`), ejecuta políticas `enabled=true` (filtrables por id/scope/
  nombre), evita repetir el mismo `policyId`+`mode` con ventana deslizante de 24 h
  UTC (`skippedReason: "already_ran"`), registra `RetentionRun` y auditoría
  `privacy.retention_run` sin PII con `mode`/`scope`/`counts`/`rowsProcessed` y
  devuelve `{ mode, policiesChecked, runs, totalMatched, skippedReason? }`. El
  scheduler expone `retentionMode`, `retentionRuns`, `retentionMatched`,
  `retentionSkipped` y `retentionError?`; un fallo de retención se captura y
  sanitiza sin PII sin romper recordatorios/outbox. La UI/manual sigue disponible
  en `/dashboard/privacidad` y dominio.
- `redactCustomerAuditEvents` (permiso `audit.redact`) localiza eventos del cliente
  y sus reservas, aplica `redactAuditEvent` (tombstones HMAC + `AuditRedaction` +
  evento `audit.redacted`) sobre `oldValues`/`newValues`/`reason` y devuelve IDs de
  eventos/redacciones y omitidos. La inmutabilidad append-only y el detalle de
  redacción están en [security.md](security.md) y ADR-002.

### 3.5 Textos legales ES/EN

Las páginas `/privacidad`, `/terminos`, `/cookies`, `/aviso-legal` y `/creditos`
usan `LegalPage` y catálogos `public.legal.*` ES/EN; `LegalPage` muestra una nota
de plantilla (`public.legal.templateNotice`) advirtiendo de que el contenido está
pendiente de revisión jurídica profesional. **Pendiente:** validación legal
ES/EN y aprobación de Daljomar antes de publicar/comercializar.

---

## 4. BC-AUTH-01 — Autenticación administrativa y sesiones

### 4.1 MFA con Better Auth 1.7.32

- `src/lib/auth.ts` usa `betterAuth` `1.7.32` con `prismaAdapter` y plugins
  `twoFactor` (`issuer: "Booking Core"`) y `passkey` (`@better-auth/passkey`
  `1.7.32`). Modelo `TwoFactor` (tabla `twoFactor`) y `User.twoFactorEnabled`;
  TOTP. No se usa el plugin `admin`: `User.role` sigue siendo la autoridad RBAC.
  **Códigos de recuperación 1.0:** `src/lib/recovery-codes.ts` genera códigos de un
  solo uso y los almacena únicamente como **hash HMAC-SHA256 en `RecoveryCode`**
  (`codeHash` con prefijo `hmac-sha256:` y `userId`), nunca en claro ni con cifrado
  reversible; se muestran una sola vez al activar MFA. `replaceRecoveryCodes`
  sobrescribe los backup codes internos del plugin como lista vacía cifrada (`[]`)
  para que no queden códigos utilizables. Migración
  `20261226130000_h4_hashed_recovery_codes`. `verifyMfaTotpSetup`/`disableMfaTotp` y
  el login consumen TOTP o código de recuperación (`consumeRecoveryCodeForUser` con
  `usedAt` atómico).
- Flujos auditados en `src/lib/auth-security.ts`:
  `startMfaTotpSetup`, `verifyMfaTotpSetup`, `disableMfaTotp` (requieren contraseña
  actual y, para desactivar, código TOTP/recuperación). Las mutaciones MFA directas
  por HTTP (`/two-factor/enable|disable|generate-backup-codes|get-totp-uri|send-otp|verify-otp`)
  están bloqueadas con 403 y auditoría (`src/app/api/auth/[...all]/route.ts`).
  `verify-totp`/`verify-backup-code` por HTTP solo se aceptan en el reto de login
  con cookie `two_factor` y sin sesión. Rate limits compartidos en PostgreSQL:
  `/two-factor/*` 5/60 s, verificación de login 15/60 s, `sign-in/email` 20/60 s.
- **Política MFA del negocio:** `BusinessSettings.requireMfa`; `requiresMfaEnrollment`
  exige enrolamiento TOTP a usuarios del panel no-cliente (excluye clientes). Las
  páginas del panel redirigen a `/dashboard/seguridad?mfa=required` si el actor aún
  no se ha enrolado; las acciones críticas usan `assertMfaEnrollmentReady` /
  `assertPanelActionSecurity` / `assertSecurityPolicyChangeAllowed`. La passkey es
  un método de acceso adicional y **no sustituye** el TOTP exigido por `requireMfa`.
- **Passkeys/WebAuthn:** implementadas; ver §4.4.

### 4.2 Step-up / reautenticación

- `BusinessSettings.stepUpMinutes` (default 15, 1–1440) y `Session.lastActiveAt`
  definen frescura (`isSessionFresh`); Better Auth solo admite `freshAge` estático
  (15 min), por eso la política dinámica se aplica en helpers de dominio.
- `requireStepUpFor` / `requireFreshStepUp` / `requireFreshStepUpFromRequest` /
  `assertStepUpFromHeaders` lanzan `StepUpRequiredError`. `verifyStepUpPassword`
  verifica contraseña actual y, si `twoFactorEnabled`, TOTP o código de
  recuperación; rate limit 10/15 min por usuario; al éxito actualiza
  `Session.lastActiveAt` y audita `security.step_up_verified`; los fallos auditan
  `security.alert` sin contraseña/código/tokens.
- Acciones críticas con guard: merge, bloqueo, invitación/vínculo/desvinculación de
  cuenta cliente, CSV (`preview`/`confirm`/`export`), cambios de agenda/servicio H3,
  acciones críticas de reservas, ejecución/exportación/anonimización/rectificación y
  redacción/retensión de privacidad, cambios de política de seguridad y RBAC.

### 4.3 Sesiones sin tokens, límites y revocación

- `listOwnSessions` devuelve `OwnSessionDTO` (id no secreto, `createdAt`,
  `updatedAt`, `lastActiveAt`, `ipAddress`, `userAgent`, `expiresAt`, `current`) sin
  material de token; `listUserSessionsAsAdmin` exige `security.view`.
- Gestión: `revokeOwnSession`, `revokeOtherOwnSessions`, `revokeAllOwnSessions`,
  `revokeUserSessionsAsAdmin` (permiso `security.manage_sessions`, audita
  `security.sessions_revoked_all` + `security.alert`). UI `/dashboard/seguridad`.
- Límites: `applySessionCreationPolicy` (hook `databaseHooks.session.create.after`)
  fija `lastActiveAt`, recorta `expiresAt` a `createdAt + sessionMaxAgeDays`, y
  aplica `maxConcurrentSessions` con `pg_advisory_xact_lock` por usuario,
  conservando siempre la sesión recién creada. El login MFA pendiente no recorta
  sesiones reales antes de superar el 2FA. `enforceAbsoluteSessionLifetime`
  (hook update, `getSession` y ruta HTTP) impide superar `sessionMaxAgeDays` aunque
  Better Auth extienda `expiresAt` deslizantemente; si se alcanzó, elimina la sesión
  y audita. Valores fuera de rango caen a defaults (`15`, `10`, `7`).
- Revocación en cambios sensibles:
  - cambio de contraseña: `changePassword` con `revokeOtherSessions: true` + auditoría
    de sesiones revocadas y alerta;
  - cambio de rol/correo de personal (`src/dashild/hooks.ts`), retirada de acceso al
    panel;
  - cambios RBAC (`src/domain/rbac.ts`: rol, permisos de rol, excepción individual);
  - desvinculación de cuenta (`customer-invitations.ts`) y fusión de cuentas
    absorbidas (`customer-identity.ts`);
  - anonimización (`privacy.ts`) elimina sesiones, cuentas, 2FA y verificaciones del
    usuario cliente.
- Alertas de seguridad: `recordSecurityAlert` / `auditSecurityFailure` escriben
  `security.alert` sin secretos.
- **Pendientes/observaciones:** la pantalla `/dashboard/seguridad` y
  `SecurityCenter` usan `next-intl` (ES/EN); pendientes reales: prueba con
  autenticador físico real (virtual authenticator WebAuthn ya verificado E2E) y validación legal/DJ de
  textos.

### 4.4 Passkeys/WebAuthn

- **Dependencia y configuración:** `better-auth` `1.7.32` y
  `@better-auth/passkey` `1.7.32` (upgrade desde `1.7.30`). `src/lib/auth.ts`
  registra `passkey({ rpID, rpName: "Booking Core", origin })`;
  `PASSKEY_RP_ID` fija el rpID (default: hostname de `BETTER_AUTH_URL`) y
  `PASSKEY_ORIGIN` los orígenes permitidos (URLs `http`/`https` separadas por coma;
  si se omite, usa el origen de `BETTER_AUTH_URL`/trusted origins).
  `src/lib/auth-client.ts` registra `passkeyClient()`.
- **Esquema:** `model Passkey @@map("passkey")` y migración
  `20261226140000_h4_passkeys` (`credentialID`, `publicKey`, `counter`, `deviceType`,
  `backedUp`, `transports`, `aaguid`, `name`, FK a `User` con `ON DELETE CASCADE`,
  índices por `userId`/`credentialID`, CHECK de no vacíos y `counter >= 0`).
- **Registro y gestión:** `PasskeyManager` en `/dashboard/seguridad` añade con
  `authClient.passkey.addPasskey({ name })` y lista/renombra/elimina vía Server
  Actions auditadas (`renamePasskeyAction`, `deletePasskeyAction`). El registro
  exige **sesión fresca** (middleware de Better Auth; la UI muestra aviso de
  reautenticación si la sesión no es fresca). `src/lib/passkey-security.ts` aplica
  ownership, valida nombres (1–100), expone `PasskeyDTO` minimizado (sin `publicKey`
  ni `credentialID`) y helpers `hashPasskeyCredentialId` (SHA-256),
  `listUserPasskeys`, `deleteUserPasskey`, `renameUserPasskey`.
- **Login:** `PasskeyLoginButton` (`src/components/auth/passkey-login-button.tsx`)
  en el login del panel y del área cliente; detecta soporte WebAuthn con
  `src/lib/webauthn.ts` y usa `authClient.signIn.passkey()`.
- **Auditoría y alertas:** el handler de auth audita
  `security.passkey_registered` (verificación de registro correcta),
  `security.passkey_removed` (borrado con ownership), `security.passkey_signed_in`
  (login correcto) y `security.alert` en registro/eliminación/inicio/renombrado y
  fallos de autenticación (`/passkey/verify-authentication` 4xx responde y audita
  fallo). Solo se guarda el hash SHA-256 del `credentialID`, nunca la credencial ni
  la clave pública en eventos; las respuestas de lista/auditoría no filtran claves.
- **Límite verificado:** pruebas unitarias/integración cubren opciones/challenge,
  `Verification` con expiración, registro inválido 400 sin crear passkey, login sin
  reto 400 auditado, borrado HTTP con ownership, listado/renombrado, hash de
  credencial y ausencia de claves en auditoría. **Pendiente:** prueba manual/E2E con
  autenticador físico real (la ceremonia completa con virtual authenticator WebAuthn ya está verificada E2E en `tests/e2e/passkey.spec.ts`; 
  registro y login) y prueba de attestation/revocación en navegador real.

---

## 5. BC-NOTIF-01 — Notificaciones multicanal 1.0

### 5.1 Proveedor de correo (`EmailProvider`)

`src/lib/email.ts` define `EmailProvider` (`demo | resend | smtp | outbox`) y la
selección por entorno en este orden:

1. `DEMO_MODE=true` → bypass demo (no contacta proveedor).
2. `RESEND_API_KEY` + `EMAIL_FROM` → Resend HTTP API (`/emails`), timeout 15 s,
   error solo con código HTTP (nunca API key).
3. `SMTP_URL` o `SMTP_HOST` → SMTP con `nodemailer`.
4. `EMAIL_OUTBOX` → outbox local en disco (desarrollo/tests; archivos `0600`).
5. Sin configuración → `null`; `sendEmail` lanza error de configuración.

Variables SMTP soportadas por `resolveSmtpConfig`:

| Variable | Uso |
| --- | --- |
| `SMTP_URL` | URL `smtp://` o `smtps://` (usuario/contraseña URL-encoded opcionales). Si existe, tiene prioridad sobre `SMTP_HOST`. |
| `SMTP_HOST` | Host SMTP cuando no hay `SMTP_URL`. |
| `SMTP_PORT` | Puerto; default 465 si `SMTP_SECURE=true`, 587 si `smtp://` o no seguro. Debe ser 1–65535. |
| `SMTP_USER` | Usuario SMTP (también puede venir en `SMTP_URL`). |
| `SMTP_PASS` | Contraseña SMTP (también puede venir en `SMTP_URL`). |
| `SMTP_SECURE` | `true`/`1` activa TLS implícito (`smtps`/465 por defecto). |
| `SMTP_FROM` | Remitente alternativo; `EMAIL_FROM` tiene prioridad si está definido; fallback `no-reply@localhost`. |
| `EMAIL_FROM` | Remitente (obligatorio para Resend; prioridad sobre `SMTP_FROM`). |
| `EMAIL_OUTBOX` | Directorio de outbox local si no hay Resend/SMTP. |

Timeouts de conexión, saludo y socket de nodemailer: 15 s
(`EMAIL_PROVIDER_TIMEOUT_MS`). No se registran credenciales ni cuerpo del correo.

**Nota de configuración:** `.env.example` aún no lista las variables `SMTP_*` ni
`PRIVACY_EXPORT_TTL_MINUTES` (sí documenta `RESEND_API_KEY`, `EMAIL_FROM`,
`EMAIL_OUTBOX`, `SCHEDULER_MODE`/`SCHEDULER_SECRET`, demo). Conviene añadirlas
cuando se actualice `.env.example`; no se modificó en esta tarea documental.

**Pendiente de prueba:** el adaptador SMTP se validó localmente contra un servidor
TCP efímero (`tests/unit/smtp-provider.test.ts`, 2 pruebas: sin auth y `SMTP_URL`
con AUTH PLAIN/LOGIN), pero el proveedor SMTP externo real sigue pendiente; la
cobertura actual es código/outbox/mocks, `smtp-provider.test.ts` y
`tests/unit/notification-h4.test.ts`.

### 5.2 Outbox, semántica y supersesión

`src/domain/notification-outbox.ts` + `src/lib/booking-notifications.ts`:

- `NotificationMessage` (modelo existente ampliado en H4 con versionado/superseded):
  estados `pending`, `sent`, `failed`, `superseded`, `dead_letter`; `dedupeKey`
  único; `version` monótona por reserva; `maxAttempts` default 5; lease 60 s.
- Semántica **at-least-once** documentada (`OUTBOX_DELIVERY_SEMANTICS` y
  `EMAIL_DELIVERY_SEMANTICS`): claim con `FOR UPDATE SKIP LOCKED` + lease impide dos
  workers simultáneos, pero un crash tras enviar y antes de marcar `sent` puede
  duplicar el correo; nunca se promete exactly-once.
- Reintentos con backoff exponencial acotado: 1, 2, 4, 8… hasta 1 h; tras 5 intentos
  pasa a `dead_letter` y avisa al email del negocio. `requeueNotificationMessage` /
  `resendNotificationById` reencolan manualmente rechazando obsoletos o mensajes en
  vuelo; el panel expone reenvío.
- Supersesión (`SUPERSEDED_KINDS`): al encolar `booking_confirmed`,
  `booking_modified` o `booking_cancelled` se marcan `superseded` mensajes pendientes/
  fallidos obsoletos del mismo booking (nunca con lease activo); `booking_cancelled`
  supersede created/confirmed/modified/reminder; `booking_created` no supersede.
- Defensa de secretos: `assertOutboxContentSafe` rechaza contenido con patrones de
  token/usuario (`?token=`, `?code=`, `?otp=`, `/reserva/<token>`,
  `/reservar/verificar?token=`); nunca se guardan tokens en el outbox.
- Transaccionalidad: los casos de uso encolan con `enqueueBookingNotification(tx, …)`
  en la misma transacción que reserva/cambio/evento; `kickNotificationOutbox` hace un
  intento oportunista tras la respuesta (`after()`), pero el scheduler y el outbox
  son la garantía durable.
- **Scheduler único:** `SCHEDULER_MODE=netlify|external|none` (default `netlify`;
  valor inválido → `none`). `netlify` ejecuta la Scheduled Function
  `netlify/functions/booking-notifications.mts` cada 5 min; `external` atiende
  `POST /api/scheduler/notifications` con `SCHEDULER_SECRET` en
  `Authorization: Bearer <secret>` o `X-Scheduler-Secret` (404 en otros modos, 503
  sin secreto, 401 si no coincide). `runScheduler` encola recordatorios, procesa el
  outbox y caduca inscripciones a sesiones grupales/ofertas de lista de espera.

### 5.3 Plantillas ES/EN versionadas

`src/domain/notification-templates.ts`:

- Claves por defecto ES/EN (`booking_created`, `booking_confirmed`,
  `booking_modified`, `booking_cancelled`, `booking_reminder`) con asunto patrón
  `Evento · {{reference}}`; `booking_created` con estado confirmado se renderiza
  como `booking_confirmed`. Seed idempotente `ensureDefaultTemplates`.
- `NotificationTemplate` único por (`key`, `locale`, `channel`) con `version`,
  `active`; `NotificationTemplateVersion` guarda cada versión histórica. Guardar
  incrementa versión bajo advisory lock lógico y audita
  `notification.template_updated`; restaurar a versión o a default crea nueva
  versión y audita `notification.template_restored`.
- **Allowlist de variables** (`ALLOWED_TEMPLATE_VARIABLES`): `customerName`,
  `serviceName`, `staffName`, `businessName`, `date`, `time`, `startTime`,
  `reference`, `price`, `duration`, `reason`, `address`, `phone`, `email`, `url`.
  Cualquier placeholder fuera de la allowlist o mal formado se rechaza al guardar y
  al renderizar. Texto plano no interpola HTML; HTML escapa valores y los saltos de
  línea pasan a `<br>`/párrafos; `bodyHtml` opcional se sanea escapando variables.
- Límites de guardado: asunto obligatorio de una línea ≤300, texto ≤20 000, HTML
  ≤50 000; clave `^[a-z][a-z0-9_]{1,60}$`; locale `es|en` normalizado (`es-ES`→`es`).
- `previewNotificationTemplate` admite borrador o plantilla almacenada/default y usa
  variables de ejemplo ficticias por locale; devuelve asunto/texto/html sin PII.
- Permisos: `notification.view` / `notification.manage` (con reconocimiento de
  `owner` y denegación explícita respetada); UI panel `/dashboard/notificaciones`.

### 5.4 Recordatorios múltiples (1440 y 30 min)

`src/domain/notification-reminders.ts` + `processDueBookingReminders`:

- Reglas `NotificationReminderRule` por ámbito `business` o `service`
  (`serviceId` obligatorio en service, prohibido en business), `offsetMinutes`
  1–43 200 (30 días), `enabled`, `essential`. Defaults idempotentes:
  **1440 min (24 h) y 30 min** (`DEFAULT_REMINDER_OFFSETS_MINUTES`).
- Reglas efectivas: negocio + servicio; la regla de servicio sobrescribe por offset
  (incluido `enabled=false` para desactivar ese recordatorio en el servicio).
- Disparo (`isReminderDue`): `startsAt - offset <= now`, no antes de
  `booking.createdAt`, y ventana de recuperación de **60 minutos**
  (`REMINDER_CATCHUP_WINDOW_MS`); si el scheduler está caído más de 60 min, ese
  aviso no se dispara de golpe. Solo reservas `confirmed` futuras (hasta el máximo
  offset activo; lote de 200). Dedupe por offset: el offset 30 conserva la clave
  histórica `${bookingId}:reminder:${startsAtISO}`; el resto
  `${bookingId}:reminder:${offset}:${startsAtISO}`.
- Preferencias: `isNotificationEnabled` categoría `service`, canal `email`; una
  regla `essential=true` prevalece sobre el opt-out.
- CRUD `create/update/delete/listNotificationReminderRule` con
  `notification.manage`, advisory lock por ámbito+offset, auditoría
  `notification.reminder_rule_updated`, UI de reglas en `/dashboard/notificaciones`.
- **Límite:** la ejecución depende del scheduler/outbox; no hay envío síncrono
  garantizado.

### 5.5 Preferencias e idioma del destinatario

`src/domain/notification-preferences.ts`:

- Categorías `service | security | marketing`, canales `email | in_app`; defaults:
  service/security activos en ambos, marketing desactivado (opt-in explícito).
  `NotificationPreference` por cliente o usuario (CHECK exclusivo),
  `setNotificationPreference` / `updateCustomerNotificationPreferences` con
  permisos (`notification.manage` o el propio titular), auditoría
  `notification.preference_updated` sin PII.
- Compatibilidad con `CustomerPreference` legado cuando no hay preferencia granular
  (nunca aplica a marketing). Un opt-out explícito se respeta; `essential=true`
  prevalece.
- **Idioma del destinatario** (`resolveRecipientLocale` /
  `resolveTransactionalEmailLocale`): nunca usa el locale del panel/operador.
  Precedencia: override explícito → locale del destinatario
  (`Customer.locale`/preferencia/User.locale) → `BusinessSettings.locale` → `es`.
  Se aplica a correos de reserva, avisos internos, cuenta, invitados y claim/merge.
- UI de preferencias del cliente en `/cuenta/perfil`; panel en
  `/dashboard/notificaciones` (consulta/actualización por cliente).

### 5.6 Notificaciones internas

`src/lib/notification-internal.ts`, `src/lib/notification-center.ts`:

- `InternalNotification` con `userId` y/o `customerId`, `bookingId` opcional,
  `kind`, `title`, `body`, `metadata`, `dedupeKey` único, `readAt`, `dismissedAt`.
  `createInternalNotification` es idempotente por dedupe y rechaza tokens/secretos
  (`assertSafeInternalContent` / `containsSecretToken`).
- Avisos de reserva (`createBookingInternalNotifications`): staff/profesional destino
  (`Staff.userId`) o fallback a owners; cliente si `service:in_app` habilitado. El
  texto contiene solo referencia, servicio y fecha/hora formateadas; metadata IDs /
  referencia / estado / `startsAt`, sin PII ni tokens. Supersesión de avisos
  internos obsoletos al confirmar/modificar/cancelar reserva
  (`supersedeInternalNotificationsForBooking`).
- Listado/filtro leído-no leído/descartar/marcar todas: `listInternalNotifications`,
  `countUnread`, `markInternalNotificationRead` (audita
  `notification.in_app_read`), `dismissInternalNotification`, `markAllRead`. Ámbito
  por propietario (usuario o cliente); UI `/cuenta/notificaciones` y
  `/dashboard/notificaciones`. `AccountNav` muestra badge de no leídas; el panel
  ofrece centro de notificaciones enlazado desde navegación y, desde el commits `b98ba35`/`d8d7fa4`
  2026-12-27, campana en el header vía `panel.headerSlot` (`src/dashild/widgets/notification-bell.tsx`)
  con contador de no leídas, oculta sin `notification.view`.
- Permisos `notification.view` / `notification.manage`; el centro del panel exige
  `canUserViewNotifications`; acciones de plantilla/reglas/preferencias exigen
  `notification.manage`.

---

## 6. BC-CSV-01 — Importación y exportación CSV de clientes

Dominio: `src/domain/csv.ts` (parser/serializador) y
`src/domain/customer-csv.ts` (caso de uso). Acciones Dashild en
`src/dashild/actions/customer-csv.ts`, registradas en
`src/dashild/actions/index.ts` (`Customer`) y autorizadas en `src/dashild/policies.ts`
(`previewCustomerCsv`/`confirmCustomerCsvImport` → `customer.import`;
`createCustomerCsvExport` → `customer.export`). Descarga:
`src/app/api/csv-export/[token]/route.ts`.

### 6.1 Parser y límites

- `parseCsv`: BOM UTF-8 opcional; comillas dobles escapadas; comas y saltos dentro
  de comillas; CRLF/LF/CR; cabeceras vacías/duplicadas/caracteres de control
  rechazadas; límites duros `CSV_MAX_ROWS=1000` y `CSV_MAX_BYTES=2 MB`; errores
  tipados `CsvError` (`too_large`, `too_many_rows`, `empty_file`, ...).
- Campos importables `CUSTOMER_CSV_FIELDS`: `firstName` (req.), `lastName` (req.),
  `phone` (req.), `email`, `active`, `internalNotes`. Cabeceras protegidas
  (`PROTECTED_HEADERS`: ids, identidad, bloqueo online, roles, clínica/salud,
  consentimientos, preferencias, etc.) rechazan la importación
  (`protected_column`). Mapeo explícito o cabeceras estándar; columnas sin mapear
  rechazadas. Normalización de teléfono/email/booleano; informe de errores con
  códigos/mensajes sin PII.
- Duplicados: intra-archivo por email/teléfono normalizado (gana la primera fila,
  siguientes `duplicate_in_file`); contra BD cruzando `CustomerContact` y campos
  legacy por email/teléfono, sin fusionar automáticamente (`duplicate_existing`).

### 6.2 Preview, confirmación parcial/atómica e idempotencia

- `previewCustomerCsv` (`customer.import`, rate limit 60/10 min por actor): no crea
  clientes; persiste `CsvImportJob` (`status=preview`, `mode` partial|atomic,
  `mapping`, `summary`, `expiresAt` 30 min) y `CsvImportRow` sanitizadas (estados
  `valid|error|duplicate`, códigos, mensaje, duplicado); audita
  `customer.csv_previewed` sin PII. El payload de filas válidas se guarda **cifrado**
  en `summary.staged`: AES-256-GCM con clave derivada SHA-256 de
  `BETTER_AUTH_SECRET` + etiqueta de integridad HMAC; si falta secreto en producción
  falla cerrado (`server_misconfigured`). `cleanupExpiredCsvImports` limpia previews
  caducados, elimina el payload cifrado y pasa el job a `expired` conservando
  trazas sin PII; se invoca en preview/confirm (no en scheduler).
- `confirmCustomerCsvImport` (`customer.import`, rate limit 60/10 min, transacción
  con timeout 120 s): serializa con `pg_advisory_xact_lock('customer-csv-import')`,
  bloquea job, valida propietario y modo coincidente, descifra/verifica integridad
  del staging y revalida duplicados contra BD en el momento de confirmar.
  - **Modo parcial:** importa solo filas válidas; errores/duplicados se reportan;
    las filas que pasan a duplicado por cambios concurrentes se actualizan.
  - **Modo atómico:** si aparece un duplicado nuevo o falla cualquier fila, revierte
    toda la importación (`AtomicImportRollbackError`), marca el job `failed` (solo
    desde `preview`) y audita el aborto; no crea clientes.
  - **Idempotencia:** clave por `job:<id>` o `idempotencyKey` externa en
    `IdempotencyRecord` (scope `customer.csv_import`, hash de job/actor/modo/file);
    reenvíos con misma clave devuelven resultado `idempotent: true`; clave usada con
    otra petición → `idempotency_conflict`; cada fila `imported` con `customerId` no
    se vuelve a crear.
  - Crea `Customer` + contactos primarios (`createCustomerWithContacts`) con
    `active` respetado, permisos por columna sensible
    (`customer.edit_contact` para phone/email, `customer.edit_notes` para notas;
    export exige `customer.view_contact`/`view_notes`), audita
    `customer.csv_imported` con contadores/hash sin PII.
- **Mensaje visible:** `src/dashild/actions/customer-csv.ts` devuelve solo conteos y
  lote; el reporte por fila se consulta en el DTO/UI, sin volcar PII en logs.

### 6.3 Exportación segura

- `createCustomerCsvExport` (`customer.export`, rate limit 30/10 min): columnas
  permitidas (default `firstName,lastName,active`; max 6), filtros allowlist
  `active`, `hasEmail`, `createdFrom`, `createdTo` (`YYYY-MM-DD`, rango válido);
  exige permisos de columnas sensibles. Crea `CsvExportToken` con token aleatorio
  de 32 bytes, **solo hash SHA-256**, `kind=customer`, TTL 10 min
  (`CUSTOMER_CSV_EXPORT_TTL_MS`), y audita `customer.csv_exported`.
- `buildCustomerCsvExport(token)` consume el token una sola vez (update condicional),
  revalida permisos actuales del actor y estado de `Staff` antes de consumir, aplica
  filtros y como máximo 1000 filas (`export_too_large` → 413). Serializa con BOM
  UTF-8, escape de comillas y **neutralización de fórmulas** (`=`, `+`, `-`, `@`,
  tabulador/retorno, incluido prefijo con espacios/saltos) en todas las celdas.
- Respuesta `/api/csv-export/[token]`: `Content-Type: text/csv; charset=utf-8`,
  `Content-Disposition: attachment` con nombre saneado (`sanitizeCsvFilename`),
  `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'`; 404
  JSON para token inválido/caducado/revocado/consumido; 413 si supera límite.
- Auditoría: preparación y consumo (`customer.csv_exported`), sin PII ni token.

---

## 7. BC-I18N-01 — Internacionalización ES/EN

### 7.1 Mecanismo y catálogos

- **`next-intl`** integrado en `next.config.ts` con `src/i18n/request.ts`; locales
  oficiales `es` (default) y `en` (`src/i18n/config.ts`). Catálogos
  `src/messages/es.json` y `src/messages/en.json` con namespaces `common`, `public`,
  `account`, `panel`, `calendar`, `notifications`, `privacy`, `security`, `csv`,
  `errors` (misma forma; `en` tipado contra `es` en `src/i18n/messages.ts`).
- Resolución web por request: cookie `NEXT_LOCALE` (alias `locale`) → locale del
  negocio (`BusinessSettings.locale`) → `Accept-Language` → `es`. `html lang` usa el
  locale resuelto (`src/app/layout.tsx`). El formato regional (moneda/fecha/zona) se
  mantiene independiente en `BusinessSettings.locale/timezone/currency` y no se fija
  `timeZone` en el request config de next-intl.
- `LocaleSelector` (`src/components/i18n/locale-selector.tsx`) y
  `src/app/cuenta/idioma-actions.ts`: valida `es|en`, persiste `User.locale`,
  `Customer.locale` y `CustomerPreference.locale` si hay sesión, fija cookie
  `NEXT_LOCALE` (HttpOnly, SameSite=Lax, 1 año) y audita solo `{ locale }` sin PII;
  no toca timezone/moneda/formato regional.

### 7.2 Locale de usuario vs negocio, emails y plantillas

- Precedencia de UI de usuario/panel: preferencia persistida del usuario →
  locale del negocio/panel → `es` (`resolveUserLocale`); el panel Dashild usa
  `CurrentUser.locale` y `formatLocale` del negocio (`src/dashild/panel-request.ts`).
- **Emails transaccionales** (`src/lib/transactional-email-locale.ts`,
  `account-emails.ts`, `guest-emails.ts`): idioma del destinatario (override →
  preferencia/`Customer.locale`/`User.locale`) → `BusinessSettings.locale` → `es`,
  nunca el locale del operador. HTML con `lang` correcto y escape; asunto/saludo
  ES/EN. Verificación de correo, recuperación, invitaciones, claim/merge, acceso y
  verificación de invitado cubiertos.
- **Plantillas de notificación** ES/EN versionadas con idioma del destinatario
  independiente del admin (ver §5.3 y §5.5).
- **Errores de dominio/validaciones:** catálogo `errors` (códigos de dominio en
  `errors.codes.*`, 200 claves ES/EN en `errors.domain.*`) y claves de validación en
  catálogos; los textos legales viven en `public.legal.*`. `src/i18n/translate-domain-error.ts`
  (`translateDomainMessage`) traduce en servidor/acciones el mensaje de dominio
  resuelto en español al inglés cuando el locale es `en` (fallback al original si
  no hay clave, sin exponer claves crudas); aplicado en acciones de seguridad,
  privacidad, notificaciones, clientes-extensiones y componentes/cuenta. Tablas y
  catálogos de UI de seguridad/passkeys, reclamación y fusión están en ES/EN.

### 7.3 Textos legales y glosario

- Glosario y guía de estilo: [i18n-glossary.md](i18n-glossary.md) (terminología
  ES/EN, tratamiento, botones, errores, placeholders ICU, HTML, estilo legal y
  validación).
- Textos legales ES/EN (`/privacidad`, `/terminos`, `/cookies`, `/aviso-legal`,
  `/creditos`) con aviso de plantilla; **pendiente de revisión jurídica profesional
  ES/EN y aprobación de Daljomar** antes de publicar/comercializar.
- **Cobertura actual / límites:** la web pública, reserva, cuenta, legales,
  notificaciones, privacidad, CSV, gestión de extensiones, panel/seguridad
  (incluidas passkeys), reclamación y fusión usan `next-intl` con catálogos ES/EN
  ampliados y errores de dominio traducidos (`errors.domain`). Las etiquetas de
  opciones de campos personalizados se resuelven por locale con
  `src/lib/customer-extension-format.ts` (`labelEn` para `en*`, fallback a `labelEs`
  y al valor; test unitario propio); los textos legales siguen pendientes de
  revisión jurídica profesional ES/EN y aprobación de Daljomar.

---

## 8. Configuración y operación

### 8.1 Variables de entorno relevantes

| Variable | Uso | Notas |
| --- | --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | PostgreSQL y migraciones | Ya documentadas en `.env.example`. |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Better Auth y firma/cifrado (HMAC de OTP/CSV staging/recuperación, clave AES derivada) | Obligatorio en producción; sin él el staging CSV y los códigos de recuperación fallan cerrado. |
| `PASSKEY_RP_ID`, `PASSKEY_ORIGIN` | rpID y orígenes permitidos de passkeys WebAuthn | `PASSKEY_RP_ID` default: hostname de `BETTER_AUTH_URL`; `PASSKEY_ORIGIN` URLs `http`/`https` separadas por coma; documentadas en `.env.example`. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Proveedor Resend prioritario | Resend requiere ambos. |
| `SMTP_URL` o `SMTP_HOST` + `SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_SECURE`/`SMTP_FROM` | Proveedor SMTP con nodemailer | `SMTP_URL` (`smtp://`/`smtps://`) tiene prioridad; `SMTP_FROM` es fallback de `EMAIL_FROM`; documentadas en `.env.example`. |
| `EMAIL_OUTBOX` | Outbox local (dev/tests) | No envía correo real. |
| `DEMO_MODE`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` | Demo aislada; `DEMO_MODE=true` omite envíos | Solo base de demo. |
| `SCHEDULER_MODE`, `SCHEDULER_SECRET` | `netlify` (default) / `external` / `none`; secreto obligatorio en `external` | Endpoint `POST /api/scheduler/notifications`; falla cerrado a `none` si el valor es inválido. |
| `RETENTION_SCHEDULER_MODE` | `dry_run` (default) / `execute` / `off` | `execute` solo con el valor exacto `execute`; desconocido falla cerrado a `dry_run` (no borra); `off` omite retención en el scheduler; dedupe 24 h UTC por política+modo. |
| `PRIVACY_EXPORT_TTL_MINUTES` | TTL opcional del enlace de exportación de privacidad | Default 15; máximo 120; documentada en `.env.example`. |
| `TRUST_PROXY`, `TRUST_PROXY_HOPS`, `TRUSTED_PROXY_IPS` | IP real/rate limit | Ya documentadas en `.env.example`. |

### 8.2 Scheduler

- **Netlify:** `netlify/functions/booking-notifications.mts` (`schedule: "*/5 * * * *"`) llama a `runScheduler({ mode: "netlify" })`.
- **Externo (VPS/Docker):** `SCHEDULER_MODE=external`, `SCHEDULER_SECRET` largo y
  aleatorio; el cron debe llamar a `POST /api/scheduler/notifications` con
  `Authorization: Bearer <secret>` o `X-Scheduler-Secret`. La ejecución es
  concurrente/segura gracias a `SKIP LOCKED`, leases y dedupe.
- `runScheduler` realiza: recordatorios pendientes, proceso del outbox (límite
  configurable, default 25), caducidad de inscripciones a sesiones grupales,
  ofertas de lista de espera y retención programada con `runScheduledRetention`
  (según `RETENTION_SCHEDULER_MODE`, `dry_run` por defecto). Un error de retención
  no aborta el resto del scheduler y se reporta sanitizado en
  `retentionError`. La limpieza de CSV sigue en acciones/panel.

### 8.3 Ejemplos ficticios (sin PII real)

CSV de importación (datos ficticios):

```csv
firstName,lastName,phone,email,active
Ana,Prueba Ficticia,+34600000001,ana.ficticia@example.test,true
Leo,Prueba Ficticia,+34600000002,leo.ficticio@example.test,false
```

Token de exportación ficticio (formato, nunca real):

```text
/privacy-export/EXAMPLE_TOKEN_ONLY_FOR_DOCUMENTATION_NOT_REAL
/csv-export/EXAMPLE_TOKEN_ONLY_FOR_DOCUMENTATION_NOT_REAL
```

Variables SMTP de ejemplo (valores ficticios):

```sh
SMTP_HOST=mail.example.test
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=example-user
SMTP_PASS=example-password-not-real
SMTP_FROM=no-reply@example.test
# o alternativa: SMTP_URL=smtps://example-user:example-password-not-real@mail.example.test:465
```

Ejemplo de regla de recordatorio: `scope=business`, `offsetMinutes=1440`
(24 h) y `offsetMinutes=30` (30 min), ambos `enabled=true`, `essential=false`.

### 8.4 Pasos de verificación

Comprobaciones documentales realizadas (solo lectura de rutas/archivos): existencia de
los archivos/rutas citados con `ls`/`grep`; ver §10. Las suites no se ejecutaron en
esta tarea. Verificación recomendada para el cierre:

```bash
# Estado y rutas H4
ls docs/h4-clientes-privacidad-auth-notificaciones-csv-i18n.md \
   docs/i18n-glossary.md docs/operations-privacy-restore.md \
   docs/adr/README.md docs/security.md
pnpm dashild doctor
pnpm lint
pnpm typecheck

# Pruebas unitarias específicas H4
pnpm exec tsx --test tests/unit/i18n.test.ts \
  tests/unit/csv.test.ts tests/unit/privacy.test.ts \
  tests/unit/privacy-retention-scheduler.test.ts \
  tests/unit/notification-h4.test.ts tests/unit/auth-security.test.ts \
  tests/unit/passkey-security.test.ts \
  tests/unit/customer-extensions.test.ts tests/unit/settings-public-booking.test.ts

# Pruebas de integración H4 (usar base de pruebas con escritura autorizada)
pnpm exec tsx --test --test-concurrency=1 \
  tests/integration/customer-extensions.integration.test.ts \
  tests/integration/customer-extensions-ui.integration.test.ts \
  tests/integration/privacy.integration.test.ts \
  tests/integration/privacy-ui.integration.test.ts \
  tests/integration/privacy-retention-scheduler.integration.test.ts \
  tests/integration/notifications-h4.integration.test.ts \
  tests/integration/notifications-ui.integration.test.ts \
  tests/integration/customer-csv.integration.test.ts \
  tests/integration/auth-security.integration.test.ts \
  tests/integration/passkey.integration.test.ts \
  tests/integration/transactional-emails-i18n.integration.test.ts

# Restore con privacidad (dry-run; nunca contra producción sin autorización)
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
  pnpm exec tsx scripts/privacy-restore.ts --dry-run

# Verificación de migraciones H2/H4 en base de pruebas
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
  pnpm db:verify
```

Verificación funcional sugerida cuando el entorno esté levantado:

1. **Clientes:** crear/editar contacto y verificarlo; reclamar ficha legacy
   (OTP por correo), revisar claim ambiguo en panel; fusionar dos cuentas con
   confirmación de ambos; intentar campo con «alergia» (debe rechazar); activar
   `allowThirdPartyBookings` y adjuntar/verificar beneficiario; bloqueo online y
   comprobar que `/reservar` rechaza nuevas reservas pero `/cuenta` conserva
   historial; validar `publicBookingMode` en Configuración → Reservas.
2. **Privacidad:** solicitar export/rectificación/anonimización desde cuenta/panel;
   comprobar legal hold impide ejecutar; descargar export una sola vez y ver 404 al
   repetir; verificar que el JSON no contiene notas internas ni PII ajena; ejecutar
   retención en dry-run y ejecución; ejecutar restore en copia temporal con el
   runbook.
3. **Auth:** activar TOTP y códigos de recuperación (verificar un solo uso y que en
   BD solo hay hash HMAC-SHA256 en `RecoveryCode`, sin backup codes utilizables en
   el plugin); verificar reto 2FA en login; forzar step-up tras expirar
   `stepUpMinutes` (contraseña + TOTP o código de recuperación con MFA activa);
   comprobar límite de sesiones concurrentes y `sessionMaxAgeDays`; cambiar
   contraseña/rol y verificar revocación de sesiones; confirmar que endpoints MFA
   directos por HTTP devuelven 403; con autenticador virtual/físico, registrar una
   passkey desde `/dashboard/seguridad` con sesión fresca, renombrarla/eliminarla y
   probar login passkey en panel y cliente verificando auditoría
   `security.passkey_*` y alertas sin credenciales en claro.
4. **Notificaciones:** guardar/versionar/restaurar/previsualizar plantilla ES/EN;
   configurar reglas 1440/30 y servicio; forzar outbox en `EMAIL_OUTBOX` y revisar
   estados `sent`/`superseded`/`dead_letter`; revisar centro de notificaciones en
   `/cuenta/notificaciones` y `/dashboard/notificaciones`.
5. **CSV:** previsualizar archivo con válidas/errores/duplicados; confirmar en modo
   parcial y atómico; repetir confirm con misma clave y comprobar idempotencia;
   exportar y verificar BOM/escape/neutralización de fórmulas/`no-store`/un solo uso.
6. **i18n:** cambiar idioma desde `/cuenta`; comprobar `html lang`, panel, emails de
   prueba en ambos idiomas y paridad de catálogos; revisar textos pendientes de
   traducir y la nota legal.

---

## 9. Discrepancias y riesgos abiertos detectados

- **`.env.example` actualizado:** ya incluye `SMTP_URL`, `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM`,
  `PRIVACY_EXPORT_TTL_MINUTES`, `PASSKEY_RP_ID`, `PASSKEY_ORIGIN` y
  `RETENTION_SCHEDULER_MODE`. Mantenerlo sincronizado al añadir variables.
- **Passkeys/WebAuthn:** implementadas con `@better-auth/passkey` `1.7.32`
  (`better-auth` `1.7.32`, migración `20261226140000_h4_passkeys`, `passkey`),
  registro con sesión fresca, login panel/cliente y auditoría
  `security.passkey_registered/removed/signed_in` + alertas. Pendiente real: prueba
  con autenticador físico real (E2E virtual authenticator ya verificado; opciones,
  challenge, `Verification`, invalidación y helpers tienen cobertura
  unitaria/integración).
- **Verificación de contactos:** canal SMS sin proveedor; no hay envío automático
  de código/token desde el dominio (el panel muestra el código/token una vez).
- **Terceros:** no hay formulario público de beneficiario en `/reservar`; solo
  adjuntar/verificar sobre reserva existente desde panel.
- **Retención:** conectada al scheduler con `RETENTION_SCHEDULER_MODE` (`dry_run`
  por defecto, `execute` explícito, `off`) y dedupe 24 h; la ejecución manual/panel
  sigue disponible. Pruebas `privacy-retention-scheduler` unitarias/integración.
- **Legal/i18n:** textos legales ES/EN pendientes de revisión jurídica y aprobación
  DJ; i18n ampliada ES/EN (incluidas seguridad/passkeys, reclamación/fusión y
  errores de dominio con `translateDomainMessage`); etiquetas de opciones de campos
  custom en perfil ya localizadas por locale (`customer-extension-format.ts`).
- **SMTP:** implementado; adaptador validado contra servidor TCP local efímero
  (`tests/unit/smtp-provider.test.ts`, 2 pruebas), pendiente proveedor externo real.
- **RPO/RTO/staging:** pendientes de ensayo cronometrado; restore de redacciones de
  auditoría (`AuditRedaction`) es manual según el runbook.
- **`publicBookingMode`:** compatibilidad legacy cubierta por capacidades efectivas
  y validación; sin backfill/contract destructivo.
- **Privacidad y proveedores externos:** logs/retención de Resend/SMTP/Neon/Netlify
  fuera del backup PostgreSQL; no se restauran con `pg_restore`.

---

## 10. Comprobación documental ejecutada

Se ejecutaron únicamente comprobaciones de existencia de archivos/rutas con
`ls`/`grep` (sin modificar código ni ejecutar tests). Resultado: existen todas las
rutas y archivos citados en este documento, incluidas:

- `docs/adr/README.md`, `docs/security.md`, `docs/i18n-glossary.md`,
  `docs/operations-privacy-restore.md`, `docs/operations.md`, `docs/architecture.md`.
- Migraciones `20261226110000_h4_clients_privacy_auth_notifications`,
  `20261226120000_h4_builtin_role_permissions`,
  `20261226130000_h4_hashed_recovery_codes` y `20261226140000_h4_passkeys`.
- Módulos de dominio H4 listados en §0 (`passkey-security.ts`, `webauthn.ts`,
  `recovery-codes.ts`, `translate-domain-error.ts`, componentes `passkey-manager.tsx`
  y `passkey-login-button.tsx`) y rutas `/dashboard/seguridad`,
  `/dashboard/privacidad`, `/dashboard/notificaciones`,
  `/dashboard/clientes-extensiones`, `/cuenta/privacidad`,
  `/cuenta/notificaciones`, `/cuenta/reclamar`, `/cuenta/confirmar-fusion`,
  `/api/privacy-export/[token]`, `/api/csv-export/[token]` y
  `/api/scheduler/notifications`.
- Tests unitarios/integración citados en §0 y §8.4 (incluidos
  `passkey-security.test.ts`, `passkey.integration.test.ts`,
  `privacy-retention-scheduler.test.ts` y
  `privacy-retention-scheduler.integration.test.ts`).

Las discrepancias encontradas se listan en §9.
