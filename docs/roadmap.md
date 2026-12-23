# Plan y criterios de salida

**Estado:** Booking Core está en Dashild `0.1.0-alpha.21`, con P0, P1 y P2 implementados sobre Next.js 16, Prisma 7, Better Auth, PostgreSQL y despliegue Netlify/Neon.

**Completado:**

- **Fase 0-4:** login, roles, recursos nativos de Dashild, configuración, disponibilidad, calendario CalendarKit Pro, reservas con GiST, emails con Resend, cola de notificaciones y cron.
- **Fase 5 — Web pública:** landing urban barber, reserva para invitados o clientes, confirmación, legal, SEO/OG/JSON-LD, PWA, cabeceras de seguridad.
- **Fase 6 — Cliente:** registro verificado, invitación del panel, `/cuenta/aceptar`, recuperación de contraseña, historial, perfil, reserva autenticada, cancelación, reprogramación, auditoría `BookingEvent` y emails.
- **Fase 7 — Operación:** acciones de cuentas de cliente en el panel, reprogramación desde el panel con `notifyBookingModified`, pantalla de notificaciones con reenvío manual, matriz de autorización con tests, tests de notificaciones/recordatorio, accesibilidad axe, cabeceras/CSP, CI, backups documentados y seed/cleanup de demo.

**Pendiente opcional / P3:**

- Drag & drop de eventos en CalendarKit (la acción Reprogramar ya valida y mueve reservas).
- Empaquetado comercial: demo pública con credenciales limitadas, materiales de venta, licencias finales y release versionada para Envato/CodeCanyon.
