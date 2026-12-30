# Netlify y Neon

La aplicación se despliega en **Netlify** (Next.js Runtime) y usa **Neon PostgreSQL** en producción. Netlify crea automáticamente una función serverless de Node.js que atiende SSR, Server Components, Route Handlers, Server Actions y las peticiones a `/api/*`. No hay que fijar ni versionar el plugin del runtime: Netlify lo mantiene actualizado.

## Desarrollo local

Usa `.env.development.local` (ignorado por Git) con `DATABASE_URL` apuntando al PostgreSQL de Lerd, `BETTER_AUTH_SECRET` aleatorio, `BETTER_AUTH_URL=http://localhost:3000` y opcionalmente `EMAIL_OUTBOX=.local-mail`. Para ejecutar la aplicación en Node:

```sh
pnpm install --frozen-lockfile
pnpm db:deploy
pnpm owner:create
pnpm dev
```

## Producción en Netlify

1. Crea el sitio en Netlify conectado al repositorio. El archivo `netlify.toml` define `pnpm build` y `publish = ".next"`; Netlify detecta Next.js y aprovisiona su runtime automáticamente.
2. Configura las variables de entorno del sitio:
   - `DATABASE_URL`: URL **pooled** de Neon con `sslmode=require` para ejecución (o la URL directa si el proyecto no tiene pooler activado).
   - `DIRECT_URL`: URL directa de Neon para migraciones, backups y restore.
   - `BETTER_AUTH_SECRET`: secreto aleatorio de 32 bytes en base64.
   - `BETTER_AUTH_URL`: dominio público, p. ej. `https://booking.lidaka.xyz`.
   - `RESEND_API_KEY` y `EMAIL_FROM` para correo transaccional y notificaciones de reservas (confirmación, cambios, cancelación y recordatorio). El dominio del remitente debe estar verificado en Resend.
   - `OPS_HEALTH_TOKEN` (>= 24 caracteres, sin placeholders conocidos) si se va a monitorizar `GET /api/health`; sin token el endpoint responde 404 fail-closed.
   - La función programada `booking-notifications` se despliega con el repositorio; en Netlify Free cuenta como consumo de funciones y tiene límite de 30 s por ejecución. Se ejecuta cada 5 minutos solo en el deploy de producción.
3. Aplica las migraciones desde una máquina de operaciones con `pnpm ops:bootstrap` (recomendado; valida entorno, aplica la línea base `20261228120000_bookingcore_1_0_baseline` y las migraciones posteriores de la revisión elegida en `prisma/migrations/`, ejecuta `db:verify` y crea el owner si se aportan credenciales) o `pnpm db:deploy` usando `DIRECT_URL`; no hace falta ejecutarlas en el build de Netlify. La 1.0 se instala sobre base nueva: **no hay upgrade ni compatibilidad desde `v0.1.0`**.
4. Crea el propietario con `pnpm owner:create` apuntando al entorno de producción (si no lo creó el bootstrap).
5. Despliega con `pnpm dlx netlify-cli@27 deploy --prod --build` o mediante un push si el repositorio está conectado a Netlify.
6. Configura el dominio personalizado en **Domain management** de Netlify y apunta el DNS del dominio al sitio (o usa el subdominio `*.netlify.app` para pruebas).

En Netlify Free el cómputo de funciones se mide en créditos (10 créditos por GB-hora, con 1 GB de memoria por defecto y hasta 60 segundos por invocación síncrona). El plan incluye 300 créditos al mes y cada deploy de producción consume 15 créditos. No aplica el límite de CPU de 10 ms por invocación de otros runtimes edge.

## Variables y secretos

Guarda los valores de desarrollo en `.env.development.local` y los de producción en las variables de entorno de Netlify; nunca en el repositorio. `DIRECT_URL` se usa para migraciones, backups y restore; `DATABASE_URL` es la conexión de la aplicación.

## Instalación limpia, actualizaciones y restore (bloque A 1.0)

