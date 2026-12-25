# Plan de trabajo — documento histórico (sustituido)

> **OBSOLETO desde el cierre de la auditoría (2026-12-25).** Este documento reflejaba el plan anterior a las 8 rondas de auditoría y contenía decisiones abiertas ya resueltas (nicho, registro, pagos, WhatsApp, idioma, Envato).  
> **Documentos vigentes:** [Alcance 1.0](scope-1.0.md) · [Roadmap/TODO](../TODO.md) · [Roadmap](roadmap.md) · [ADRs](adr/README.md) · [Arquitectura](architecture.md) · [Seguridad](security.md) · [Operaciones](operations.md) · [Calidad](quality.md).

Históricamente recogió las fases 0–5 de construcción de la demo Norte Barbería (scaffold Dashild/Better Auth/Prisma/PostgreSQL, recursos nativos, configuración, disponibilidad, calendario, reservas GiST, emails/recordatorios, web pública, área cliente, panel de operación, demo pública y calidad). Ese trabajo base está verificado en `docs/quality.md` y resumido como `BASE-01..07` en `TODO.md`.

Las decisiones abiertas de este plan quedaron resueltas en la auditoría:

- Nicho: **motor genérico con plantillas sectoriales** (Norte Barbería + Centro de estética iniciales).
- Registro: configurable por negocio; invitados/registrados/ambas, email obligatorio online y verificación configurable.
- Reprogramación: cliente puede cambiar fecha, hora, profesional y servicios mostrando nuevas condiciones, según permisos/configuración; admin puede cambiar fecha, profesional, servicios, duración y precio con permisos/auditoría.
- Pagos: **pospuestos** (solo documentación futura; sin tablas/adaptadores/stubs en 1.0).
- WhatsApp/SMS: **módulo posterior** (1.0 email + notificaciones internas).
- Idiomas: **español e inglés completos en 1.0**.
- Comercialización: cobro único por instalación + mantenimiento opcional, instalaciones gestionadas, sin DRM/servidor de licencias; captación tras 1.0 en Bellavista. CodeCanyon/Envato queda como posibilidad futura, no como plan vigente.
- Alcance 1.0 **congelado**; nuevas ideas a versiones posteriores salvo bugs/seguridad/correcciones requeridas.
