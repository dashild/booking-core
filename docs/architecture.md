# Arquitectura de Booking Core

Una instalación por negocio: aplicación Next.js, base PostgreSQL, dominio y secretos propios. El monolito separa el dominio de reservas, persistencia Prisma, integración Dashild, interfaz pública y cuenta del cliente. El panel usa los recursos, políticas y acciones de Dashild; cualquier mutación de reservas debe pasar por el mismo motor que utiliza el flujo público.

## Fase 0: validación técnica

- Dashild `0.1.0-alpha.27`: scaffold oficial, App Router, Prisma 7, Better Auth, recursos declarativos, políticas y acciones de servidor. Sin `--tenancy`. El panel se monta en `/dashboard`. Incluye moneda en unidades menores (`minorUnits`), filtros de fecha/rango, formularios en acciones validadas también en servidor, hooks de escritura, widgets personalizados, tarjetas móviles en widgets de tabla, `PageForm`/`defineFormPage`, `ThemeScript` para el tema inicial antes de pintar, formato de fechas con la zona horaria del panel, `panel.home`/`panel.navigation` para personalizar dashboard y sidebar, menú de tema en el header con dropdown Sistema/Claro/Oscuro, etiquetas/tonos semánticos en badges y campos comunes nativos (`locale`, `timezone`, `country`, `phone`), DSH-A/B/C/D/E (formularios patch, autorización sobre valores finales, scoped client fail-closed, i18n/locale/formatLocale, tristate, editor de relaciones transaccional, filtros/preferencias de dashboard, header slot, autorización async/record-aware y escalabilidad de relaciones).
- Porto `0.1.0`: `detect`, `doctor`, `add` e `install --locked` delegan a pnpm. Porto no gestiona runtimes ni servicios; conserva el manifiesto y lockfile de pnpm.
- Lerd publica PostgreSQL 16 en `127.0.0.1:5432` para aplicaciones del host. El comando oficial `lerd db:create booking_core --service postgres` crea `booking_core` y `booking_core_testing`; `psql` confirmó el destino y la disponibilidad de `btree_gist`.
- Prisma genera el cliente tipado y los metadatos de Dashild desde un único esquema. El runtime usa `@prisma/adapter-pg` en Node.js, tanto en desarrollo con Lerd como en Netlify Functions con Neon. El modo de ejecución ya no depende de un runtime de Workers.
- La compilación de Next.js usa Webpack (`next build --webpack`) por compatibilidad con el árbol de dependencias actual; `next dev` puede usar Turbopack. Netlify detecta Next.js y aprovisiona automáticamente su runtime, que agrupa SSR, Server Components, Route Handlers y Server Actions en funciones Node.js.
- **Confirmado en Node:** migración en Lerd, propietario, login, protección de ruta, recursos nativos de Dashild, configuración, disponibilidad, calendario, widgets, creación de reservas y flujo público. Playwright verificó recursos, configuración, calendario, dashboard y reserva pública en móvil.
- **Producción:** la base Neon de producción tiene las migraciones aplicadas y datos de demostración; Netlify es el destino de ejecución de la aplicación. El flujo de autenticación y persistencia se valida contra la URL pública.

## Funciones serverless

Netlify ejecuta el servidor de Next.js en una función Node.js por despliegue. No solo son serverless las rutas `/api`:

