# ADR-004 — Infraestructura, outbox, instalación, actualización y recuperación ante fallos

**Estado:** aprobado conceptualmente; detalles técnicos pendientes de validación.  
**Prioridad:** P1 diseño. **Responsable:** Jaime/BookingCore.  
**Referencias:** rondas 1.1, 2, 4.1, 5, 6, 7, 8, actas; `docs/deployment.md`, `docs/operations.md`, `docs/quality.md`, `TODO.md` (`BC-SEC-05`, `BC-OPS-01`, `BC-NOTIF-01`, `BC-TEST-01`, `BC-REL-01`).

## Contexto

La aplicación actual funciona en Netlify + Neon + Resend con Scheduled Functions y outbox de correo parcial; los scripts asumen `.env.development.local`; no hay Docker/VPS, SMTP, scheduler alternativo, instalador/upgrade/doctor, inventario de instalaciones ni backup con reaplicación de redacciones. El modelo comercial es instalación independiente por negocio (gestionada inicialmente, futura edición licenciada), sin multi-tenant; una instalación = código + PostgreSQL propio + configuración.

## Decisiones aprobadas

### Portabilidad de ejecución

- Soportar **Netlify** y **VPS/Docker** (y Node estándar) con PostgreSQL local/gestionado 16+ con `btree_gist`; no dependencia de código Neon/Netlify específica más allá de adaptadores; `DATABASE_URL`/`DIRECT_URL`; `BETTER_AUTH_*`; `TZ/timezone` negocio; HTTPS/proxy de confianza (`TRUST_PROXY`/redes) para IP real/rate limit; headers/CSP.
- **Almacenamiento serverless sin filesystem persistente local:** 1.0 `MediaAsset` en PostgreSQL (imágenes ≤2MB con validación/magic bytes/saneamiento EXIF/límites) y exportaciones/PDF/outbox temporal en memoria/stream/BD o interfaz `ObjectStorage` futura (S3 compatible) con TTL; nunca asumir `uploads/` local persistente; backups incluyen media/DB; `EMAIL_OUTBOX` solo desarrollo/tests.
- **Email:** `EmailProvider` con implementación Resend (fetch) y **SMTP** configurable por env, outbox local solo dev; validación bootstrap/doctor; timeout/errores clasificados/reintentos outbox; proveedores futuros (WhatsApp/SMS) no implementados en 1.0 (solo arquitectura de canal en outbox/plantillas si no añade stubs vacíos).
- **Scheduler:** una única configuración por instalación (`SCHEDULER_MODE=netlify|external|none`); Netlify Scheduled Function o cron/worker externo/CLI con secreto, autenticación y **idempotencia**; misma lógica de casos de uso; expiración de holds perezosa en transacción, no dependiente solo del scheduler; registrar última ejecución/resultados.

### Outbox y entrega de notificaciones

- Outbox transaccional (`NotificationMessage`/tabla equivalente) creado en la **misma transacción** que booking/item/session/evento/auditoría; canales `email`, `in_app` (1.0) y extensible; estado `pending/processing/sent/failed/cancelled/superseded/dead`, `dedupeKey` único, `attempts/maxAttempts`, `nextAttemptAt`, `lockedBy/lockedAt/leaseUntil`, `providerMessageId`, `lastError`, `priority/category` (transaccional/operacional/comercial), `templateKey/locale/variables`, `expectedVersion/bookingVersion`.
- Worker con claim atómico `FOR UPDATE SKIP LOCKED`/update condicional, lease/TTL para recuperar colgados, backoff/jitter, DLQ/alerta al negocio, reenvío manual con reinicio controlado/historial. **No prometer entrega exactamente-una-vez extremo a extremo:** BD garantiza dedupe lógico/claim; proveedor (SMTP/Resend) es **at-least-once**, con idempotency key/Message-ID/`providerMessageId` según proveedor y política ante timeout ambiguo; documentado en docs/criterios.
- **Tokens fuera del outbox:** los mensajes no guardan tokens en claro (`recipient/subject/text/html/payload`); guardan referencia lógica; el dispatcher obtiene/genera/rota token/hash en el envío; reintento rota/revoca; snapshots/notificaciones históricas/preview/logs sin token; enlaces de invitado/verificación/OTP con TTL/revocación/un solo uso (ver ADR-002).
- Recordatorios múltiples configurables por negocio/servicio/tipo (default 24h y 30min; cliente puede desactivar no esenciales), reprogramación/cancelación/serie/sesión/waitlist generan/superseden mensajes obsoletos en la misma transacción; antes de enviar validar versión/estado/`startsAt` esperado; mensajes ya enviados no se pueden retractar del buzón/proveedor pero se revoca token/acceso; comunicaciones servicio vs comerciales con preferencias/consentimiento (sin campañas en 1.0).

