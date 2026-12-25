# Visión

BookingCore 1.0 es un **motor genérico de reservas, contratación de servicios, ocupación de recursos y gestión de capacidad**, comercializado con **plantillas sectoriales reutilizables** y una **instalación independiente por negocio**. Una barbería es la primera plantilla de demostración (**Norte Barbería**); la segunda plantilla inicial es un **Centro de estética** con servicios y recursos compartidos.

El producto permite a un negocio con citas (barberías, peluquerías, estética, tatuajes, profesores, alquiler de recursos, talleres, etc. según la plantilla y configuración) gestionar su catálogo, profesionales, recursos físicos, horarios, sesiones grupales, capacidad, recurrencia, clientes y comunicaciones, con un panel administrativo (Dashild) y una web pública/área de cliente independiente.

## Principios

- **Un motor, varias plantillas**: reglas de negocio en el dominio; las plantillas aportan presentación, tema, contenido, assets y seed, nunca duplican reservas/auth/ocupación.
- **Integridad antes que comodidad**: sin dobles reservas, sin sobrecapacidad, snapshots históricos honestos, auditoría trazable y permisos aplicados en dominio y panel.
- **Propiedad y portabilidad de datos**: el negocio conserva y puede exportar sus datos; la licencia/mantenimiento no bloquea la instalación ni el acceso a datos.
- **Comercialización sostenible**: cobro único por instalación/personalización y mantenimiento opcional; instalaciones independientes gestionadas inicialmente, con futura edición licenciada para terceros; sin DRM/servidor de activación en 1.0.
- **Alcance 1.0 congelado**: pagos online y WhatsApp/SMS se venderán/documentarán como módulos posteriores; nuevas ideas se posponen salvo bugs/seguridad/requisitos aprobados.

Alcance detallado: [scope-1.0.md](scope-1.0.md). Roadmap: [TODO.md](../TODO.md) y [roadmap.md](roadmap.md). Arquitectura: [architecture.md](architecture.md) y [adr/](adr/README.md).