- **Route Handler `/api/auth/[...all]`**: Better Auth para login, sesión, logout, recuperación y verificación.
- **SSR y Server Components**: `/` (landing dinámica), `/login`, `/forgot-password`, `/reset-password`, `/reservar`, `/reservar/confirmacion`, `/dashboard/[[...dashild]]` y la ruta estática `/dashboard/cuenta` consultan PostgreSQL y se renderizan en servidor cuando corresponde.
- **Server Actions**: las mutaciones de recursos y acciones de Dashild, configuración, disponibilidad, calendario (incluida la carga de reservas por rango desde el cliente) y creación pública de reservas son funciones de servidor invocadas por POST dentro de las rutas anteriores; no son endpoints `/api` independientes.
- **Función programada de notificaciones**: `netlify/functions/booking-notifications.mts` se ejecuta cada 5 minutos en producción y llama al scheduler único (`SCHEDULER_MODE=netlify|external|none`). Reclama el outbox transaccional (`NotificationMessage`, claim `SKIP LOCKED`/lease, reintentos/backoff/DLQ), encola recordatorios múltiples configurables por negocio/servicio (por defecto 1440 y 30 min) y caduca inscripciones/ofertas de lista de espera. Con `SCHEDULER_MODE=external`, el cron externo llama a `POST /api/scheduler/notifications` autenticado con `SCHEDULER_SECRET`.
- **Correo transaccional**: `EmailProvider` selecciona Resend, SMTP (`nodemailer`) u outbox local por entorno; el outbox es at-least-once (no exactly-once). Las plantillas ES/EN versionadas, preferencias/internas, idioma del destinatario y supersesión se describen en [H4](h4-clientes-privacidad-auth-notificaciones-csv-i18n.md). En desarrollo sin clave se escribe en `EMAIL_OUTBOX`.
- **Web pública y legal**: la landing y `/reservar` enlazan al área de cliente (`/cuenta`); hay páginas de privacidad, términos, cookies y aviso legal con los datos de `BusinessSettings`; el formulario enlaza privacidad y condiciones, y el footer enlaza las cuatro páginas. El dashboard toma la zona horaria de `BusinessSettings` en cada petición para filtros y formato de fechas.
- **Área de cliente (`/cuenta`)**: usa la estética pública oscura de barbería, no el runtime de Dashild. Las páginas son Server Components y los formularios usan Server Actions nativos (nada de TanStack Table; las listas de citas son cortas y se renderizan en servidor). `/reservar` funciona autenticado con el mismo motor de disponibilidad y redirige al detalle de la cita. El panel Dashild sigue siendo exclusivo para propietario, recepción y personal; `customer` recibe 404 en `/dashboard`.
- **Cuentas de cliente y auditoría**: el registro es una Server Action con rate limiting que crea `User` (rol `customer`), `Account` credencial y `Customer` en una transacción; el endpoint público de sign-up de Better Auth sigue desactivado. El correo se verifica con Better Auth/Resend y al verificarse se vincula, solo por coincidencia única de email, un `Customer` de invitado sin cuenta. Cada reserva guarda eventos en `BookingEvent`; cancelar o reprogramar como cliente valida propiedad, estado y plazos, bloquea/reasigna la franja con el mismo lock por profesional y GiST, elimina recordatorios pendientes antiguos y encola los correos correspondientes.
- **Operación desde el panel**: en Clientes se muestra el estado de la cuenta web (`Sin cuenta`, `Cuenta sin verificar`, `Cuenta verificada`) y hay acciones para invitar (crea `User` sin contraseña, vincula `Customer` y envía enlace `/cuenta/aceptar?token=…` con token hasheado en `Verification` y caducidad de 48 h), reenviar invitación/verificación, vincular una cuenta existente por email y desvincular (revoca sesiones y elimina usuarios de invitación pendientes). La acción Reprogramar de Reservas valida disponibilidad en la zona del negocio, conserva servicio y profesional, registra `BookingEvent` con actor `admin`, elimina recordatorios antiguos y dispara `notifyBookingModified`. La pantalla Notificaciones lista `BookingNotification` con filtros y permite reenviar manualmente reseteando los intentos; el cron sigue reintentando y avisando de fallos.

## Decisiones del dominio

