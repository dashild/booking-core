# TODO — Booking Core

Ver plan detallado en [docs/plan-trabajo.md](docs/plan-trabajo.md).
Base actual: implementación P0 + área de cliente P1 (diciembre 2026) · producción https://booking.lidaka.xyz

## P0 — Bloqueantes antes de vender

- [x] Ocultar “Mi cuenta” y “Acceder a mi cuenta” mientras no exista `/cuenta` (también retirados los enlaces de login de invitado en `/reservar`).
- [x] Crear páginas legales: `/privacidad`, `/terminos`, `/aviso-legal` y `/cookies`.
- [x] Enlazar la política de privacidad y condiciones desde el checkbox del formulario y el footer legal común.
- [ ] Rotar contraseña del propietario compartida por chat (acción manual pendiente).
- [ ] Rotar/separar API key de Resend; confirmar variables por contexto en Netlify (acción manual pendiente).
- [x] Añadir registro DMARC en Cloudflare (`_dmarc.lidaka.xyz`, `v=DMARC1; p=none; rua=mailto:admin@lidaka.xyz`) — hecho por el usuario.
- [x] Limpiar reservas/clientes de prueba de producción (eliminados 9 bookings y 9 clientes `Prueba Web *`; se conservan datos demo y reservas reales).
- [x] Crear seed demo reproducible (negocio, servicios, personal, horarios, redes, dirección; `DEMO_SEED=true pnpm demo:seed`).
- [x] Alinear la zona horaria del panel/filtros con `BusinessSettings.timezone` (el dashboard crea el runtime y pasa el timezone del negocio en cada petición).
- [x] Alertar al negocio de notificaciones fallidas tras 5 intentos (aviso al email de `BusinessSettings`).

## P1 — Área de cliente

- [x] `/cuenta/registro`, `/cuenta/login`, `/cuenta/recuperar`, `/cuenta/restablecer` y `/cuenta/verificar` con Better Auth + Resend. El registro solo está disponible si `publicRegistration` está activo.
- [x] Crear `User` rol `customer` y `Customer` vinculado en transacción (se conserva la coincidencia de invitado para vincularla al verificar el email).
- [x] Vinculación automática solo por email verificado con una única coincidencia activa; nunca se vincula por teléfono.
- [x] `/cuenta`: próximas citas, historial, detalle con historial de eventos y perfil editable.
- [x] Crear reserva autenticado reutilizando el motor de disponibilidad y redirigir al detalle de la cita.
- [x] Cancelar propias reservas con `allowCancellation`, `cancellationMinutes`, diálogo de confirmación y motivo opcional.
- [x] Reprogramar propias reservas con `allowRescheduling`, `reschedulingMinutes`, GiST y selección de nueva hora.
- [x] Tabla `BookingEvent` de auditoría e historial (`created`, `confirmed`, `modified`, `cancelled`; actor y motivo).
- [x] Email de cancelación/reprogramación y anulación de recordatorios pendientes anteriores.
- [x] Tests unitarios de política, integración de propiedad/auditoría/vinculación y E2E de cliente (registro verificado, reserva, reprogramación, cancelación, perfil y recuperación de contraseña).

## P1 — Panel administrativo

- [x] Acciones en Clientes: crear acceso/invitar, vincular cuenta por email, reenviar invitación y desvincular. El cliente invitado activa su cuenta con contraseña en `/cuenta/aceptar`.
- [x] Estado de cuenta web visible en Clientes (`Sin cuenta`, `Cuenta sin verificar`, `Cuenta verificada`).
- [x] Acción de reprogramar reserva con validación de disponibilidad, bloqueo por profesional/GiST y fecha/hora en la zona del negocio.
- [x] Disparar `notifyBookingModified` al modificar/reprogramar desde el panel y registrar el evento de auditoría con actor `admin`.
- [ ] Opcional: drag & drop en CalendarKit con Server Action autorizada (no incluido en esta entrega; se usa la acción Reprogramar).
- [x] Vista de Notificaciones con filtros de estado/tipo, último error e intentos, y reenvío manual que reinicia el presupuesto de reintentos y entrega de inmediato.

