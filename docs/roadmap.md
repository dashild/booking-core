# Plan y criterios de salida

**Estado:** Booking Core está actualizado a Dashild `0.1.0-alpha.17`. Verificado en local con Node y Lerd: login, recursos nativos, políticas por rol, widgets, configuración, disponibilidad, calendario, creación de reservas con el motor y prevención de conflictos. La migración de despliegue se está realizando a **Netlify** con Neon PostgreSQL; la base de datos de producción ya tiene las migraciones y los datos de demostración aplicados. La validación final en la URL pública de Netlify está pendiente de completar el despliegue.

**Fases completadas:** Fase 0 (spike local), Fase 1 (fundamentos), Fase 2 (recursos y configuración), parte de Fase 3, Fase 4 y parte de Fase 5. En el área pública ya están la landing dinámica, la reserva como invitado o cliente con sesión, la confirmación y el rate limiting de creación de reservas. Quedan pendientes: reprogramación/cancelación con condiciones de negocio y motivos desde la UI, notificaciones, pruebas de autorización por rol más amplias, acciones rápidas dedicadas en el dashboard, PWA (manifest/iconos), registro público de cuentas y toda el área privada del cliente (Fase 6).

1. **Fase 0 — Spike.** Completada en local con Node/Lerd y Neon.
2. **Fase 1 — Fundamentos.** Completada: auth, roles, bootstrap de propietario, estructura y comprobaciones móviles.
3. **Fase 2 — Recursos.** Completada: Settings, Clientes, Staff, Servicios, horarios, ausencias, bloqueos y cierres. Quedan pruebas de todas las combinaciones de permisos.
4. **Fase 3 — Reservas.** Motor de disponibilidad y creación manual implementados; acciones básicas de estado y GiST activas. Pendiente: reprogramación/cancelación con condiciones de política, motivos desde formularios nativos, solicitudes públicas y más pruebas de autorización.
5. **Fase 4 — Operación.** Widgets y calendario migrado a CalendarKit Pro con vistas día/semana/mes/próximas, navegación por fechas, filtro por profesional y agenda móvil. Pendiente: acciones rápidas nativas, crear/editar reservas desde el propio calendario (arrastrar y soltar con validación de disponibilidad) y recordatorios/notificaciones.
6. **Fase 5 — Público.** Parcial: landing dinámica, flujo público con elección de servicio/profesional/fecha/hora, reserva como invitado o con sesión, revalidación en servidor, rate limiting y confirmación. Pendientes: PWA (manifest/iconos) y flujo de registro público.
7. **Fase 6 — Cuenta.** Pendiente: registro público verificado, recuperación, historial propio, cancelación/reprogramación con reglas del negocio y perfil.
8. **Fase 7 — Entrega.** Parcial: typecheck, lint, unitarias, integración y E2E locales; pendientes smoke test en Netlify con Neon, auditoría de seguridad completa y guía final de instancias.
