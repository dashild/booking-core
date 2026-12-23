# Operaciones: backups, restauración y monitorización

## Backups

### Neon

Neon conserva historial de cambios en la rama de producción según el plan contratado (point-in-time recovery y branches). Antes de una migración o cambio arriesgado:

1. Crea una rama de respaldo desde la rama `production` en el panel de Neon o con `neonctl branches create`.
2. Anota su identificador y fecha; una rama de respaldo es una copia restaurable al instante mientras Neon mantenga la retención.
3. No elimines la rama de respaldo hasta haber validado la migración en producción.

Consulta la retención disponible en **Project → Settings → Storage / Branches** de tu proyecto Neon.

### Copia lógica portable

Además del historial de Neon, programa o ejecuta copias lógicas con `pg_dump`:

```sh
# Usa la URL DIRECTA (sin pooler) para una copia consistente.
pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges \
  --file="backup-booking-$(date +%Y%m%d-%H%M).dump"

# Lista el contenido del archivo antes de guardarlo fuera del servidor.
pg_restore --list backup-booking-YYYYMMDD-HHMM.dump | head
```

Guarda los archivos fuera de la máquina de despliegue y con cifrado en reposo. No incluyas el archivo en Git. Si el cliente `pg_dump` es más nuevo que el servidor PostgreSQL verás un aviso no fatal `unrecognized configuration parameter "transaction_timeout"` al restaurar; el resto de la copia se restaura correctamente. Para eliminarlo, usa una versión de `pg_dump`/`pg_restore` alineada con el servidor.

### Restauración

Para una restauración de comprobación o de emergencia:

```sh
# 1. Crea una base vacía de destino (nunca restaures encima de producción sin ventana de mantenimiento).
createdb "$SCRATCH_DATABASE_URL"

# 2. Restaura la copia.
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$SCRATCH_DATABASE_URL" backup-booking-YYYYMMDD-HHMM.dump

# 3. Aplica migraciones pendientes si la copia es anterior al código desplegado.
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" pnpm prisma migrate deploy

# 4. Verifica datos y que la aplicación arranca contra esa base antes de apuntar producción.
```

Para Neon, si la restauración es puntual, crea una rama desde el punto PITR deseado, valida y cambia `DATABASE_URL`/`DIRECT_URL` a esa rama o restaura desde un backup lógico en una rama nueva.

El procedimiento `pg_dump`/`pg_restore` se probó con la base de pruebas local: copia completa, restauración en una base temporal y comprobación de tablas y migraciones. Repite el simulacro mensualmente o antes de cada release.

## Monitorización y alertas

- **Errores de servidor**: `src/instrumentation.ts` exporta `onRequestError` y escribe una línea JSON en los logs de la función de Netlify con mensaje, digest, método, ruta sin query y contexto de la ruta. No instala un proveedor externo; si el negocio usa Sentry, Datadog o similar, conecta ahí el manejador.
- **Notificaciones de reservas**: cada envío queda en `BookingNotification` con estado, intentos y `lastError`. El cron `booking-notifications` reintenta pendientes/fallidos cada 5 minutos; tras 5 intentos envía un aviso al email del negocio configurado en `BusinessSettings`. El panel muestra **Notificaciones** con filtros y reenvío manual.
- **Logs de funciones**: en Netlify → Functions → `booking-core-dashild` / `booking-notifications`; revisa despliegues y errores 5xx.
- **Neon**: revisa uso de almacenamiento, conexiones y métricas de la rama de producción. Configura alertas de consumo si el plan lo permite.
- **Resend**: revisa la entrega, rebotes y que el dominio siga verificado. Mantén SPF, DKIM y DMARC (`v=DMARC1; p=none; rua=mailto:admin@tudominio`) en DNS.
- **Disponibilidad**: un monitor externo gratuito puede comprobar `GET /` y `GET /reservar` cada 5–15 minutos. No monitorices `/dashboard` sin sesión porque redirige.

## Función programada y créditos de Netlify

- `netlify/functions/booking-notifications.mts` tiene `schedule: "*/5 * * * *"`. Solo se ejecuta en el deploy de producción.
- Las funciones programadas de Netlify no se exponen como endpoint HTTP público: una petición manual a `/.netlify/functions/booking-notifications` responde `403`. La comprobación en producción se hace por los logs de la función; consulta la API de Netlify o el CLI:

```sh
pnpm dlx --package=netlify-cli@27 netlify logs --source functions \
  --function booking-notifications --since 30m
```

Las líneas esperadas son `Duration: ...` y `booking-notifications { ok: true, remindersQueued: 0, delivered: 0 }` (los números varían si hay reservas próximas o notificaciones pendientes). El estado `schedule: "*/5 * * * *"` se puede confirmar con `GET /api/v1/sites/{site_id}/functions` de la API de Netlify.

- Netlify Free incluye 300 créditos/mes. Cada deploy de producción consume 15 créditos y las invocaciones de funciones se miden por GB-hora (10 créditos por GB-hora con 1 GB de memoria). Una función cada 5 minutos son 288 ejecuciones/día; si cada una tarda décimas de segundo el consumo mensual suele ser reducido, pero revísalo en **Billing → Usage** o en la API de Netlify si aumentan las reservas o los reintentos.
- Si el tráfico crece, reduce la frecuencia a `*/10` o `*/15` aceptando que el recordatorio llegará con menos margen, o mueve los reintentos a un worker dedicado.

## Demo y datos de prueba

- Las imágenes subidas desde el formulario de Personal/Servicios se guardan en la tabla `MediaAsset` de PostgreSQL (máximo 2 MB por archivo) y se sirven en `/media/<id>` con caché inmutable. Entran en los backups de Neon/`pg_dump`; si mueves la base, se mueven con ella.
- `DEMO_SEED=true pnpm demo:seed` carga el negocio ficticio **Norte Barbería**, servicios, equipo, clientes y reservas de ejemplo.
- `DEMO_CLEANUP=true pnpm demo:cleanup` elimina reservas `DEMO-BK-*`, clientes `demo-customer-*`, profesionales y servicios de demo que no tengan reservas reales asociadas. No borra la configuración del negocio.
- El seed actualiza `BusinessSettings`, incluido `publicRegistration: true`. Si no quieres registro abierto, desactívalo después en **Configuración → Reservas**.
- En una instalación de cliente real no ejecutes el seed de demo ni compartas credenciales de demo.
- **Modo demo público**: con `DEMO_MODE=true`, `DEMO_ADMIN_EMAIL`/`DEMO_ADMIN_PASSWORD` y `DEMO_ALLOWED_DB_HOSTS` (hosts de la rama demo) definidos, `pnpm demo:reset` (y la Scheduled Function `demo-reset` cada 6 horas) vacía usuarios, reservas, medios y configuración y recarga Norte Barbería creando la cuenta administradora compartida con ficha de personal inactiva. Suprime los correos reales, bloquea cambios de rol/correo/estado/contraseña de la cuenta demo y de creación de administradores, limita escrituras/subidas por IP, oculta la demo de buscadores y muestra aviso persistente con el próximo reinicio. Úsalo solo contra una base dedicada de demo y con backup previo; ver [deployment](deployment.md#demo-pública-cuenta-compartida-y-reinicio-automático).
