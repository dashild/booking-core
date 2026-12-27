# ADR-003 — Plantillas, configuración, internacionalización y portabilidad

**Estado:** aprobado técnicamente por Jaime/BookingCore (2026-12-26); pendiente validación legal/DJ de textos, licencia y modelo comercial antes de comercializar.  
**Prioridad:** P1 diseño. **Responsable:** Jaime/BookingCore + Daljomar.  
**Referencias:** rondas 1, 3, 4, 6, 7, actas; `docs/architecture.md`, `docs/customization.md`, `docs/vision.md`, `docs/scope-1.0.md`, `TODO.md` (`BC-TPL-01`, `BC-DEMO-01`, `BC-I18N-01`, `BC-DIST-01`, `BC-LIC-01`, `BC-DOC-01`).

## Contexto

BookingCore nace con una demo/plantilla Norte Barbería mezclada en rutas públicas/assets/seed; no hay configuración de plantilla, i18n completo ES/EN, personalización pública desde panel ni portabilidad documentada. El producto aprobado es un motor genérico con plantillas sectoriales reutilizables, dos plantillas iniciales (Norte Barbería y centro de estética con recursos compartidos), ES/EN completos, instalaciones independientes por negocio y comercialización inicial de instalación personalizada + mantenimiento opcional.

## Decisiones aprobadas

### Separación y distribución del producto

- Cuatro capas: **Core/aplicación** (`src/domain` + casos de uso + Prisma/migraciones + eventos/outbox; independiente de UI/Next/Dashild/plantilla), **Panel** (`src/dashild` + páginas/componentes propios; adaptador de Dashild; Dashild es framework admin genérico de Darío y no incorpora dominio de reservas), **Infraestructura/operaciones** (env, adaptadores email/scheduler/storage, scripts, Docker/Netlify, backups), **Plantillas** (`src/templates/<slug>` o paquete futuro: landing/páginas públicas, tema/tokens, assets, copy por defecto ES/EN, SEO/JSON-LD, seed demo, manifest `slug/version/locales/features/theme`).
- **Un repositorio** en 1.0 con frontera interna estricta; monorepo/paquetes npm (`@bookingcore/core`, `template-kit`, `templates/*`) se pospone hasta que la segunda plantilla/tercera edición demuestre necesidad; rutas compartidas `/reservar`, `/cuenta`, `/reservar/confirmacion`, `/dashboard` viven en core y consumen layout/tokens/copy de la plantilla activa; una instalación = una plantilla seleccionada en instalación (`TEMPLATE_SLUG`/config) registrada en metadatos/`BusinessSettings`; no duplicar lógica/acciones por plantilla.
- **Plantilla inicial 2:** Centro de estética con servicios y recursos compartidos; Norte Barbería demo se mantiene; demos públicas con datos ficticios/reinicio/protecciones/aislamiento; validación de dos plantillas con escenarios automatizados que incluyan recursos sin profesional, grupos y recurrencia; no duplicar motor.
- **Conservación de personalizaciones al actualizar:** nunca editar core/plantilla en instalación; configuración en BD (`BusinessSettings`, `MediaAsset`, custom fields, tema/copy configurables, servicios/staff/recursos/horarios/políticas), assets en `MediaAsset` o storage de datos no versionado, extensiones aisladas solo si se aprueban; `upgrade` reemplaza core/plantilla completos por release semver y preserva `.env`, BD, storage, extensiones; manifiesto/checksums/rollback.

### Configuración panel vs código

- **Panel:** marca/identidad/legal/contacto/redes, logo/favicon/imágenes, colores/token de tema permitidos/fuentes de catálogo, textos/landing copy/SEO, terminología/labels, locale/moneda/timezone, catálogo (servicios/categorías/variantes/packs/StaffService/Variant), personal/recursos/requisitos/horarios/ausencias/bloqueos/cierres/excepciones, reglas/políticas de reserva/overrides, sesiones/inscripciones/series/waitlist, plantillas notificación/recordatorios/preferencias, usuarios/roles/permisos, campos custom, privacidad/export/auditoría, dashboard/informes.
- **Código plantilla:** composición visual, secciones, animaciones/layout, assets base con licencia, tema por defecto, JSON-LD tipo sector, seed demo; **no** reglas de negocio/validaciones críticas/cálculos de ocupación/precio.

### Internacionalización

- **Español e inglés completos en 1.0**: mecanismo oficial (`next-intl`/catálogo tipado a evaluar), claves ES/EN, verificación de claves faltantes en CI/typecheck, sin literales nuevos hardcodeados; afecta web pública, cuenta, panel, calendario, notificaciones/emails/plantillas, errores de dominio/validaciones (códigos/params, no mensajes localizados en dominio), catálogo de servicios/categorías/variantes/packs y textos legales revisados.
- **Idioma independiente de formato regional/zona/moneda:** panel puede estar en inglés con negocio en euros/fechas españolas/Madrid; idioma del destinatario de notificación independiente del admin (preferencia cliente/usuario → booking/negocio → `es`); locale de negocio/cliente para formateo; `html lang`/emails dinámicos; fallback documentado.
- Dependencias Dashild: DSH-B i18n declarativa, DSH-C idioma por usuario + null/tri-state; DSH-D editor nativo de relaciones con atributos y delegación al dominio.

### Portabilidad, comercialización y licencias (técnico)

