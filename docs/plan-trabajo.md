# Plan de trabajo — Booking Core

**Fecha:** 2026-12-19
**Base actual:** `9a25de9` + upgrade a Dashild `0.1.0-alpha.19` · Next.js 16 · Prisma 7 · Neon PostgreSQL · Netlify Free · Resend
**Estado:** demo funcional y desplegada en https://booking.lidaka.xyz, todavía no lista para vender como plantilla cerrada. Los 18 issues reportados a Dashild (#1–#18) están resueltos; #14–#18 se cerraron en alpha.19 y se eliminaron los workarounds de tema, fechas, acciones y moneda.

## Objetivo

Convertir la demo actual en una plantilla vendible (previsiblemente en CodeCanyon, categoría Web Applications — confirmar categoría vigente en Envato) para barberías/peluquerías, con instalación documentada, datos de demo limpios, cumplimiento legal, área de cliente y calidad de soporte.

## Prioridad 0 — Bloqueantes antes de enseñar o vender

1. **Cuentas de cliente o retirar señales falsas**
   - Mientras no exista `/cuenta`, ocultar/renombrar “Mi cuenta” en la cabecera pública, “Acceder a mi cuenta” en la confirmación y cualquier texto que prometa un área de cliente.
   - Alternativa: implementar primero la Fase 1 de este plan.
2. **Legal y privacidad**
   - Páginas de Política de privacidad, Términos y condiciones, Aviso legal y Cookies.
   - Enlazarlas desde el checkbox del formulario de reserva y desde el footer.
   - Datos del responsable tomados de `BusinessSettings` (nombre, razón social, NIF, dirección, email).
   - Consentimiento y base jurídica; política de conservación; procedimiento de borrado/exportación.
   - Banner de cookies solo si se añaden analítica/marketing.
3. **Seguridad y limpieza de producción**
   - Rotar la contraseña del propietario que se compartió por chat.
   - Rotar la API key de Resend si se ha expuesto en logs o archivos locales; dejar solo la de Netlify y una de desarrollo separada.
   - Configurar DMARC en `_dmarc.lidaka.xyz` (`v=DMARC1; p=none; rua=mailto:admin@lidaka.xyz`).
   - Eliminar reservas/clientes/servicios de prueba de producción y crear un seed de demo reproducible.
   - Revisar variables de entorno de Netlify (contextos production/dev/branch) y secretos del repo.
4. **Timezone coherente**
   - `panel.timezone`/filtros de Dashild están fijados a `Europe/Madrid`; `BusinessSettings.timezone` es editable.
   - Leer la zona del negocio para filtros/formato de fechas o documentar que el panel usa una zona fija.
5. **Aviso de fallos de notificación**
   - Si un email queda `failed` tras los reintentos, avisar al negocio (email de alerta o panel de notificaciones); hoy queda silencioso en `BookingNotification.lastError`.
   - Revisar el límite de 5 intentos y el tiempo de reintento de la Scheduled Function.

## Fase 1 — Área de cliente (la mayor carencia de producto)

- Registro público en `/cuenta/registro` cuando `publicRegistration` esté activo; email verificado obligatorio; login, recuperación y reset.
- Crear `User` rol `customer` + `Customer` vinculado en transacción; normalización de email/teléfono con hooks.
- Vinculación segura con clientes invitados:
  - automática solo por email verificado coincidente;
  - por teléfono solo mediante acción manual del admin.
- Panel `/cuenta`: próximas citas, historial, detalle, perfil y cierre de sesión; `/dashboard` sigue prohibido para `customer`.
- Crear reserva autenticado reutilizando `calculateAvailability` + `createBooking`, sin aceptar `customerId` del navegador.
- Cancelar y reprogramar propias reservas respetando `allowCancellation`, `allowRescheduling`, `cancellationMinutes`, `reschedulingMinutes`; validar disponibilidad y conflicto GiST; mantener servicio/profesional o definir alcance.
- Auditoría `BookingEvent` (creada, confirmada, reprogramada, cancelada, motivo, actor) e historial visible.
- Emails al cancelar/reprogramar y anulación del recordatorio antiguo al mover la cita.
- Tests de autorización y E2E completos.

## Fase 2 — Operación del panel

- Acciones de admin para crear acceso de cliente, vincular cuenta existente por email, reenviar invitación y desvincular.
- Reprogramar/editar una reserva desde el panel con validación de disponibilidad y email de modificación (el helper `notifyBookingModified` ya existe).
- Ver estado de cuenta web en Clientes (sin cuenta / invitada / activa / verificada).
- Opcional: drag & drop en CalendarKit Pro con Server Action autorizada; nunca actualizar fechas solo en cliente.
- Bandeja/registro de notificaciones fallidas y reenvío manual.

