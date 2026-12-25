# Roadmap — BookingCore 1.0

**Alcance congelado** tras la auditoría externa (8 rondas, 137 decisiones empresariales). La lista ejecutable, con IDs, responsables, dependencias, criterios, pruebas y estado, está en [TODO.md](../TODO.md). El alcance funcional está en [scope-1.0.md](scope-1.0.md). Los ADR están en [adr/](adr/README.md).

## Siete hitos (sin fechas comprometidas; paralelizables según dependencias)

1. **H1 — Seguridad y estabilización:** mitigaciones P0 sobre el modelo actual (acceso invitado/tokens, teléfonos/contactos, identidad/claim/merge, proxy/rate limit/OTP, outbox/claim, guardas CRUD Dashild), inicio de ADRs y de la entrega A de Dashild (P0).
2. **H2 — Fundamentos arquitectónicos y migraciones:** ADR-001..004 cerrados; esquema fundacional (`BookingItem`/`Allocation`/`Hold`/envelope/gap, estados/snapshots/versionado, catálogo/StaffService/variantes, schedules/recursos, GroupSession/Series/Waitlist), migración legacy honesta expand/backfill/contract, RBAC, auditoría y ciclo de vida (`BC-LIFE-01`).
3. **H3 — Motor avanzado de reservas:** horarios avanzados/DST, catálogo/variantes/StaffServiceVariant, multiservicio/packs/cotización, cancelaciones parciales/envelope/huecos, recursos exclusivos y compartidos (barrido de máximo simultáneo), sesiones grupales/capacidad, recurrencia, waitlist, ICS (solo descarga).
4. **H4 — Clientes y comunicaciones:** bloque explícito de clientes/cuentas (`BC-CLIENTS-01`), privacidad/derechos/retención, MFA opcional/step-up/sesiones, notificaciones internas/plantillas ES-EN/recordatorios/outbox, CSV de clientes, internacionalización completa ES/EN.
5. **H5 — Experiencia administrativa:** calendario interactivo y timeline, dashboard personalizable/métricas, informes CSV+PDF, accesibilidad/teclado/móvil; integración Dashild A–D.
6. **H6 — Distribución y plantillas:** separación core/plantillas, segunda plantilla Centro de estética, demos protegidas, Netlify+VPS/Docker, instalación/doctor/upgrade/backup/restore, portabilidad de datos, licencias/NOTICE/assets, documentación ES/EN y comercialización (cobro único + mantenimiento opcional sin DRM).
7. **H7 — Release candidate y publicación:** plan de pruebas integral, gates de calidad/seguridad/funcionalidad/distribución/licencias/legal, RC y publicación 1.0 tras aprobación expresa de Daljomar.

## Base actual

La base pre-auditoría (cuentas/auth, área cliente, reserva de un servicio, panel Dashild, demo, notificaciones básicas, CI, calendario read-only, dashboard básico) está verificada en `docs/quality.md` y contada en `TODO.md` como `BASE-01..07`. Estimación funcional del alcance 1.0 aprobado: **~25–30 % implementado** (no horas ni tiempo restante).

## Dependencias externas

- **Dashild (Darío, único autorizado a modificarlo):** DSH-A P0 (seguridad/integridad) y DSH-B/C/D P1 (i18n declarativa, idioma dinámico/nullable, editor nativo de relaciones con delegación transaccional/rollback/locks) requeridas antes de publicar 1.0; no bloquean ADR/dominio. DSH-E futura.
- **CalendarKit Pro 2.0.0 (MIT):** capa de presentación; timeline/drag/resize/phone layout a integrar y verificar; nunca muta dominio por sí solo.
- **PDF 1.0:** librería permisiva MIT a evaluar (pdf-lib/pdfkit/@react-pdf) y fuentes OFL embebidas.
- **Legal/licencias:** EULA/licencia, NOTICE/lockfile, fotos Unsplash a sustituir, fuentes OFL, GDPR/DPA/retención.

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
