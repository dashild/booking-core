# Arquitectura de Booking Core

Una instalación por negocio: aplicación Next.js, base PostgreSQL, dominio y secretos propios. El monolito separa el dominio de reservas, persistencia Prisma, integración Dashild, interfaz pública y cuenta del cliente. El panel usa los recursos, políticas y acciones de Dashild; cualquier mutación de reservas debe pasar por el mismo motor que utiliza el flujo público.

## Fase 0: validación técnica

- Dashild `0.1.0-alpha.19`: scaffold oficial, App Router, Prisma 7, Better Auth, recursos declarativos, políticas y acciones de servidor. Sin `--tenancy`. El panel se monta en `/dashboard`. Incluye moneda en unidades menores (`minorUnits`), filtros de fecha/rango, formularios en acciones validadas también en servidor, hooks de escritura, widgets personalizados, tarjetas móviles en widgets de tabla, `PageForm`/`defineFormPage`, `ThemeScript` para el tema inicial antes de pintar y formato de fechas con la zona horaria del panel.
- Porto `0.1.0`: `detect`, `doctor`, `add` e `install --locked` delegan a pnpm. Porto no gestiona runtimes ni servicios; conserva el manifiesto y lockfile de pnpm.
- Lerd publica PostgreSQL 16 en `127.0.0.1:5432` para aplicaciones del host. El comando oficial `lerd db:create booking_core --service postgres` crea `booking_core` y `booking_core_testing`; `psql` confirmó el destino y la disponibilidad de `btree_gist`.
- Prisma genera el cliente tipado y los metadatos de Dashild desde un único esquema. El runtime usa `@prisma/adapter-pg` en Node.js, tanto en desarrollo con Lerd como en Netlify Functions con Neon. El modo de ejecución ya no depende de un runtime de Workers.
- La compilación de Next.js usa Webpack (`next build --webpack`) por compatibilidad con el árbol de dependencias actual; `next dev` puede usar Turbopack. Netlify detecta Next.js y aprovisiona automáticamente su runtime, que agrupa SSR, Server Components, Route Handlers y Server Actions en funciones Node.js.
- **Confirmado en Node:** migración en Lerd, propietario, login, protección de ruta, recursos nativos de Dashild, configuración, disponibilidad, calendario, widgets, creación de reservas y flujo público. Playwright verificó recursos, configuración, calendario, dashboard y reserva pública en móvil.
- **Producción:** la base Neon de producción tiene las migraciones aplicadas y datos de demostración; Netlify es el destino de ejecución de la aplicación. El flujo de autenticación y persistencia se valida contra la URL pública.

## Funciones serverless

Netlify ejecuta el servidor de Next.js en una función Node.js por despliegue. No solo son serverless las rutas `/api`:

- **Route Handler `/api/auth/[...all]`**: Better Auth para login, sesión, logout, recuperación y verificación.
- **SSR y Server Components**: `/` (landing dinámica), `/login`, `/forgot-password`, `/reset-password`, `/reservar`, `/reservar/confirmacion` y `/dashboard/[[...dashild]]` consultan PostgreSQL y se renderizan en servidor cuando corresponde.
- **Server Actions**: las mutaciones de recursos y acciones de Dashild, configuración, disponibilidad, calendario (incluida la carga de reservas por rango desde el cliente) y creación pública de reservas son funciones de servidor invocadas por POST dentro de las rutas anteriores; no son endpoints `/api` independientes.
- **Función programada de notificaciones**: `netlify/functions/booking-notifications.mts` se ejecuta cada 5 minutos en producción. Reintenta notificaciones pendientes/fallidas y envía el recordatorio de las reservas confirmadas que empiezan en los próximos 30 minutos (se envía entre 25 y 30 minutos antes). Las notificaciones se guardan en `BookingNotification` con clave única para evitar duplicados y no bloquean la reserva si falla el correo. Tras 5 intentos fallidos se envía un aviso al email del negocio configurado en `BusinessSettings`.
- **Correo transaccional**: Resend envía la confirmación al crear una reserva (pendiente o confirmada), la confirmación al confirmarla, el aviso de cancelación y el recordatorio. El flujo público exige email para garantizar la confirmación. Con `RESEND_API_KEY` y `EMAIL_FROM` configurados en Netlify; en desarrollo sin clave se escribe en `EMAIL_OUTBOX`.
- **Web pública y legal**: la landing y `/reservar` no muestran accesos de cliente mientras no exista `/cuenta`. Hay páginas de privacidad, términos, cookies y aviso legal con los datos de `BusinessSettings`; el formulario enlaza privacidad y condiciones, y el footer enlaza las cuatro páginas. El dashboard toma la zona horaria de `BusinessSettings` en cada petición para filtros y formato de fechas.

## Decisiones del dominio

- Guardar instantes como `timestamptz` y minutos de horarios como hora civil del negocio. La zona horaria IANA se aplica al generar y presentar slots.
- Modelar ocupación con intervalos semiabiertos `[inicio, fin)` e incluir el tiempo de preparación/limpieza en la ocupación. Usar exclusión GiST por profesional para reservas no canceladas, con `btree_gist` en una migración SQL.
- Guardar precio, duración y márgenes aplicados en la reserva. Revalidar en una transacción e impedir que los formularios CRUD escriban directamente en reservas.
- El flujo público (`/reservar`) reutiliza `calculateAvailability` y `createBooking`; las reservas de invitado normalizan el teléfono y no vinculan cuentas automáticamente. La creación pública registra intentos por hash de IP en `RateLimitEvent` (20 intentos por 15 minutos) y se apoya en la restricción GiST para carreras.
- Una sola identidad Better Auth. Roles resueltos en el servidor; perfiles Customer y Staff separados. Una coincidencia de datos de contacto no concede acceso a historiales anteriores.
- El calendario administrativo usa **CalendarKit Pro 2.0.0** (MIT) como componente cliente con vistas día/semana/mes/próximas, navegación por rango y filtro por profesional. Las reservas se cargan en el servidor por rango y alcance de rol; la lógica de disponibilidad, estados y creación sigue en Booking Core.
- Los precios se guardan como enteros en céntimos y Dashild los presenta y edita como moneda (`format: "currency"`, `currency: "EUR"`, `minorUnits: true`).
- La normalización de contactos de Clientes y Personal vive en `hooks.beforeSave` del runtime (`src/dashild/hooks.ts`), por lo que cubre formularios y CSV. La cancelación de reservas usa el formulario nativo de acciones de Dashild y guarda el motivo indicado. La tabla de reservas usa filtros de rango de fecha y presets relativos; el dashboard incluye un widget personalizado de acciones rápidas y tarjetas móviles para la tabla de próximas citas. La pestaña de terminología usa `PageForm`.
- El cliente Prisma se reutiliza por instancia caliente de Node.js; en Neon se recomienda la URL pooled para ejecución y la directa para migraciones.
