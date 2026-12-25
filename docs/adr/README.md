# ADRs — BookingCore 1.0

Índice de decisiones de arquitectura consolidadas tras la auditoría externa (8 rondas).

| ADR | Tema | Estado | Prioridad | Responsable |
|---|---|---|---|---|
| [ADR-001](ADR-001-ocupaciones-recursos-capacidad-horarios-estados.md) | Ocupaciones, recursos, capacidad, horarios, estados, snapshots, márgenes y concurrencia | Aprobado conceptualmente; detalles técnicos a validar en implementación | P0 diseño | Jaime |
| [ADR-002](ADR-002-autorizacion-identidad-rbac-auditoria-privacidad.md) | Autorización, identidad, RBAC, auditoría y privacidad | Aprobado conceptualmente; detalles técnicos/legales a validar | P0 diseño | Jaime + Daljomar/legal |
| [ADR-003](ADR-003-plantillas-configuracion-i18n-portabilidad.md) | Plantillas, configuración, internacionalización y portabilidad | Aprobado conceptualmente; detalles técnicos a validar | P1 diseño | Jaime + Daljomar |
| [ADR-004](ADR-004-infraestructura-outbox-instalacion-recuperacion.md) | Infraestructura, outbox, instalación, actualización y recuperación ante fallos | Aprobado conceptualmente; detalles técnicos a validar | P1 diseño | Jaime |

Reglas:
- Las decisiones empresariales más recientes de Daljomar prevalecen y están consolidadas en [docs/scope-1.0.md](../scope-1.0.md).
- Las entregas Dashild A–D son responsabilidad exclusiva de Darío; no bloquean el diseño de ADR ni el inicio del dominio, pero sí el cierre de 1.0.
- Las decisiones técnicas marcadas como “pendientes de validación” no están aprobadas como esquema definitivo; deberán cerrarse antes de implementar el bloque correspondiente.
- No se implementa el módulo financiero ni adaptadores vacíos de pagos/mensajería/plugins en 1.0.