- **Línea base única (2026-12-28):** la 1.0 parte de una base nueva con una sola migración, `prisma/migrations/20261228120000_bookingcore_1_0_baseline` (sustituye las 28 históricas; sin columnas/triggers legacy). `pnpm ops:bootstrap` o `pnpm db:deploy` la aplican; `pnpm db:verify` debe devolver `ok:true`/`issues:[]`/`warnings:[]` y `ops:version`/`/api/health` muestran una migración aplicada. **No existe migración/upgrade soportado desde `v0.1.0`** (tag histórico intacto; reinstalación limpia autorizada). Las actualizaciones futuras desde 1.0 usan migraciones controladas con preflight, backup obligatorio verificado y `ops:upgrade` (`--skip-build` en Netlify porque el build lo hace la plataforma); el esquema definitivo se aplica completo en la línea base, sin fases de migración desde la demo histórica.
- **Restore fail-closed:** `pnpm ops:restore` exige destino explícito (`RESTORE_DATABASE_URL`/`--target-url`, nunca `DATABASE_URL` implícito), `--yes --confirm <base>`, compara el destino con `DATABASE_URL` **y** `DIRECT_URL` (`--replace-active` si coincide), valida `.sha256` si existe y falla cerrado si la versión mayor de `pg_restore` no coincide con el servidor o no se puede determinar (`pg_client_server_mismatch`/`pg_version_check_failed`): alinea PG16/PG16. Ejecuta `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges`, reaplica privacidad (`privacy-restore --apply`) y termina con `db:verify`; `--dry-run` no crea la base ni descifra a disco. Detalle en [upgrade.md](upgrade.md), [ops-cli.md](ops-cli.md) e [installation.md](installation.md).
- **Estado de verificación:** línea base, bootstrap y restore adaptados al modelo único están cubiertos por la integración local (`143/143` con PG16 alineado) y `db:verify` verde; la validación real de instalación limpia/restore/rollback en staging Netlify/Neon/VPS productivo y el RPO/RTO de staging siguen pendientes.

## Compatibilidad

Prisma usa `prisma-client-js` y el adaptador `@prisma/adapter-pg` sobre el runtime Node.js de Netlify. Las conexiones se reutilizan por instancia caliente de la función; en Neon configura el pooling si el tráfico concurrente lo requiere. Verifica siempre el despliegue real ejecutando el flujo de login, dashboard y reserva pública.


## Demo pública: cuenta compartida y reinicio automático

La demo pública se activa con variables de entorno y una Scheduled Function de Netlify. **No la actives sobre una base con clientes reales**: el reinicio borra todas las tablas de negocio y de autenticación (incluidos usuarios, reservas, imágenes y sesiones).

### Requisitos recomendados

1. Usa una base **Neon dedicada a la demo** (rama o proyecto distinto del entorno real). Así los datos reales no se mezclan y el reinicio no los toca.
2. Haz una copia/backup antes de convertir una base existente: el primer reinicio elimina también usuarios y datos no demo.
3. Configura en Netlify (Production):
   - `DEMO_MODE=true`
   - `DEMO_ADMIN_EMAIL=demo@nortebarberia.test` (correo público de la cuenta demo; `.test` evita envíos reales)
   - `DEMO_ADMIN_PASSWORD=<contraseña pública de 12 a 128 caracteres>`
   - `DEMO_ALLOWED_DB_HOSTS=<host pooled>,<host directo>` con los hosts de la rama Neon de demo (separados por coma) **y** `DEMO_ALLOWED_DB_NAMES=<nombre-base-demo>` con el/los nombres exactos de base (separados por coma). La app falla cerrada si falta o no coinciden host **y** nombre; el hostname solo no basta. Nunca apuntes el modo demo a la base de un cliente.
   - `DEMO_TEMPLATE_SLUG=norte-barberia` o `centro-estetica` (opcional; por defecto `norte-barberia`; un valor desconocido falla cerrado).
   - `DATABASE_URL` / `DIRECT_URL` apuntando a la base de demo.
4. Ejecuta una vez la carga/reinicio inicial contra esa base (con la URL directa de Neon). `demo:seed`, `demo:cleanup` y `demo:reset` exigen `DEMO_MODE=true` **y** `DEMO_ALLOWED_DB_HOSTS` + `DEMO_ALLOWED_DB_NAMES` (fail-closed si falta o no coinciden host y nombre exacto de base); `seed`/`cleanup` también exigen `DEMO_SEED=true`/`DEMO_CLEANUP=true`:

```sh
DEMO_MODE=true DEMO_ALLOWED_DB_HOSTS="<host pooled>,<host directo>" \
DEMO_ALLOWED_DB_NAMES="<nombre-base-demo>" \
DEMO_ADMIN_EMAIL=demo@nortebarberia.test \
DEMO_ADMIN_PASSWORD='<contraseña>' DATABASE_URL="$DEMO_DATABASE_URL" \
DIRECT_URL="$DEMO_DATABASE_URL" pnpm demo:reset
```

