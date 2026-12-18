# PostgreSQL

Una sola fuente de verdad: `prisma/schema.prisma` y `prisma/migrations/`. La primera migración crea las cuentas, sesiones y verificaciones de Better Auth, el enum de roles y `Service`. `Service.priceCents` es un entero; PostgreSQL comprueba los rangos de precio, duración, margen y orden. El slug tiene un índice único.

En local, `lerd db:create booking_core --service postgres` crea `booking_core` y `booking_core_testing` en el servicio existente. Comprueba el puerto publicado desde el host (`podman port lerd-postgres`, si el contenedor usa este nombre). Las credenciales y el puerto pueden variar entre instalaciones. No uses `prisma db push` en una instancia existente.

En producción, usa una URL directa para migrar y la URL pooled de Neon para ejecución, con TLS. Reserva una rama de pruebas para validar migraciones, autenticación e integridad antes de aplicarlas a producción.

**Copias:** en local usa los snapshots de Lerd para la base del proyecto; en producción configura la ventana de restauración apropiada de Neon y verifica periódicamente una restauración en una rama aislada. Conserva control de acceso y una política de retención también para exportaciones que contengan información personal.