## P2 — Demo y contenido

- [ ] Seed urban barber coherente: nombre, slogan, textos, servicios, equipo, precios, horarios, dirección, teléfono, WhatsApp, email y redes.
- [ ] Revisar fotos de Unsplash y documentar fuentes/licencias; evitar fotos de personal genéricas que parezcan empleados reales.
- [ ] Añadir créditos de fuentes OFL (Bebas Neue/Manrope) y fotografías.
- [ ] Favicon, iconos, manifest PWA, `robots.txt`, `sitemap.xml`, Open Graph e `LocalBusiness` JSON-LD.
- [ ] Revisar textos de conversión y estados vacíos/error/carga.
- [ ] Script de seed y limpieza de demo.

## P2 — Calidad y seguridad

- [ ] Matriz de autorización por rol (owner, receptionist, staff, customer).
- [ ] Tests de notificaciones, recordatorio, reintentos y deduplicación.
- [ ] Probar Scheduled Function en producción y revisar créditos Netlify.
- [ ] Auditar accesibilidad (axe, foco, contraste, teclado, `prefers-reduced-motion`).
- [ ] Lighthouse/Core Web Vitals (LCP hero, imágenes, fuentes).
- [ ] Probar Chromium, Firefox y WebKit/Safari; móviles 320–430 px.
- [ ] Cabeceras/CSP, rate limiting auth/formularios, auditoría de dependencias.
- [ ] Backups Neon + procedimiento de restauración; monitorización de errores.
- [ ] CI con `dashild doctor`, lint, typecheck, unit, integration, E2E y build.

## P3 — Empaquetado y Envato/CodeCanyon

- [ ] Documentación de comprador: instalación, Netlify/Neon/Resend/DNS, seed, personalización, backups y actualización.
- [ ] Demo pública limpia con credenciales de demo y sin datos de pruebas.
- [ ] Revisar requisitos y categoría vigentes de Envato.
- [ ] Revisar licencias de fotos, fuentes, dependencias y ausencia de secretos.
- [ ] Descripción, capturas, vídeo y política de soporte/versiones.
- [ ] Definir v1: reservas + panel + web; decidir si pagos/depósitos, WhatsApp, PWA e inglés entran o se posponen.
- [ ] Prueba de instalación limpia y release versionada.

## Decisiones abiertas

- [ ] Nicho barbería vs. Booking Core genérico con tema de demo.
- [ ] Registro abierto con verificación vs. solo invitación del admin.
- [ ] Cambio de profesional/servicio al reprogramar.
- [ ] Pagos/depósitos en v1.
- [ ] WhatsApp opcional (Meta Cloud API / Evolution API) o solo email.
- [ ] Idiomas de venta (español / inglés).

## Dashild — seguimiento upstream

Issues abiertos reportados el 2026-12-19:

Resueltos en Dashild `0.1.0-alpha.19` (2026-12-19):

- [x] [#14](https://github.com/dashild/dashild/issues/14) tema oscuro inicial antes de pintar — `ThemeScript`.
- [x] [#15](https://github.com/dashild/dashild/issues/15) `date`/`datetime` con zona horaria del panel e hidratación.
- [x] [#16](https://github.com/dashild/dashild/issues/16) validación servidor de `ActionDefinition.form` en `runAction`.
- [x] [#17](https://github.com/dashild/dashild/issues/17) escala de reglas `min`/`max` con `minorUnits`.
- [x] [#18](https://github.com/dashild/dashild/issues/18) docs de widgets personalizados y receta de calendario.

Workarounds eliminados en la app: script de tema propio (ahora `ThemeScript`), celda `businessDate` (ahora celdas nativas), límite manual del motivo de cancelación (ahora validación de acción en servidor) y máximo de precio ajustado a unidades mayores (`100_000` €).
