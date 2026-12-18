# Autenticación

Dashild usa una única sesión de Better Auth, persistida mediante Prisma. El servidor obtiene el rol actual del usuario en PostgreSQL y lo pasa a las políticas Dashild. La admisión a `/dashboard` rechaza el rol `customer`; `Service` permite lectura a propietario, recepción y personal, y creación y edición exclusivamente a propietario. El borrado está deshabilitado: se puede desactivar un servicio.

El bootstrap del propietario es exclusivamente CLI, transaccional y utiliza el hash de Better Auth. El registro público está deshabilitado hasta que se implemente el registro de clientes verificado con su consentimiento. `role` se guarda en PostgreSQL y no se acepta desde el cliente.

La recuperación de contraseña usa los mecanismos de Better Auth. Configura un proveedor transaccional mediante `RESEND_API_KEY` y `EMAIL_FROM`, o `EMAIL_OUTBOX` durante `next dev`. Los archivos de la bandeja local contienen enlaces de un solo uso: deben quedar fuera del repositorio y borrarse tras las pruebas.

El flujo de vinculación de clientes existentes y las políticas de acceso a reservas propias se implementarán con los perfiles Customer y Staff. El acceso a un historial previo no se concederá por una coincidencia de datos.
