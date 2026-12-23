# TODO — Booking Core

Ver plan detallado en [docs/plan-trabajo.md](docs/plan-trabajo.md).
Base actual: P0 + P1 + P2 implementados (diciembre 2026) · producción https://booking.lidaka.xyz

## P0 — Bloqueantes antes de vender

- [x] Ocultar “Mi cuenta” y “Acceder a mi cuenta” mientras no exista `/cuenta` (también retirados los enlaces de login de invitado en `/reservar`).
- [x] Crear páginas legales: `/privacidad`, `/terminos`, `/aviso-legal` y `/cookies`.
- [x] Enlazar la política de privacidad y condiciones desde el checkbox del formulario y el footer legal común.
- [ ] Rotar contraseña del propietario compartida por chat (acción manual pendiente).
- [x] Rotar/separar API key de Resend y variables por contexto en Netlify — realizado por el usuario; `.env` local usa una clave de pruebas.
- [x] Añadir registro DMARC en Cloudflare (`_dmarc.lidaka.xyz`, `v=DMARC1; p=none; rua=mailto:admin@lidaka.xyz`) — hecho por el usuario.
- [x] Limpiar reservas/clientes de prueba de producción (eliminados 9 bookings y 9 clientes `Prueba Web *`; se conservan datos demo y reservas reales).
- [x] Crear seed demo reproducible (negocio, servicios, personal, horarios, contacto/ubicación ficticios; `DEMO_SEED=true pnpm demo:seed`).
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

## P1 — Ajustes de UI y administración (diciembre 2026)

- [x] Dashboard sin subtítulo técnico y cards de recursos limpias (sin «Modelo X»).
- [x] Contraste de Acciones rápidas corregido en claro/oscuro.
- [x] Badges traducidos y con tono por estado en Reservas, Clientes, Personal, Servicios, Notificaciones y widget de próximas citas.
- [x] Iconos en todas las acciones de Clientes/Reservas/Personal/Notificaciones; acción «Nueva reserva» en la cabecera de Reservas.
- [x] Filtros de Reservas revisados: opciones traducidas (estado/origen), orden claro y enlaces directos de calendario.
- [x] Subida de imagen (o URL) para fotografía de Personal e imagen de Servicios; almacenamiento en `MediaAsset` y ruta `/media/[id]`.
- [x] Selector de cliente del calendario con botón `+` y modal para crear cliente sin salir de la reserva.
- [x] Sidebar reagrupado: Panel (Dashboard, Calendario), Operaciones (Clientes, Reservas), Negocio (Personal, Servicios, Disponibilidad, Notificaciones, Configuración), ocultando recursos sin permiso.
- [x] Personal con rol de acceso al panel (incluido Administrador) y propietario como ficha de `Staff`; «Mi cuenta» funcional.
- [x] Migración `20261223090000_panel_roles_media` con backfill de `panelRole` y fichas de `Staff` para usuarios del panel.
- [x] Dashild `0.1.0-alpha.21`: usados los campos nativos `color` (color de calendario en Personal/Servicios con paletas y swatch en tablas), `url` (logo del negocio/panel, fotos e imágenes con subida `/media` o URL), `time` (hora en reprogramar reserva) y `currency` (selector ISO 4217 en Configuración); validación normalizada en servidor/cliente.
- [x] Dashild `0.1.0-alpha.22`: botón de tema del header convertido en dropdown con Sistema/Claro/Oscuro (opción activa marcada, envío de `mode` a `toggleTheme`); probado en E2E.
- [x] Configuración → Panel: selector visual de modo de tema y color de acento (paletas Dashild), subida de logo propio que sustituye `BrandMark` en el sidebar y selector de 10 tipografías Google Fonts locales (`Inter`, `Roboto`, `Open Sans`, `Lato`, `Montserrat`, `Poppins`, `Raleway`, `Nunito`, `Oswald`, `Playfair Display`) aplicadas al panel; persistido en `BusinessSettings.appearance.panel`.
- [x] Actualizado a Dashild `0.1.0-alpha.20` y adoptadas las APIs nativas: `panel.home` (subtitle false, cards sin modelo), `panel.navigation` (Dashboard en Panel y orden de grupos/recursos/páginas), `ColumnDefinition.labels`/`tone` semánticos en badges, y campos comunes `locale`/`timezone`/`country`/`phone` en Configuración y en teléfonos de Clientes/Personal. Eliminados los overrides `admin-page.tsx` y `panel-shell.tsx`; `Mi cuenta` usa ruta estática con `AdminShell` y los filtros traducidos se aplican decorando `runtime.filterOptions`.

## P2 — Demo y contenido

- [x] Seed urban barber coherente: Norte Barbería con textos, servicios, equipo, precios, horarios, dirección y contacto ficticios no contactables (`Calle de la Demostración 0, Ciudad Demo`, `.test`, teléfono/WhatsApp vacíos, sin redes).
- [x] Revisar fotos de Unsplash y documentar fuentes/licencias en `docs/demo-assets.md` y `/creditos`; el equipo usa monogramas si no hay foto propia.
- [x] Añadir créditos de fuentes OFL (Bebas Neue/Manrope) y fotografías en `/creditos` y footer.
- [x] Favicon, iconos 192/512/maskable, manifest PWA, `robots.txt`, `sitemap.xml`, Open Graph/Twitter image, JSON-LD `HairSalon` y preload de hero/fuentes.
- [x] Revisar textos de conversión y estados vacíos/error/carga (error boundaries, not-found, estados de envío y calendario).
- [x] Script de seed y limpieza de demo (`demo:seed`, `demo:cleanup`) probados; seed aplicado a producción.

