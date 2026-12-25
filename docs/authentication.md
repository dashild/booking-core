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

---

## BookingCore 1.0 — Identidad, RBAC, MFA y acceso invitado (objetivo aprobado)

> La sección anterior describe la base implementada. Requisitos objetivos en [ADR-002](adr/ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md) y tareas `BC-SEC-*`, `BC-RBAC-01`, `BC-CLIENTS-01`, `BC-AUTH-01`, `BC-PRIV-01` de [TODO.md](../TODO.md).

- **Fuente única de rol/autorización:** `User.role`/roles y permisos canónicos en dominio; eliminar `Staff.panelRole` como fuente de autorización (derivar/eliminar tras migración); roles personalizados + permisos + excepciones individuales; `Actor`/PolicyEngine de dominio puro con adapter en Dashild; `staff` otras agendas/citas solo si el negocio lo autoriza; permisos por campo/contacto/historial/notas internas/export/merge/bloqueo.
- **Identidad de clientes:** `User` cuenta / `Customer` ficha / `CustomerContact` contactos; teléfonos compartidos sin unicidad global ni prueba de identidad; auto-vinculación solo email verificado en flujo controlado; fichas legacy `legacy_unverified` no auto-vinculadas por correo actual; claim por reserva/ficha con evidencia/OTP/revisión; link manual verificado/auditado; fusión manual/doble cuenta solo identidad comprobada + confirmación de ambos titulares; cambio de email verificado.
- **Invitados y tokens:** verificación por enlace/OTP configurable, hash SHA-256, TTL, uso único, revocación/rotación, scope estricto a reserva; OTP anti-fuerza bruta (intentos atómicos, backoff, invalidación, tiempos/mensajes uniformes); verificación separada de aprobación comercial (`autoConfirm=false` sigue pendiente); holds con expiración; tokens nunca en claro en outbox/notificaciones/logs/previews; confirmación pública sin PII sin token; bloqueo de reservas online granular conserva acceso/historial.
- **MFA/sesiones:** MFA opcional para todo el personal (TOTP/passkeys + recuperación hasheada), política del negocio que pueda exigirla; step-up/reautenticación para operaciones críticas; gestión de sesiones activas (listar/revocar una/todas), revocación en cambios sensibles/merge/bloqueo/anonimización, alertas; sesiones/rate limits compartidos y proxy de confianza; `disableSignUp` de Better Auth se mantiene; bootstrap owner solo CLI; dashboard inaccesible a `customer`.
- **Privacidad:** exportación/rectificación/PrivacyRequest/anonimización/retención; consentimientos versionados; auditoría append-only redactable; backups/restore reaplica redacciones. Campos clínicos/salud excluidos de 1.0.
- **Dependencias:** DSH-A P0 (incluida integridad de formularios y autorización sobre valores finales), DSH-B/C i18n/locale/nullable, DSH-D editor relaciones con delegación/rollback/locks; Dario único responsable de Dashild.