### Instalación, actualización, operación y recuperación

- Scripts mínimos: `bootstrap/install` (validar Node/pnpm/env, PostgreSQL/`btree_gist`, migraciones `migrate deploy`, crear owner si no existe, validar plantilla/email/scheduler/storage, healthcheck), `doctor` (diagnóstico sin secretos), `owner:create`, `upgrade` (preflight/backup, migraciones expand/contract, build/smoke, preserva `.env`/storage/extensiones/BD, rollback), `backup/restore`, `version/health`; scripts actuales dejan de asumir solo `.env.development.local`.
- **Procedimiento migración/despliegue/rollback:** staging/canary con copia; backup PITR/lógico verificado; expandir→desplegar código→smoke→contraer; nunca migración destructiva con código incompatible; rollback app + restore/PITR o migración compensatoria; ventana de mantenimiento si aplica; documentar y probar en Netlify **y** Docker/VPS.
- **Inventario instalaciones gestionadas:** versión app/plantilla/Dashild/esquema/migraciones, dominio, proveedor hosting/BD, contrato/licencia/mantenimiento/fechas, healthchecks/alertas, último backup/restore drill, último cron/outbox fallos, incidencias, responsable; monitorización de `/`, `/reservar`, health protegido, logs estructurados `onRequestError`, alertas de caída/5xx/DLQ/backup/certificado.
- **Backups/restauración:** automáticos/PITR proveedor + `pg_dump` cifrado offsite; retención definida; restore drill periódico en base temporal; **reaplicación de redacciones/PrivacyRequests** después de restaurar backup anterior a la redacción (ledger/tombstones fuera del PII o con retención; reaplicar redacción/anonimización, verificar residuos, documentar limitaciones de backups antiguos/contenido PII); incluir media/DB; exportaciones temporales limpiadas.
- **Costes y dependencias lineales:** número de instalaciones multiplica deployments/funciones/containers, bases de datos (almacenamiento/conexiones/backups/PITR), dominios/DNS/TLS, dominios/volumen de correo, invocaciones cron/workers, almacenamiento de media/exportaciones, monitorización/logs y soporte/upgrades; sin inventar precios; presupuestar/medir por instalación y automatizar para que 20–50 sean sostenibles.
- **Comercialización técnica:** instalación personalizada cobro único + mantenimiento opcional; expiración de mantenimiento/licencia no bloquea instalación ni datos/exportación; sin servidor activación/DRM; futuras actualizaciones entregadas a contratos vigentes sin conexión de licencia; facturación/hosting aparte; no implementar tablas/puertos/adaptadores de pagos en 1.0 (solo documentación futura).

## Decisiones técnicas pendientes de validar

- Librería SMTP concreta y clasificación de errores/timeout/idempotencia; configuración de dominios/remitentes.
- Formato final de scripts (`bootstrap/doctor/upgrade`) y si se empaquetan como CLI; Dockerfile/Compose vs ejecución Node systemd.
- Estrategia de almacenamiento futuro `ObjectStorage` (S3/R2/Blob) y umbral para migrar de `MediaAsset` BD; límites de tamaño/tiempos PDF/export.
- Modelo de inventario (tabla interna/fichero/panel) y monitorización/alertas concretas; SLA/soporte.
- Almacén compartido de rate limiting (PostgreSQL vs Redis) y cola/jobs asíncronos si el volumen supera límites serverless.
- Procedimiento legal/técnico exacto de retención de backups y reaplicación de redacciones; proveedores/DPA.
- Formato de exportación de datos del negocio (`exportBusinessData`) y restauración en otra instalación.

## Consecuencias y criterios de aceptación

- Habilita `BC-SEC-05`, `BC-NOTIF-01`, `BC-OPS-01`, `BC-DIST-01`, `BC-TEST-01`, `BC-REL-01`.
- Aceptación: instalación/upgrade/rollback/restore probados en Netlify y Docker/VPS; scheduler único/auth/idempotente; email Resend+SMTP; outbox atómico sin pérdida/duplicado propio; tokens fuera; restore reaplica privacidad; documentación operativa/ES-EN; backups/restore drills; sin filesystem local persistente; inventario/alertas; ni DRM/servidor licencias ni pagos implementados.

## Estado de implementación

Parcial: Netlify/Neon/Resend/outbox local, `booking-notifications` cron, `onRequestError`, backups documentados y CI existen (`BASE-04/06`, `docs/operations.md`/`deployment.md`); faltan outbox transaccional/claim, SMTP, scheduler alternativo, Docker/VPS, scripts bootstrap/doctor/upgrade, inventario/healthchecks/alertas, restore con re-redacción, portabilidad multi-plataforma y tokens fuera del outbox.
