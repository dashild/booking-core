# Autenticación

Dashild usa una única sesión de Better Auth, persistida mediante Prisma. El servidor obtiene el rol actual del usuario en PostgreSQL y lo pasa a las políticas Dashild. La admisión a `/dashboard` rechaza el rol `customer`; el área de cliente vive en `/cuenta`.

- El bootstrap del propietario es exclusivamente CLI (`pnpm owner:create`), transaccional y utiliza el hash de Better Auth.
- `role` se guarda en PostgreSQL y no se acepta desde el cliente.
- El registro público está controlado por `BusinessSettings.publicRegistration`. Cuando está activo, la Server Action de `/cuenta/registro` crea `User`+`Account`+`Customer` en una transacción, envía verificación por Resend y exige email verificado antes del primer login.
- El endpoint HTTP de sign-up de Better Auth sigue desactivado. Un cliente invitado por el panel no tiene contraseña hasta abrir el enlace de `/cuenta/aceptar`.
- La vinculación automática de un `Customer` invitado solo ocurre con email verificado y coincidencia única. La vinculación manual por email se hace desde el panel.
- La recuperación de contraseña usa Better Auth con plantillas propias; configura `RESEND_API_KEY` y `EMAIL_FROM`, o `EMAIL_OUTBOX` en desarrollo. Los archivos de la bandeja local contienen enlaces de un solo uso: no deben versionarse y conviene borrarlos tras probar.
- Consulta [seguridad](security.md) para la matriz de permisos, límites de intentos y cabeceras.
