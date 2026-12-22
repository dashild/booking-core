# Seguridad, roles y límites

## Autenticación

- Better Auth con Prisma/PostgreSQL y una única sesión por navegador.
- `owner:create` es la única vía para crear el primer propietario; no existe ruta pública para crear roles altos. Los administradores pueden otorgar el rol `owner` a un miembro del personal desde **Personal → Acceso al panel**, con invitación por correo y protección para no eliminar al último administrador.
- El registro público de clientes está controlado por `BusinessSettings.publicRegistration` y se activa o desactiva en **Dashboard → Configuración → Reservas**.
- El endpoint HTTP de sign-up de Better Auth permanece desactivado: el registro de clientes es una Server Action que valida, limita intentos y crea `User`, `Account` y `Customer` en una transacción.
- Las cuentas invitadas por el panel usan un token aleatorio hasheado en la tabla `Verification`, con caducidad de 48 h. Al activar la cuenta se crea la contraseña y se verifica el email.
- La vinculación automática de un `Customer` invitado solo ocurre con email verificado y coincidencia única; nunca se vincula por teléfono. La vinculación por email existente es una acción explícita del panel.
- Las contraseñas tienen un mínimo de 12 caracteres. La recuperación y la verificación usan enlaces de un solo uso enviados por Resend.
- Los enlaces con token de verificación, recuperación o invitación no se registran completos en los logs de la aplicación.

## Matriz de autorización

| Recurso / acción | owner | receptionist | staff | customer |
| --- | --- | --- | --- | --- |
| Servicios: leer | Sí | Sí | Sí | No |
| Servicios: crear/editar | Sí | No | No | No |
| Clientes: leer/crear/editar | Sí | Sí | No | No |
| Cuentas de cliente: invitar/vincular/desvincular | Sí | Sí | No | No |
| Personal: leer | Todos | Todos | Solo su fila | No |
| Personal: crear/editar | Sí | No | No | No |
| Reservas: leer | Todas | Todas | Solo las suyas | Área `/cuenta` propia |
| Reservas: cambiar estado | Sí | Sí | Sí | No en panel |
| Reservas: reprogramar | Sí | Sí | Sí (propias) | Solo propias si la política lo permite |
| Notificaciones: ver y reenviar | Sí | Sí | No | No |
| Calendario | Sí | Sí | Sí | No |

El acceso a `/dashboard` devuelve 404 para `customer`. Las acciones del panel se resuelven en servidor con el cliente Prisma aplicado al ámbito de la política; el navegador no envía `where` ni el ámbito. Las reservas propias del cliente se comprueban siempre contra el `customerId` vinculado al usuario de la sesión.

La matriz está cubierta por `tests/unit/policies.test.ts`, las pruebas de integración de propiedad/acciones y los E2E de cliente y panel.

## Límites de intentos

| Flujo | Límite | Almacenamiento |
| --- | --- | --- |
| Reserva pública | 20 intentos / 15 min por IP | `RateLimitEvent` |
| Registro público de cliente | 10 / 30 min por IP | `RateLimitEvent` |
| Aceptar invitación | 10 / 30 min por IP | `RateLimitEvent` |
| Reprogramar desde `/cuenta` | 20 / 15 min por IP | `RateLimitEvent` |
| API de Better Auth (global) | 100 peticiones / 60 s | Memoria del proceso |
| Inicio de sesión | 20 / 60 s | Memoria del proceso |
| Solicitud de recuperación / envío de verificación | 5 / 15 min | Memoria del proceso |
| Restablecer contraseña | 10 / 15 min | Memoria del proceso |

En Netlify cada instancia de función tiene su propia memoria; para un ataque distribuido o escalado horizontal conviene añadir un almacén compartido (por ejemplo Redis/Upstash) o reglas en el borde. El límite por IP de los formularios sí usa PostgreSQL y es compartido entre instancias.

## Cabeceras y transporte

`next.config.ts` envía en todas las respuestas:

- `Content-Security-Policy`: `default-src 'self'`, scripts/estilos propios e inline (Next.js los necesita), imágenes `https:` para permitir logos externos configurados, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` y `frame-ancestors 'none'`. En desarrollo se añaden `unsafe-eval`, `ws:` y `wss:` para HMR.
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
- `Strict-Transport-Security` con `max-age` de dos años.

`poweredByHeader` está desactivado y las cookies de sesión de Better Auth son `HttpOnly` y `SameSite=Lax`; en producción, sobre HTTPS, se marcan `Secure`.

## Secretos y operación

- `.env*` está ignorado; solo se versiona `.env.example`.
- Usa una `RESEND_API_KEY` de producción distinta de la de desarrollo. La clave local puede apuntar a una cuenta de pruebas; no la reutilices en Netlify.
- `BETTER_AUTH_SECRET` debe ser un valor aleatorio de al menos 32 bytes y diferente por entorno.
- La base de datos de producción se configura en variables de Netlify; las migraciones se ejecutan con `DIRECT_URL`.
- No publiques el panel de demo con credenciales de propietario reales: para una demo comercial crea un usuario con permisos limitados o un entorno separado.
- Consulta [operaciones](operations.md) para backups, restauración y monitorización.
