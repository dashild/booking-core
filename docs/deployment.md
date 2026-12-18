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
   - `DIRECT_URL`: URL directa de Neon solo para migraciones.
   - `BETTER_AUTH_SECRET`: secreto aleatorio de 32 bytes en base64.
   - `BETTER_AUTH_URL`: dominio público, p. ej. `https://booking.lidaka.xyz`.
   - `RESEND_API_KEY` y `EMAIL_FROM` para correo transaccional y notificaciones de reservas (confirmación, cambios, cancelación y recordatorio). El dominio del remitente debe estar verificado en Resend.
   - La función programada `booking-notifications` se despliega con el repositorio; en Netlify Free cuenta como consumo de funciones y tiene límite de 30 s por ejecución. Se ejecuta cada 5 minutos solo en el deploy de producción.
3. Aplica las migraciones con `pnpm db:deploy` usando `DATABASE_URL` igual a `DIRECT_URL` en una máquina de operaciones; no hace falta ejecutarlas en el build de Netlify.
4. Crea el propietario con `pnpm owner:create` apuntando al entorno de producción.
5. Despliega con `pnpm dlx netlify-cli@27 deploy --prod --build` o mediante un push si el repositorio está conectado a Netlify.
6. Configura el dominio personalizado en **Domain management** de Netlify y apunta el DNS del dominio al sitio (o usa el subdominio `*.netlify.app` para pruebas).

En Netlify Free el cómputo de funciones se mide en créditos (10 créditos por GB-hora, con 1 GB de memoria por defecto y hasta 60 segundos por invocación síncrona). El plan incluye 300 créditos al mes y cada deploy de producción consume 15 créditos. No aplica el límite de CPU de 10 ms por invocación de otros runtimes edge.

## Variables y secretos

Guarda los valores de desarrollo en `.env.development.local` y los de producción en las variables de entorno de Netlify; nunca en el repositorio. `DIRECT_URL` se usa únicamente para migraciones; `DATABASE_URL` es la conexión de la aplicación.

## Compatibilidad

Prisma usa `prisma-client-js` y el adaptador `@prisma/adapter-pg` sobre el runtime Node.js de Netlify. Las conexiones se reutilizan por instancia caliente de la función; en Neon configura el pooling si el tráfico concurrente lo requiere. Verifica siempre el despliegue real ejecutando el flujo de login, dashboard y reserva pública.