## P2 — Calidad y seguridad

- [x] Matriz de autorización por rol (owner, receptionist, staff, customer) documentada y cubierta en `tests/unit/policies.test.ts`.
- [x] Tests de notificaciones, recordatorio, reintentos, aviso al negocio, reenvío y deduplicación.
- [x] Scheduled Function verificada en producción por logs (`*/5 * * * *`, ~0,8 s) y uso Netlify revisado (muy por debajo de límites).
- [x] Auditoría axe (0 violaciones públicas/cliente y 0 graves/críticas en panel), foco/teclado, contraste y `prefers-reduced-motion`; limitación moderada upstream de landmarks del sidebar documentada.
- [x] Lighthouse producción móvil: Rendimiento 90, Accesibilidad 100, Buenas prácticas 100, SEO 100; LCP 1,9 s `/` y 0,9 s `/reservar`, CLS 0,003.
- [x] Chromium y Firefox verificados en local; móviles 320–430 px cubiertos. WebKit no arranca en el host Arch por libs ABI de Ubuntu; configurado en CI `ubuntu-latest` con `playwright install --with-deps webkit`.
- [x] Cabeceras/CSP/HSTS, rate limits de auth/formularios y `pnpm audit --prod` sin vulnerabilidades.
- [x] Backups Neon + copia lógica documentada, simulacro `pg_dump`/`pg_restore` probado, `onRequestError` estructurado y monitorización documentada.
- [x] CI de GitHub Actions con PostgreSQL 16, `dashild doctor`, lint, typecheck, unit, integration, audit, build, arranque de producción, E2E y cross-browser.

## P3 — Empaquetado y Envato/CodeCanyon

- [ ] Documentación de comprador: instalación, Netlify/Neon/Resend/DNS, seed, personalización, backups y actualización.
- [ ] Demo pública limpia con credenciales de demo y sin datos de pruebas.
  - [x] Código de modo demo: `DEMO_MODE`, cuenta admin compartida en `/login`, `pnpm demo:reset`, Scheduled Function `demo-reset` cada 6 h (configurable a 12 h), supresión de correos reales y protección de la cuenta demo.
  - [x] Activado en producción el 2026-12-23: rama Neon `demo` creada desde `production` (la rama `production` conserva los datos originales como respaldo), Netlify apuntando a la rama `demo`, `DEMO_MODE=true`, cuenta pública `demo@nortebarberia.test` en `/login`, primer reset ejecutado y Scheduled Function `demo-reset` activa cada 6 h (`0 */6 * * *`).
  - [x] Mejoras de demo: aviso persistente con próximo reinicio, calendario semanal por defecto, agenda relativa representativa (6 estados, 3 barberos, 6 servicios), ficha `Administrador Demo` inactiva fuera de filtros/estadísticas, contacto y ubicación ficticios no contactables, `noindex`/`robots.txt`/`sitemap` vacío, `X-Robots-Tag` y badge Netlify ocultada.
  - [x] Seguridad de demo: aislamiento obligatorio por `DEMO_ALLOWED_DB_HOSTS`, bloqueo de endpoints auth sensibles, protección de la cuenta demo y de creación de owners, rate limiting extra por IP en escrituras/subidas, reset atómico que invalida sesiones activas y no expuesto como ruta pública; E2E de demo (`demo-mode.spec.ts`) en verde.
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

Issues abiertos reportados:

- [#20](https://github.com/dashild/dashild/issues/20) accesibilidad del shell (landmarks del sidebar y `h1` en login del scaffold) — abierto el 2026-12-22.
- [#21](https://github.com/dashild/dashild/issues/21) campos comunes nativos (idiomas, zonas horarias, países, ciudades y prefijos telefónicos) — abierto el 2026-12-23.
- [#22](https://github.com/dashild/dashild/issues/22) personalizar dashboard/sidebar sin copiar `AdminPage`/`AdminShell` y etiquetas de badge — abierto el 2026-12-23.
- [#24](https://github.com/dashild/dashild/issues/24) botón de tema del header como dropdown con las 3 opciones — resuelto en `0.1.0-alpha.22`.

Resueltos en Dashild `0.1.0-alpha.19` (2026-12-19):

- [x] [#14](https://github.com/dashild/dashild/issues/14) tema oscuro inicial antes de pintar — `ThemeScript`.
- [x] [#15](https://github.com/dashild/dashild/issues/15) `date`/`datetime` con zona horaria del panel e hidratación.
- [x] [#16](https://github.com/dashild/dashild/issues/16) validación servidor de `ActionDefinition.form` en `runAction`.
- [x] [#17](https://github.com/dashild/dashild/issues/17) escala de reglas `min`/`max` con `minorUnits`.
- [x] [#18](https://github.com/dashild/dashild/issues/18) docs de widgets personalizados y receta de calendario.

Workarounds eliminados en la app: script de tema propio (ahora `ThemeScript`), celda `businessDate` (ahora celdas nativas), límite manual del motivo de cancelación (ahora validación de acción en servidor) y máximo de precio ajustado a unidades mayores (`100_000` €).
