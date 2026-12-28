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

La base pre-auditoría (cuentas/auth, área cliente, reserva de un servicio, panel Dashild, demo, notificaciones básicas, CI, calendario read-only, dashboard básico) está verificada en `docs/quality.md` y contada en `TODO.md` como `BASE-01..07`. H1–H6 implementados y verificados técnicamente en commits `b98ba35`/`d8d7fa4` 2026-12-27 tras integrar Dashild `0.1.0-alpha.28` (unit 245/245, integración 134/134 en una pasada, E2E Norte 48/1 skipped y Centro 17/1 skipped, builds Norte/Centro exit 0); **Docker real validado localmente con Docker+PostgreSQL 16 (no staging)**; H6 con residuales resueltos y pendientes externos (staging Netlify/Neon/VPS productivo, RPO/RTO de staging, legal/DJ, autoría/cesión, revisión de los 7 hallazgos `review`).

**Actualización tras auditoría externa 1.1 (2026-12-28):** H1–H6 **no se declaran cerrados**. El criterio de terminado exige modelo, reglas, autorización/validación de servidor, interfaz para usuarios autorizados, pruebas completas y documentación fiel; una función solo de dominio/SQL no cuenta como terminada. Quedan 18 tareas originales reabiertas (ver `TODO.md`) y se organiza el cierre pendiente en bloques: **BC-CIERRE-A** seguridad e integridad (P0), **BC-CIERRE-B** catálogo/horarios/recursos, **BC-CIERRE-C** gestión avanzada de reservas, **BC-CIERRE-D** reserva pública y área cliente, **BC-CIERRE-E** RBAC/i18n/accesibilidad/validación y **H7** validación/infraestructura/lanzamiento. Estimación orientativa conjunta: **56–96 jornadas-persona**, sin contar tiempos legales ni esperas externas.

**Decisión de dirección (2026-12-28):** BookingCore todavía no tiene clientes comerciales ni datos que preservar; `v0.1.0` (tag anotado `df13984…` → commit `c0678c03ce486bf9e58542788980b97e9fa3afec`) es una demo histórica que se conserva intacta. No se exige compatibilidad ni migración desde v0.1.0; el modelo nuevo es la única fuente de verdad y se autoriza eliminar columnas/tablas/triggers/mecanismos legacy innecesarios y estudiar la consolidación de migraciones antes de fijar 1.0. La demo pública actual se conserva temporalmente y podrá sustituirse por una instalación nueva cuando 1.0 esté preparado. La estimación funcional inicial del ~25–30 % corresponde a la auditoría de 2026-12-25 y no refleja el avance posterior.

## Dependencias externas

- **Dashild (Darío, único autorizado a modificarlo):** `0.1.0-alpha.29` integrado (DSH-A–E y #25–#28 cerrados; alpha.29 corrige la regresión de tipos de alpha.28 y el `tar` vulnerable de `create-dashild`; skill oficial instalada). **Para comercializar 1.0 se exige Dashild `0.1.0` estable integrado y verificado**; las versiones alpha no son válidas para lanzamiento. No bloquea ADR/dominio ni el inicio de los bloques A–E.
- **CalendarKit Pro 2.0.0 (MIT):** capa de presentación; timeline/phone layout integrados y verificados en H5 (drag/resize nativo de escritorio no automatizado por fiabilidad; cubierto por diálogo accesible y casos de uso); nunca muta dominio por sí solo.
- **PDF 1.0:** implementado y verificado en H5 con `pdf-lib@1.17.1` + `@pdf-lib/fontkit@1.1.1` MIT y Lato OFL embebida.
- **Legal/licencias:** EULA/licencia, NOTICE/lockfile, assets propios declarados (Norte ya sin stock Unsplash en el repo; confirmación formal de autoría/cesión por Daljomar pendiente), fuentes OFL y textos completos en `licenses/`, GDPR/DPA/retención y revisión legal/DJ.

## Fuera de 1.0

Pagos (solo documentación futura, sin tablas/adaptadores/stubs), WhatsApp/SMS (módulo futuro), API pública/webhooks, sincronización bidireccional de calendarios, widget incrustable, marketing/fidelización/campañas, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor de activación de licencias/DRM.

## Gates de lanzamiento

1. P0 seguridad/integridad resueltos: step-up de anonimización, fuente única de verdad sin compatibilidad legacy, constraints/invariantes verificadas y revisión de Sergio.
2. ADR cerrados/actualizados (ADR-001 con decisión de modelo único sin legacy) y constraints PostgreSQL verificadas; ADR-002/003 con validación legal/DJ.
3. Dashild A–D integradas y probadas (rollback/locks/delegación) y **Dashild `0.1.0` estable** integrado para comercializar.
4. Funcionalidad 1.0 completa y operable desde UI según permisos/configuración (bloques BC-CIERRE-A…E): dos plantillas, variantes/packs, recursos shared, grupos/plazas, recurrencia, waitlist, terceros por email sin SMS, ICS, CSV/PDF, ES/EN, dashboard/calendario/informes, clientes/privacidad/MFA, RBAC administrable.
5. Concurrencia real/anti-doble-reserva; E2E/a11y/móvil/rendimiento; instalación limpia desde el esquema definitivo y backup/restore/rollback; actualizaciones futuras desde 1.0 (no se exige migración desde v0.1.0).
6. Instalación limpia/upgrade/restauración probadas en Netlify y Docker/VPS, con reaplicación de redacciones; documentación ES/EN reconciliada; licencias/EULA/assets/legal revisados; demos protegidas sin datos reales (demo 1.0 en base nueva).
7. Release candidate semver/changelog (`1.0.0-rc.1` → `1.0.0`, sin tags intermedios; `v0.1.0` intacto) y aprobación expresa de Daljomar.