- Guardar instantes como `timestamptz` y minutos de horarios como hora civil del negocio. La zona horaria IANA se aplica al generar y presentar slots.
- Modelar ocupación con intervalos semiabiertos `[inicio, fin)` e incluir el tiempo de preparación/limpieza en la ocupación. Usar exclusión GiST por profesional para reservas no canceladas, con `btree_gist` en una migración SQL.
- Guardar precio, duración y márgenes aplicados en la reserva. Revalidar en una transacción e impedir que los formularios CRUD escriban directamente en reservas.
- El flujo público (`/reservar`) reutiliza `calculateAvailability` y `createBooking`; funciona como invitado (si está permitido) o con sesión de cliente y redirige al detalle de `/cuenta`. Los invitados normalizan el teléfono y no vinculan cuentas automáticamente. La creación pública registra intentos por hash de IP en `RateLimitEvent` (20 intentos por 15 minutos) y se apoya en la restricción GiST para carreras.
- Una sola identidad Better Auth. Roles resueltos en el servidor; perfiles Customer y Staff separados. Una coincidencia de datos de contacto no concede acceso a historiales anteriores: la vinculación automática exige email verificado y una única coincidencia activa. Los clientes solo ven y modifican sus propias reservas; el ámbito se comprueba siempre en servidor con el `customerId` vinculado al usuario.
- El calendario administrativo usa **CalendarKit Pro 2.0.0** (MIT) como componente cliente con vistas día/semana/mes/próximas, navegación por rango y filtro por profesional. Las reservas se cargan en el servidor por rango y alcance de rol; la lógica de disponibilidad, estados y creación sigue en Booking Core.
- Los precios se guardan como enteros en céntimos y Dashild los presenta y edita como moneda (`format: "currency"`, `currency: "EUR"`, `minorUnits: true`).
- La apariencia del panel (modo de tema, color primario, logo y tipografía) se guarda en `BusinessSettings.appearance.panel` desde **Configuración → Panel** y se aplica en `src/app/dashboard/layout.tsx` y en las rutas del panel (`panel.theme` y `panel.brand`); las fuentes se sirven como WOFF2 locales desde `public/fonts/panel/` con `@font-face` en `panel-fonts.css`.
- La normalización de contactos de Clientes y Personal vive en `hooks.beforeSave` del runtime (`src/dashild/hooks.ts`), por lo que cubre formularios y CSV; los teléfonos usan el campo común nativo `phone` de Dashild. La cancelación de reservas usa el formulario nativo de acciones de Dashild y guarda el motivo indicado. La tabla de reservas usa filtros de rango de fecha y presets relativos, con etiquetas de opciones traducidas decorando `runtime.filterOptions`; el dashboard usa `panel.home` para ocultar el subtítulo y el modelo de las cards, e incluye un widget personalizado de acciones rápidas y tarjetas móviles para próximas citas. La pestaña de terminología y la información general usan `PageForm` (con selects nativos de idioma, zona horaria, país y prefijo telefónico).
- El cliente Prisma se reutiliza por instancia caliente de Node.js; en Neon se recomienda la URL pooled para ejecución y la directa para migraciones.

---

## Arquitectura objetivo BookingCore 1.0 (auditoría cerrada 2026-12-25)

> Lo anterior describe la implementación base verificada (`BASE-*`). Lo siguiente es la arquitectura objetivo **aprobada**; su implementación está pendiente y se rige por [TODO.md](../TODO.md) y los [ADR](adr/README.md). No se ha modificado código por la consolidación documental.

### Capas y fronteras

- **Core/aplicación:** `src/domain` + casos de uso, esquema Prisma/migraciones, eventos/outbox, reglas de disponibilidad/ocupación/capacidad/precios; sin UI/Next/Dashild/plantilla.
- **Panel:** Dashild (`src/dashild`, framework administrativo genérico de Darío) + páginas/componentes propios de BookingCore; no contiene dominio de reservas; toda mutación crítica pasa por casos de uso del dominio.
- **Infraestructura/operaciones:** adaptadores email Resend/SMTP, scheduler Netlify/externo, storage serverless, scripts bootstrap/doctor/upgrade/backup, Netlify/VPS/Docker.
- **Plantillas:** `src/templates/<slug>` con presentación, tema, assets, copy ES/EN, SEO y seed; nunca duplican reserva/auth/panel/dominio. Plantillas iniciales: Norte Barbería y Centro de estética.

### Modelo funcional objetivo (resumen; ver ADR-001/002/003/004)