`demo:cleanup` es consciente de plantilla (`--template`, `DEMO_TEMPLATE_SLUG` o ambas) y **solo borra una plantilla si `BusinessSettings` acredita su slug y al menos 2 marcadores ficticios**; las plantillas sin marcadores se omiten.

5. Despliega. La función programada `demo-reset` (`netlify/functions/demo-reset.mts`) se ejecuta cada 6 horas (`0 */6 * * *`): vacía y repuebla la demo en una transacción, recrea la cuenta `DEMO_ADMIN_*` como propietaria y vuelve a cargar la plantilla indicada por `DEMO_TEMPLATE_SLUG` (**Norte Barbería** por defecto o **Centro de estética**) con fechas relativas al momento del reinicio. Si `DEMO_MODE` no es `true`, la función no toca la base; `resetDemoData` revalida `DEMO_MODE`, credenciales y `DEMO_ALLOWED_DB_HOSTS` dentro del dominio.

### Qué hace el modo demo

- `/login` muestra el bloque **Acceso de demostración** con las credenciales públicas y el botón **Entrar en la demo**; el pie público enlaza a `/login`.
- Todas las páginas muestran un **aviso persistente de demo pública** con datos ficticios, frecuencia de reinicio y próximo reinicio calculado con la programación real (`0 */6 * * *` en UTC, mostrado en hora de Madrid).
- El logo, tema y tipografía de `Configuración → Panel` se guardan en la demo y vuelven a los valores iniciales en cada reinicio.
- La demo arranca en **calendario semanal** por defecto (el resto de instalaciones mantiene la vista diaria). El seed relativo de la plantilla elegida crea una agenda representativa con varios profesionales, servicios, horarios y todos los estados (pendiente, confirmada, en curso, completada, cancelada y ausencia); Centro de estética añade recursos compartidos, sesiones grupales y datos propios de su sector. La ficha de **Administrador Demo** queda inactiva y no aparece en el filtro de profesionales ni en estadísticas de personal.
- Los datos de contacto, ubicación, teléfono, WhatsApp y redes son **ficticios y no contactables** (`.test`, dirección `Calle de la Demostración 0, Ciudad Demo`, teléfono/WhatsApp vacíos, sin redes); no hay enlaces `tel:`, `wa.me`, Instagram ni TikTok de negocios reales.
- Se suprimen todos los correos reales (`DEMO_MODE=true`): Resend no se llama y las acciones de invitación/notificación no envían mensajes a terceros.
- La cuenta administradora de la demo no puede cambiar su correo, rol, estado activo ni contraseña desde la interfaz ni por los endpoints de Better Auth (`change-password`, `set-password`, `update-user`, `change-email`, `delete-user`, `reset-password`, `request-password-reset`, `send-verification-email`); cualquier intento se rechaza. Tampoco se pueden crear ni ascender administradores desde Personal. El resto de cambios de visitantes se revierte en el siguiente reinicio.
- Los endpoints de escritura del panel, subidas de medios, ajustes y creación rápida tienen límites de tasa adicionales por IP en modo demo (60 escrituras / 10 min y 15 subidas / 10 min).
- `robots.txt` bloquea todo el sitio, `sitemap.xml` queda vacío y las páginas llevan `X-Robots-Tag`/metadata `noindex, nofollow` solo con `DEMO_MODE=true`: la demo no se indexa como negocio real.
- El reinicio, seed, cleanup y los endpoints de auth comprueban `DEMO_ALLOWED_DB_HOSTS` **y** `DEMO_ALLOWED_DB_NAMES` antes de tocar la base. `demo:seed` y `demo:cleanup` exigen `DEMO_MODE=true` + aislamiento (host y nombre exactos) y fallan cerrados si faltan; `demoStaffChangeError` bloquea cualquier cambio de personal si `DEMO_MODE=true` no tiene credenciales demo válidas. El reinicio solo lo ejecuta la Scheduled Function `demo-reset` (no hay ruta pública `/api/demo/reset`); si falla, los logs muestran `demo-reset failed` y los datos anteriores permanecen.
- Si quieres cambiar la frecuencia a 12 horas, edita el `schedule` de `netlify/functions/demo-reset.mts` a `0 */12 * * *` y `DEMO_RESET_HOURS`/`DEMO_RESET_SCHEDULE` en `src/domain/demo-schedule.ts` (la etiqueta visible se actualiza con esa constante).
- El reinicio es atómico (`TRUNCATE ...` + seed dentro de una transacción), invalida sesiones activas y tarda ~2–6 s en Neon. En Netlify Free la función añade 4 invocaciones/día (o 2 con 12 h); no está expuesta como endpoint HTTP público.

