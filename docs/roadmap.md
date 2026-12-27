# Roadmap — BookingCore 1.0

**Alcance congelado** tras la auditoría externa (8 rondas, 137 decisiones empresariales). La lista ejecutable, con IDs, responsables, dependencias, criterios, pruebas y estado, está en [TODO.md](../TODO.md). El alcance funcional está en [scope-1.0.md](scope-1.0.md). Los ADR están en [adr/](adr/README.md). Dossier de auditoría H1–H6 para la reunión previa a H7: [audit-briefing-h1-h6.md](audit-briefing-h1-h6.md).

## Siete hitos (sin fechas comprometidas; paralelizables según dependencias)

1. **H1 — Seguridad y estabilización:** mitigaciones P0 sobre el modelo actual (acceso invitado/tokens, teléfonos/contactos, identidad/claim/merge, proxy/rate limit/OTP, outbox/claim, guardas CRUD Dashild), inicio de ADRs y de la entrega A de Dashild (P0).
2. **H2 — Fundamentos arquitectónicos y migraciones:** ADR-001..004 cerrados; esquema fundacional (`BookingItem`/`Allocation`/`Hold`/envelope/gap, estados/snapshots/versionado, catálogo/StaffService/variantes, schedules/recursos, GroupSession/Series/Waitlist), migración legacy honesta expand/backfill/contract, RBAC, auditoría y ciclo de vida (`BC-LIFE-01`).
3. **H3 — Motor avanzado de reservas:** horarios avanzados/DST, catálogo/variantes/StaffServiceVariant, multiservicio/packs/cotización, cancelaciones parciales/envelope/huecos, recursos exclusivos y compartidos (barrido de máximo simultáneo), sesiones grupales/capacidad, recurrencia, waitlist, ICS (solo descarga).
4. **H4 — Clientes y comunicaciones:** bloque explícito de clientes/cuentas (`BC-CLIENTS-01`), privacidad/derechos/retención, MFA opcional/step-up/sesiones, notificaciones internas/plantillas ES-EN/recordatorios/outbox, CSV de clientes, internacionalización completa ES/EN.
5. **H5 — Experiencia administrativa:** calendario interactivo y timeline, dashboard personalizable/métricas, informes CSV+PDF, accesibilidad/teclado/móvil; integración Dashild A–D.
6. **H6 — Distribución y plantillas:** separación core/plantillas, segunda plantilla Centro de estética, demos protegidas, Netlify+VPS/Docker, instalación/doctor/upgrade/backup/restore, portabilidad de datos, licencias/NOTICE/assets, documentación ES/EN y comercialización (cobro único + mantenimiento opcional sin DRM).
7. **H7 — Release candidate y publicación:** plan de pruebas integral, gates de calidad/seguridad/funcionalidad/distribución/licencias/legal, RC y publicación 1.0 tras aprobación expresa de Daljomar.

## Base actual

La base pre-auditoría (cuentas/auth, área cliente, reserva de un servicio, panel Dashild, demo, notificaciones básicas, CI, calendario read-only, dashboard básico) está verificada en `docs/quality.md` y contada en `TODO.md` como `BASE-01..07`. H1–H6 implementados y verificados en commits `b98ba35`/`d8d7fa4` 2026-12-27 tras integrar Dashild `0.1.0-alpha.28` (unit 245/245, integración 134/134 en una pasada, E2E Norte 48/1 skipped y Centro 17/1 skipped, builds Norte/Centro exit 0); H5 verificado con `BC-A11Y-01` en límite explícito de lector de pantalla/WebKit host; **Docker real validado localmente con Docker+PostgreSQL 16 (no staging)**; H6 con residuales resueltos y pendientes externos (staging Netlify/Neon/VPS productivo, RPO/RTO de staging, legal/DJ, autoría/cesión, revisión de los 7 hallazgos `review`); H7 siguiente/no iniciado y reunión con Alex pendiente. La estimación funcional inicial del alcance 1.0 aprobado (~25–30 %) corresponde a la auditoría de 2026-12-25 y no refleja el avance posterior.

## Dependencias externas

- **Dashild (Darío, único autorizado a modificarlo):** `0.1.0-alpha.28` integrado (DSH-A–E y #25–#28 cerrados: widget preferences/feedback, `ChartDataset` `LocalizedText`, `TUser` en páginas genéricas y accesibilidad nativa de dashboard/shell; `panel-a11y.tsx` retirado y `panel-a11y.css` solo `:focus-visible`/CalendarKit). No bloquea ADR/dominio.
- **CalendarKit Pro 2.0.0 (MIT):** capa de presentación; timeline/phone layout integrados y verificados en H5 (drag/resize nativo de escritorio no automatizado por fiabilidad; cubierto por diálogo accesible y casos de uso); nunca muta dominio por sí solo.
- **PDF 1.0:** implementado y verificado en H5 con `pdf-lib@1.17.1` + `@pdf-lib/fontkit@1.1.1` MIT y Lato OFL embebida.
- **Legal/licencias:** EULA/licencia, NOTICE/lockfile, assets propios declarados (Norte ya sin stock Unsplash en el repo; confirmación formal de autoría/cesión por Daljomar pendiente), fuentes OFL y textos completos en `licenses/`, GDPR/DPA/retención y revisión legal/DJ.

## Fuera de 1.0

Pagos (solo documentación futura, sin tablas/adaptadores/stubs), WhatsApp/SMS (módulo futuro), API pública/webhooks, sincronización bidireccional de calendarios, widget incrustable, marketing/fidelización/campañas, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor de activación de licencias/DRM.

## Gates de lanzamiento

1. P0 seguridad/integridad resueltos y DSH-A completa (P0).
2. ADR cerrados y constraints PostgreSQL verificadas.
3. Dashild A–D integradas y probadas (rollback/locks/delegación).
4. Funcionalidad 1.0 completa y congelada (dos plantillas, recursos shared, grupos, recurrencia, waitlist, ICS, CSV/PDF, ES/EN, dashboard/calendario/informes, clientes/privacidad/MFA).
5. Concurrencia real/anti-doble-reserva; E2E/a11y/móvil/rendimiento; migración/backfill/rollback.
6. Instalación/upgrade/restauración probadas en Netlify y Docker/VPS, con reaplicación de redacciones; documentación ES/EN; licencias/EULA/assets/legal revisados; demos protegidas sin datos reales.
7. Release candidate semver/changelog y aprobación expresa de Daljomar.