- `Booking` + `BookingItem` (snapshots inmutables, fulfilment, orden) + `Allocation` diferenciada (`StaffAllocation`, `ResourceExclusiveAllocation`, `ResourceSharedUsage`, `SessionAllocation`) + `Hold` expirable + `BookingEnvelope`/gap; estados comercial/fulfillment/ocupación separados; máquina de estados central con inicio anticipado, `interrupted`, liberación temprana, corrección auditada, expiración de pendientes.
- Catálogo: `Service`, `ServiceCategory`, `ServiceVariant`, `StaffService`, `StaffServiceVariant` (herencia null/0, precedencia por campo), `Pack`/`PackItem` sum/fixed/prorrateo, requisitos de recursos (`ServiceResourceRequirement`), `Resource` exclusivo/compartido capacidad, `ResourceGroup`.
- Horarios: `ScheduleRule`/`ScheduleSeason`/`ScheduleException`/`Block`/`StaffAbsence` por ámbito, precedencia determinista, DST con Temporal, márgenes `Bpre/D/Bpost/G` nunca recortados, impacto de cambios de agenda.
- `GroupSession` (evita colisión con `Session` de Better Auth) + `GroupSessionEnrollment`/`Seat` con capacidad max/min, plazas, asistencia, precio por plaza/fijo; `Series` con ocurrencias materializadas/límites 60/1 año/recurrencia; `WaitlistEntry`/`Offer` FIFO sin autoasignación.
- Seguridad/identidad: `CustomerContact` compartido, claim legacy con evidencia, fusión manual/doble cuenta confirmada, RBAC canónico en dominio + adapter Dashild, MFA opcional/step-up, sesiones revocables, `CustomerIdentityVerification`, tokens invitado hash/TTL/revocados, OTP anti-fuerza bruta, outbox transaccional con claim/lease y tokens fuera del cuerpo almacenado.
- Auditoría append-only redactable; privacidad/export/anonimización/retención; backup/restore con reaplicación de redacciones.
- i18n ES/EN completa; panel por usuario independiente de formato regional/zona/moneda.
- **Fuera de 1.0:** pagos (solo documentación, sin tablas/adaptadores/stubs), WhatsApp/SMS, API pública/webhooks, sincronización externa de calendarios (solo descarga ICS en 1.0), widget incrustable, marketing/fidelización, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor licencias/DRM.

### Concurrencia y PostgreSQL

- Locks ordenados: ámbitos (`Staff`/`Resource`/`ResourceGroup`/`GroupSession`) ordenados por tipo/id → `Booking`/`BookingItem`/`Enrollment`/`Hold`/`Allocation` ordenados por id; transacciones cortas sin HTTP; reintento acotado de deadlocks; versión optimista e idempotencia.
- GiST para staff y recurso exclusivo; **capacidad compartida por máximo de ocupación simultánea mediante barrido de eventos bajo lock de recurso** (no suma de intersecciones); capacidad de sesiones por lock/contador atómico con `CHECK`; snapshots históricos honestos y migración expand/backfill/contract.

### Integraciones y dependencias

- Dashild A–D (Darío): A P0 seguridad/integridad; B/C/D P1 i18n/locale-nullable/editor relaciones con delegación, rollback y locks; requisitos de integración/cierre 1.0, no bloquean el inicio del dominio.
- CalendarKit Pro 2.0.0 (MIT) como presentación; nunca fuente de verdad ni mutación directa.
- Email Resend/SMTP, scheduler Netlify/externo, PostgreSQL estándar, Docker/VPS; ICS solo descarga; PDF/CSV como informes.

Ver también: [scope-1.0.md](scope-1.0.md), [ADRs](adr/README.md), [security.md](security.md), [operations.md](operations.md), [quality.md](quality.md).

## Estado de implementación H3 (2026-12-26)

Motor avanzado de reservas implementado sin ampliar el alcance 1.0 ni modificar Dashild:

- **Horarios avanzados:** `src/domain/h3-schedules.ts` resuelve reglas semanales, temporadas, excepciones de fecha y cierres con precedencia determinista y DST vía `Temporal`; `marginOverflowPolicy` estricto por defecto configurable desde negocio; análisis de impacto sin mutar reservas.
- **Catálogo/multiservicio/packs:** resolver efectivo por campo ya existente, variantes excluyentes por `groupKey`, cotización multi-item/pack con hash/versión e idempotencia (`booking-quote.ts`, `pricing.ts`), confirmación atómica con locks y GiST, reprogramación por nueva cotización.
- **Parciales/huecos:** `partial-booking.ts` cancela items, crea huecos internos no ofrecibles y libera huecos validados/auditados; `Booking.occupancyExempt` permite que la fuente de verdad sea `StaffAllocation` (GiST) en reservas con huecos liberados.
- **Recursos:** exclusivos con GiST, compartidos por máximo simultáneo con barrido bajo lock, grupos con auto-selección, requisitos múltiples, bloqueos/horarios propios y reservas resource-only (`resources.ts` + filtrado de slots en `availability-engine.ts`).
- **Sesiones grupales:** cupo/seats bajo lock de sesión, holds perezosos, precios por plaza/fijo, mínimo solo aviso, asistencia/no-show (`group-sessions.ts`).
- **Recurrencia y lista de espera:** series materializadas con `occurrenceKey` único y todo-o-nada (`series.ts`); waitlist FIFO con ofertas que no bloquean plaza ni auto-reservan (`waitlist.ts`).
- **ICS:** descarga autenticada por reserva/sesión/serie con token de invitado, sin feed/sync (`ics.ts` + `/api/ics/**`).

## Estado de implementación H4 (2026-12-26)

Clientes, privacidad, autenticación administrativa, notificaciones, CSV e i18n implementados sobre las migraciones `20261226110000_h4_clients_privacy_auth_notifications`, `20261226120000_h4_builtin_role_permissions`, `20261226130000_h4_hashed_recovery_codes` y `20261226140000_h4_passkeys`, sin ampliar el alcance 1.0:

- **Clientes/cuentas:** contactos múltiples con verificación OTP/token hash, claim legacy con revisión, fusión manual con confirmación dual, campos personalizados tipados con bloqueo clínico, consentimientos versionados, preferencias, terceros desactivados por defecto con beneficiario verificado, modalidad pública `guests|registered|both` compatible con legacy y bloqueo online granular.
- **Privacidad:** `PrivacyRequest` con legal hold, exportación JSON con token hash/TTL/un solo uso, rectificación, anonimización conservando reservas/estadísticas, retención con dry-run y redacción de auditoría; runbook de restore en [operations-privacy-restore.md](operations-privacy-restore.md).
- **Auth/sesiones:** Better Auth `1.7.32` con `twoFactor` TOTP + códigos de recuperación de un solo uso con hash HMAC-SHA256 en `RecoveryCode` (sin cifrado reversible y con backup codes internos del plugin vaciados) + passkeys WebAuthn vía `@better-auth/passkey` `1.7.32` (`PASSKEY_RP_ID`/`PASSKEY_ORIGIN`, registro con sesión fresca en `/dashboard/seguridad`, login passkey en panel/cliente, auditoría `security.passkey_registered/removed/signed_in` y alertas). Política MFA `requireMfa` que obliga TOTP al personal no-cliente (la passkey no sustituye TOTP), step-up dinámico con contraseña + TOTP/código de recuperación si MFA está activa, sesiones listadas sin tokens, límites concurrentes y duración absoluta, revocación en cambios sensibles y alertas de seguridad. Pendiente prueba con autenticador físico/E2E virtual authenticator.
- **Notificaciones:** `EmailProvider` Resend/SMTP/outbox, outbox transaccional at-least-once con supersesión, plantillas ES/EN versionadas con allowlist/preview/restore, recordatorios 1440/30 configurables, preferencias y notificaciones internas panel/cuenta.
- **CSV:** parser/límites, preview sin escritura con staging cifrado, confirmación parcial/atómica idempotente, exportación con token temporal y neutralización de fórmulas.
- **i18n:** `next-intl` con catálogos ES/EN, locale de usuario independiente del formato regional, emails/plantillas/legales ES/EN y glosario [i18n-glossary.md](i18n-glossary.md).

Detalle y pendientes legales/DJ, prueba con autenticador físico/E2E WebAuthn virtual, SMTP real, RPO/RTO/staging y límites i18n en [h4-clientes-privacidad-auth-notificaciones-csv-i18n.md](h4-clientes-privacidad-auth-notificaciones-csv-i18n.md).
