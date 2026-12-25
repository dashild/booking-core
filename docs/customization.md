# Personalización y plantillas

**Estado:** objetivo 1.0 consolidado tras auditoría; la plantilla actual (Norte Barbería) todavía está mezclada con rutas/estilos/seed. Ver [ADR-003](adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md), [scope-1.0.md](scope-1.0.md) y `BC-TPL-01`/`BC-DEMO-01` en [TODO.md](../TODO.md).

## Frontera core / panel / infraestructura / plantilla

- **Core/aplicación:** dominio, casos de uso, Prisma/migraciones, eventos/outbox, reglas de disponibilidad/ocupación/precios; sin UI/Next/Dashild/plantilla.
- **Panel:** Dashild (recursos/políticas/acciones/páginas) + páginas/componentes propios de BookingCore; Dashild es capa administrativa genérica de Darío, no contiene dominio de reservas.
- **Infraestructura/operaciones:** entorno, email Resend/SMTP, scheduler, storage, scripts bootstrap/doctor/upgrade/backup, Docker/Netlify.
- **Plantillas sectoriales:** `src/templates/<slug>` (o paquete futuro) con manifest (`slug`, `version`, `locales`, `features`, tema), landing/páginas públicas, layout/tema/tokens, assets, copy por defecto ES/EN, SEO/JSON-LD del sector y seed demo. Nunca duplican dominio, Server Actions de reserva, autenticación, panel ni reglas de negocio.

Rutas compartidas (`/reservar`, `/cuenta`, `/reservar/confirmacion`, `/dashboard`) viven en core y consumen el layout/tema/copy de la plantilla activa. Una instalación selecciona su plantilla en el despliegue/instalación (`TEMPLATE_SLUG`/manifest); una instalación = una plantilla (cambiarla no es automático).

## Qué se configura en panel y qué en código

- **Panel (BD/config):** marca, datos legales/contacto/redes, logo/favicon/imágenes (`MediaAsset`/URL), tokens de tema y fuentes permitidas, textos/copy/SEO configurables, terminología/labels, locale/moneda/timezone, servicios/categorías/variantes/packs/StaffService/StaffServiceVariant, personal/recursos/requisitos/horarios/ausencias/bloqueos/cierres/excepciones, reglas y overrides de reserva, sesiones/inscripciones/series/waitlist, plantillas de notificación/recordatorios/preferencias, usuarios/roles/permisos, campos personalizados (sin salud/clínicos en 1.0), privacidad/exportación/auditoría, dashboard/informes.
- **Código de plantilla:** composición visual, secciones, animaciones/layout, assets base con licencia, tema por defecto, JSON-LD, seed demo. No reglas de negocio ni validaciones/cálculos críticos.

## Actualizaciones sin perder personalizaciones

- Core y plantillas se reemplazan completos por release semver; nunca se editan en la instalación.
- Personalizaciones de negocio viven en BD (`BusinessSettings`, `MediaAsset`, campos/plantillas configurables), assets en `MediaAsset`/storage no versionado y extensiones aisladas solo si se aprueban.
- `upgrade` preserva `.env`, BD, storage, extensiones y configuraciones; manifiesto de archivos gestionados/checksums, backups/rollback y documentación de cambios de seguridad de Dashild.

## Segunda plantilla y demos

Segunda plantilla inicial **Centro de estética** con servicios y recursos compartidos; Norte Barbería se mantiene como demo pública. Validación con build/E2E/axe de ambas, escenarios de recursos sin profesional, grupos, recurrencia y sin modificar dominio/acciones. Demos aisladas, ficticias, con reset periódico y protecciones.

## Idiomas y portabilidad

Español e inglés completos en 1.0 (UI pública, cuenta, panel, calendario, emails/plantillas, catálogo), con idioma de interfaz independiente de formato regional/zona horaria/moneda. Datos del negocio exportables/portables sin bloqueo por licencia/mantenimiento.