- Negocio propietario de datos: `exportBusinessData` JSON/CSV + media/manifiesto versión, permisos/auditoría/TTL; restauración/importación documentada; **la expiración de licencia/mantenimiento no bloquea instalación ni acceso/exportación de datos**; sin DRM/servidor de activación en 1.0.
- Modelo comercial: **cobro único por instalación y personalización + mantenimiento opcional**; al no renovar mantenimiento la instalación sigue funcionando, se pierden actualizaciones/soporte incluidos en mantenimiento; hosting/dominio aparte; sin renovación anual obligatoria; futura edición licenciada para terceros; instalaciones gestionadas inicialmente; captación post-1.0 en Bellavista/demos/recomendaciones/digital.
- Licencias: BookingCore necesita `LICENSE` propia/EULA, `THIRD_PARTY_NOTICES`/inventario lockfile; conservar MIT de Dashild/CalendarKit, MIT/ISC/Apache de dependencias (Prisma Apache-2.0), OFL de fuentes con avisos; sustituir fotos de stock (Unsplash) de la plantilla comercial por assets propios/licenciados con procedencia documentada (Norte ya sustituidas en commits `b98ba35`/`d8d7fa4`; confirmación formal de autoría/cesión pendiente); sin secretos/datos producción; revisión legal (EULA, GDPR/LOPDGDD, DPA, consumo, marcas, fiscal).
- Fuera de 1.0: pagos/módulos financieros (solo documentación, sin tablas/adaptadores vacíos), WhatsApp/SMS (módulo futuro), API pública/webhooks, sincronización bidireccional calendarios (solo descarga ICS en 1.0), widget incrustable, fidelización/marketing, multitenancy/multisede, turnos nocturnos, analítica avanzada, servidor licencias/DRM.

## Decisiones técnicas cerradas para H2 (2026-12-26)

- **i18n:** se adopta `next-intl` con catálogos ES/EN tipados por namespace para App Router (público, cuenta, panel, calendario, emails/plantillas y errores de dominio por código/parámetros). El idioma del panel/usuario (`User.locale`/preferencia) es independiente del locale regional y del `BusinessSettings.timezone/locale/currency`; los emails usan el idioma del destinatario. Faltan claves o literales nuevos hardcodeados: fallo de CI. Textos legales ES/EN quedan sujetos a revisión legal.
- **Contrato de plantilla:** `TemplateDefinition`/manifest en `src/templates/<slug>` con `slug`, `version`, `locales`, `theme` (tokens permitidos), `publicLayout`, `assets`, `seoType`, `seed` y `features`; selección por `TEMPLATE_SLUG` en build/instalación registrada en metadatos de la instalación. Las rutas compartidas `/reservar`, `/cuenta`, `/reservar/confirmacion` y `/dashboard` viven en core y consumen layout/tokens/copy de la plantilla activa; la plantilla nunca contiene reglas de negocio, validaciones críticas, precios ni ocupación. Cambiar plantilla en una instalación existente requiere operación/migración explícita, nunca automática.
- **Configuración de panel vs código:** solo se editan campos allowlist persistidos en BD (`BusinessSettings`, tema/tokens permitidos, copy/labels, `MediaAsset`, catálogo/personal/recursos/horarios/políticas); validación y saneamiento en servidor. En 1.0 no hay extensiones de código arbitrarias de cliente; las extensiones declarativas de Dashild y campos custom tipados quedan tras permisos del panel.
- **Paquete portable de datos:** `exportBusinessData` genera un manifiesto JSON versionado con checksums + ficheros JSON/NDJSON/CSV por entidad + media de `MediaAsset` (metadatos y bytes), sin secretos, tokens, sesiones, hashes de auth ni credenciales de outbox. Streaming/TTL corto (24 h), sin `store` y con auditoría; restauración/importación documentada y probada en `BC-DIST-01`. La expiración de licencia/mantenimiento no bloquea el código ni la exportación.
- **Edición/licencias:** un repositorio en 1.0; una futura edición licenciada para terceros podrá separar paquetes/releases semver, sin servidor de activación ni DRM. `LICENSE`/EULA, avisos de terceros y textos legales quedan pendientes de revisión legal/DJ antes de comercializar; el modelo de cobro único + mantenimiento opcional no bloquea técnicamente la instalación.

## Consecuencias y criterios de aceptación

- Habilita `BC-TPL-01`, `BC-DEMO-01`, `BC-I18N-01`, `BC-DIST-01`, `BC-LIC-01`, `BC-DOC-01`, `BC-OPS-01`.
- Aceptación: dos plantillas funcionales E2E/axe sin tocar dominio ni duplicar lógica; actualización preserva personalizaciones; ES/EN completos y verificados; export/import datos completo sin licencia activa; LICENSE/NOTICE/assets revisados; docs ES/EN y modelo comercial documentado; sin DRM/activación; sin módulos fuera de alcance implementados.

## Estado de implementación

Diseño técnico cerrado en H2 (2026-12-26). Implementación en curso segura por tareas: existe demo Norte Barbería (BASE-05), labels, `locale/currency/timezone` y apariencia; faltan la separación core/template, segunda plantilla, i18n ES/EN completo, personalización pública, exportación/importación y licencias (`BC-TPL-01`, `BC-DEMO-01`, `BC-I18N-01`, `BC-DIST-01`, `BC-LIC-01`, `BC-DOC-01`). No se implementa el futuro módulo de pagos/WhatsApp/SMS.
