# Booking Core

Base reutilizable de reservas para un único negocio por instalación. Integra Next.js, Dashild, Better Auth y PostgreSQL. El panel incluye los recursos nativos de **Servicios, Clientes, Personal y Reservas**, widgets de resumen y acciones rápidas, un **calendario** operativo con creación manual de reservas, **configuración del negocio** y gestión de **disponibilidad** (horarios individuales, ausencias, bloqueos y cierres). El área pública tiene una **landing con estética urbana de barbería**, flujo de reserva para invitados o clientes identificados, límite de intentos por IP, página de confirmación y correos de confirmación/cancelación con recordatorio 30 minutos antes. El registro público de cuentas y el área privada del cliente están pendientes en el [plan](docs/roadmap.md).

## Desarrollo local

Requisitos: Node.js 22, pnpm 12, Porto 0.1.0 y el PostgreSQL de Lerd ya disponible.

```sh
porto detect
porto doctor
porto install --js --locked
lerd db:create booking_core --service postgres
cp .env.example .env.development.local
```

Configura `DATABASE_URL` con el puerto publicado por Lerd y las credenciales de esa instalación. `BETTER_AUTH_SECRET` debe ser aleatorio (`openssl rand -base64 32`). `BETTER_AUTH_URL` debe coincidir con el origen desde el que abres la aplicación. Define `EMAIL_OUTBOX=.local-mail` para recoger el correo de desarrollo en una bandeja local.

```sh
pnpm db:deploy
pnpm owner:create
pnpm dev
```

`owner:create` lee `OWNER_NAME`, `OWNER_EMAIL` y `OWNER_PASSWORD` del entorno o de `.env.development.local`, ignorado por Git. Usa una contraseña de 12 a 128 caracteres y retírala del archivo tras el alta. El comando requiere que todavía no exista un propietario. Abre `http://localhost:3000/dashboard`.

## Comprobaciones

```sh
pnpm dashild doctor
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
```

Las pruebas de integración necesitan el PostgreSQL de pruebas (`source .env.spike && pnpm test:integration` en el entorno local actual) y comprueban reservas concurrentes y la restricción GiST.

Para las pruebas E2E, usa `booking_core_testing` y crea un propietario de pruebas. Arranca la app conectada a esa base, configura `E2E_BASE_URL`, `E2E_OWNER_EMAIL` y `E2E_OWNER_PASSWORD`, instala el navegador con `pnpm exec playwright install chromium` y ejecuta `pnpm test:e2e`. Las pruebas cubren recursos nativos, configuración, calendario, dashboard y anchos móviles de 320 a 430 px.

El flujo de autenticación, panel y persistencia está validado en `next dev` con Lerd y en el despliegue de Node.js de Netlify con Neon. Consulta [despliegue](docs/deployment.md) para configurar Netlify, las variables de entorno y las migraciones.

Consulta la [arquitectura](docs/architecture.md), el [procedimiento de despliegue](docs/deployment.md) y los [hallazgos de Dashild y Porto](docs/upstream-feedback.md).
