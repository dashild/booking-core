# Autenticación

Dashild usa una única sesión de Better Auth, persistida mediante Prisma. El servidor obtiene el rol actual del usuario en PostgreSQL y lo pasa a las políticas Dashild. La admisión a `/dashboard` rechaza el rol `customer`; el área de cliente vive en `/cuenta`.

- El bootstrap del propietario es exclusivamente CLI (`pnpm owner:create`), transaccional y utiliza el hash de Better Auth. Crea también su ficha en `Staff` con `panelRole = owner`, de modo que el administrador forma parte del equipo.
- `role` se guarda en PostgreSQL y no se acepta desde el cliente. Los roles del panel (`owner`/Administrador, `receptionist`/Recepción, `staff`/Profesional) se asignan desde **Personal → Acceso al panel**; al asignar un rol se crea o vincula la `User` y se envía una invitación de equipo para crear contraseña en `/cuenta/aceptar`. Quitar el acceso cierra sesiones y elimina la cuenta de equipo si no es el último administrador.
- El correo de invitación de equipo usa el mismo flujo de token hasheado de 48 h que las invitaciones de cliente y redirige a `/login?activada=1` tras activar la cuenta.
- El pie del sidebar del panel («Mi cuenta») abre `/dashboard/cuenta` con el rol, la ficha de personal vinculada y accesos directos a calendario/edición.
- El registro público está controlado por `BusinessSettings.publicRegistration`. Cuando está activo, la Server Action de `/cuenta/registro` crea `User`+`Account`+`Customer` en una transacción, envía verificación por Resend y exige email verificado antes del primer login.
- El endpoint HTTP de sign-up de Better Auth sigue desactivado. Un cliente invitado por el panel no tiene contraseña hasta abrir el enlace de `/cuenta/aceptar`.
- La vinculación automática de un `Customer` invitado solo ocurre con email verificado y coincidencia única. La vinculación manual por email se hace desde el panel.
- La recuperación de contraseña usa Better Auth con plantillas propias; configura `RESEND_API_KEY` y `EMAIL_FROM`, o `EMAIL_OUTBOX` en desarrollo. Los archivos de la bandeja local contienen enlaces de un solo uso: no deben versionarse y conviene borrarlos tras probar.
- Consulta [seguridad](security.md) para la matriz de permisos, límites de intentos y cabeceras.