## Fase 3 — Demo y contenido vendible

- Seed de demo urban barber coherente: nombre, textos, logotipo, favicon, dirección, teléfono, WhatsApp, email, horarios, servicios, profesionales, redes y fotos.
- Revisar fotos de stock: las imágenes de Unsplash deben ser coherentes con el equipo; documentar autoría/licencia (Unsplash permite uso comercial, sin atribución obligatoria, pero conviene registrar fuentes y no sugerir que son empleados reales).
- Revisar fuentes locales (Bebas Neue/Manrope, licencia OFL) y añadir créditos.
- Iconos/PWA (manifest, apple-touch-icon), `robots.txt`, `sitemap.xml`, Open Graph image, metadatos sociales y datos estructurados `LocalBusiness`.
- Textos legales y de conversión; estados vacíos, errores, carga y formularios.
- Ofrecer un script `db:seed:demo` y otro `db:cleanup-demo` o instrucciones claras para demo.

## Fase 4 — Calidad, seguridad y rendimiento

- Matriz de permisos por rol (owner, receptionist, staff, customer) y pruebas de acceso directo a URLs/Server Actions.
- Tests de notificaciones (creada, confirmada, cancelada, modificada, recordatorio, reintentos, deduplicación).
- Test de la Scheduled Function y de la ventana de recordatorio; revisar consumo de créditos Netlify.
- Accesibilidad (axe, teclado, foco, contraste), Lectura de `prefers-reduced-motion`, formularios con errores anunciados.
- Rendimiento: Lighthouse/Core Web Vitals; imágenes AVIF/WebP + `srcset`; fuentes locales ya optimizadas; LCP del hero.
- Matriz cross-browser: Chromium, Firefox, WebKit/Safari; móviles 320–430 px.
- Seguridad: cabeceras/CSP, rate limiting de auth y formularios, revisiones de dependencias, backups Neon y plan de restauración, monitorización de errores.
- Ejecutar `pnpm dashild doctor`, `pnpm lint`, `pnpm typecheck`, unitarias, integración, E2E y build en CI.

## Fase 5 — Empaquetado y publicación en Envato

- Documentación de comprador:
  - requisitos;
  - instalación local con Neon/Lerd;
  - despliegue Netlify paso a paso y variables de entorno;
  - configuración de Resend y DNS (SPF/DKIM/DMARC);
  - creación de propietario y seed demo;
  - personalización de marca, servicios, horarios y textos;
  - actualización, backup/restore y soporte.
- Demo pública separada con datos limpios y credenciales de demo sin privilegios destructivos.
- Revisar requisitos de Envato/CodeCanyon: licencias de imágenes/fuentes, ausencia de secretos, código original, documentación, soporte, política de actualizaciones, descripción, capturas y vídeo.
- Definir alcance vendido: reservas básicas + panel + web; pagos/depósitos, WhatsApp y PWA pueden ser extras o versiones posteriores.
- Pruebas finales sobre una instalación limpia y empaquetado de release/versionado.

## Decisiones abiertas antes de retomar

1. ¿Vender como **plantilla de barbería urbana concreta** (posicionamiento de nicho) o como **Booking Core** genérico con tema barber de demo?
2. Registro de clientes: ¿abierto con email verificado o solo por invitación del negocio?
3. ¿Reprogramar permite también cambiar profesional/servicio o solo fecha/hora?
4. ¿Incluir pagos/depósitos en la v1 o dejarlos para una versión posterior?
5. ¿Integración WhatsApp opcional (Meta Cloud API / Evolution API) o solo email en la v1?
6. Idioma de venta: ¿solo español, o español + inglés?
7. ¿Publicación en CodeCanyon/ThemeForest? Confirmar categoría, requisitos y comisión vigentes antes de preparar assets.

## Criterio de “lista para vender”

- [ ] No hay enlaces rotos ni promesas de funcionalidades inexistentes.
- [ ] Páginas legales y consentimientos completos.
- [ ] Producción sin credenciales/datos de prueba filtrados; DMARC/Resend/DNS documentados.
- [ ] Área de cliente o alcance 100% honesto sin “Mi cuenta” falso.
- [ ] Reprogramar/cancelar cubierto o fuera de alcance explícitamente.
- [ ] Emails y recordatorio verificados con alertas de fallo.
- [ ] Tests de roles, notificaciones, móvil y navegadores en verde.
- [ ] Demo seed, documentación de instalación y soporte listos.
- [ ] Revisión de licencias de fotos/fuentes/dependencias y ausencia de secretos.