### Antes de activar en producción

Si Booking Core ya está en producción con datos que quieras conservar, expórtalos o crea una rama de respaldo en Neon. El primer `pnpm demo:reset` con `DEMO_MODE=true` reemplaza todo el contenido (incluido el propietario real) por la demo limpia. Para un entorno real de cliente mantén `DEMO_MODE` desactivado y no despliegues estas credenciales.

---

## BookingCore 1.0 — Portabilidad y despliegue (Netlify y Docker/VPS)

> Objetivo aprobado tras auditoría; detalle en [ADR-004](adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md), [operations.md](operations.md) y `BC-OPS-01`/`BC-DIST-01` en [TODO.md](../TODO.md). La sección anterior describe el despliegue actual Netlify/Neon/Resend.

Runbook operativo de instalación, upgrade, rollback y restore en ambas
plataformas: [ops-cli.md](ops-cli.md). Ficheros nuevos: `Dockerfile`,
`docker-compose.yml`, `deploy/env.production.example` y
`deploy/systemd/booking-core*.service|timer`. La CLI operativa lee variables
del proceso (no asume `.env.development.local`); usa `--ops-env-file` solo si lo
indicas.

### Plataformas soportadas en 1.0

- **Netlify:** build Next, variables por contexto, Scheduled Function o scheduler externo, PostgreSQL gestionado/local con `btree_gist` (Neon no es requisito de código), límites de función/tiempo para PDF/exportaciones (jobs/stream si excede), sin filesystem local persistente.
- **VPS/Docker:** `Dockerfile` multi-stage Node 22/pnpm, `docker-compose` opcional (PostgreSQL local o gestionado), reverse proxy TLS con IP real/proxy confiable configurada (`TRUST_PROXY`), healthchecks/reinicio, cron del host/contenedor con secreto que invoca scheduler idempotente; sin APIs específicas de Netlify.
- **Configuración portable:** PostgreSQL `DATABASE_URL`/`DIRECT_URL`, `BETTER_AUTH_*`, proveedor email `RESEND` o `SMTP`, `SCHEDULER_MODE=netlify|external|none`, almacenamiento serverless (`MediaAsset` BD/interfaz futura object storage), plantilla activa (`TEMPLATE_SLUG`/manifest), locale/timezone/moneda del negocio.
- **Instalación y actualización:** `bootstrap/install` (validar entorno/DB/extensiones/migraciones/owner/plantilla/email/scheduler), `doctor`, `owner:create`, `upgrade` con backup/preflight/migraciones/build/smoke/rollback y preservación de `.env`/storage/extensiones/BD; documentación ES/EN; semver/changelog. La 1.0 se instala desde la **línea base única limpia** `20261228120000_bookingcore_1_0_baseline` (sin compatibilidad ni upgrade desde `v0.1.0`); las actualizaciones futuras se harán desde 1.0 con migraciones controladas y backup obligatorio; instalación limpia y upgrade/restore probados en **ambas plataformas** antes de 1.0.
- **Operación:** inventario de instalaciones gestionadas (versión app/plantilla/Dashild/esquema, dominio, hosting/BD, contrato/mantenimiento, healthchecks/alertas, backups/restore drills, scheduler/outbox/DLQ), monitorización/logs estructurados, backups PITR/lógico cifrado offsite y restauración con reaplicación de redacciones/privacidad; costes/dependencias lineales con instalaciones sin cifras inventadas.

### Fuera de 1.0

Pagos online/depósitos/conciliación (solo documentación futura, sin tablas/adaptadores/stubs), WhatsApp/SMS (módulo futuro), API pública/webhooks, sincronización bidireccional de calendarios (solo descarga ICS en 1.0), widget incrustable, marketing/fidelización, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor de activación de licencias/DRM. La expiración de licencia/mantenimiento no bloquea la instalación ni el acceso/exportación de datos.
