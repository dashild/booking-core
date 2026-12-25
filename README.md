# Booking Core — Norte Barbería

Plantilla de reservas para un negocio único construida con **Next.js 16, Prisma 7, Better Auth, Dashild `0.1.0-alpha.22` y PostgreSQL**. Incluye una web pública de barbería urbana, reserva online para invitados o clientes, área privada de cliente y panel de administración.

## Funcionalidades

- **Web pública**: landing urban barber con servicios, equipo, galería, horarios, ubicación, SEO/Open Graph, JSON-LD `HairSalon`, PWA/manifest, `robots.txt` y `sitemap.xml`.
- **Reserva online** (`/reservar`): servicio, profesional, fecha y hora con `calculateAvailability`; invitados o clientes con sesión; revalidación en servidor, rate limiting y confirmación.
- **Área de cliente** (`/cuenta`): registro con verificación de email, login, recuperación de contraseña, invitación del negocio, próximas citas, historial, perfil, reserva autenticada, cancelación y reprogramación con las reglas del negocio.
- **Panel Dashild** (`/dashboard`):
  - recursos de Servicios, Clientes, Personal, Reservas y Notificaciones;
  - calendario con CalendarKit Pro, disponibilidad, configuración y widgets;
  - invitación/vinculación/desvinculación de cuentas de cliente;
  - reprogramación de reservas con validación de disponibilidad;
  - estado de notificaciones y reenvío manual;
  - Personal con acceso al panel (Administrador/Recepción/Profesional) y foto por subida o URL;
  - «Mi cuenta» en el pie del sidebar con la ficha de personal vinculada;
  - campos comunes nativos de Dashild en Configuración (idioma, zona horaria, país, moneda y teléfonos con prefijo) y teléfonos de Clientes/Personal;
  - campos nativos `color` (selector de color del calendario en Personal/Servicios con paleta), `url` (logo, fotos e imágenes con subida local o URL) y `time` (reprogramación de reservas);
  - **Configuración → Panel**: modo de tema (sistema/claro/oscuro), color de acento de Dashild, logo propio que sustituye el icono de Dashild y 10 tipografías populares de Google Fonts servidas en local.
  - **Menú de tema en el header**: dropdown con Sistema, Claro y Oscuro (opción activa marcada) que aplica el modo al instante sin alternar por clic.
- **Correo transaccional**: Resend con plantillas HTML/texto para verificación, recuperación, invitación, confirmación, modificación, cancelación y recordatorio; cola `BookingNotification` con reintentos y alerta al negocio tras 5 fallos.
- **Auditoría**: `BookingEvent` registra creación, confirmación, reprogramación y cancelación con actor y motivo.
- **Cron**: función programada de Netlify cada 5 minutos para recordatorios (~30 min antes) y reintentos.
- **Modo demo** (`DEMO_MODE=true`): cuenta administradora pública en `/login`, aviso persistente con próximo reinicio, calendario semanal por defecto, agenda y contacto ficticios no contactables, `noindex`, límites de escritura por IP, `pnpm demo:reset` y función programada `demo-reset` cada 6 horas; correos reales suprimidos y base aislada obligatoria mediante `DEMO_ALLOWED_DB_HOSTS`. No usar sobre una base con datos reales.

## Desarrollo local

Requisitos: Node.js 22, pnpm 12 y PostgreSQL 16 (el proyecto actual usa Lerd; también sirve cualquier PostgreSQL con `btree_gist`).

```sh
porto detect
porto doctor
porto install --js --locked
cp .env.example .env.development.local
# Configura DATABASE_URL, BETTER_AUTH_SECRET y BETTER_AUTH_URL.
pnpm db:deploy
pnpm owner:create
pnpm demo:seed     # opcional, requiere DEMO_SEED=true
pnpm dev
```

`owner:create` lee `OWNER_NAME`, `OWNER_EMAIL` y `OWNER_PASSWORD` (contraseña de 12 a 128 caracteres) del entorno o de `.env.development.local`, que está ignorado por Git. El registro público de clientes se activa en **Dashboard → Configuración → Reservas → Permitir registro público de clientes**.

Para cargar o limpiar los datos ficticios de **Norte Barbería**:

```sh
DEMO_SEED=true pnpm demo:seed
DEMO_CLEANUP=true pnpm demo:cleanup
```

`demo:cleanup` elimina las reservas, clientes, profesionales y servicios de demostración sin tocar reservas reales asociadas. Consulta [operaciones](docs/operations.md).

## Comprobaciones

```sh
pnpm dashild doctor
pnpm lint
pnpm typecheck
pnpm test:unit
source .env.spike && pnpm test:integration
pnpm build
```

Para E2E, usa la base de pruebas (`booking_core_testing`), arranca la app y define `E2E_BASE_URL`, `E2E_OWNER_EMAIL` y `E2E_OWNER_PASSWORD`:

```sh
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
pnpm test:e2e:cross-browser
```

La suite incluye recursos, configuración, calendario, panel, área de cliente, notificaciones, accesibilidad con axe, cabeceras/SEO/PWA y humo en Firefox/WebKit. El CI de GitHub Actions está en `.github/workflows/ci.yml`.

## Documentación

- [Alcance BookingCore 1.0 (congelado)](docs/scope-1.0.md)
- [Roadmap consolidado / TODO](TODO.md) y [Roadmap](docs/roadmap.md)
- [ADRs de auditoría](docs/adr/README.md)
- [Arquitectura](docs/architecture.md)
- [Visión](docs/vision.md)
- [Seguridad y matriz de roles](docs/security.md)
- [Operaciones: backups, monitorización y créditos](docs/operations.md)
- [Calidad y pruebas](docs/quality.md)
- [Despliegue en Netlify/Neon y portabilidad Docker](docs/deployment.md)
- [Créditos y licencias de la demo](docs/demo-assets.md)
- [Plan de trabajo (histórico, sustituido)](docs/plan-trabajo.md)
- [Hallazgos de Dashild y Porto](docs/upstream-feedback.md)
