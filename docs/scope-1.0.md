# Alcance BookingCore 1.0 (congelado tras auditoría)

**Fecha de cierre:** 2026-12-25  
**Estado:** alcance funcional congelado. Nuevas ideas van a versiones posteriores; solo bugs, seguridad y correcciones necesarias para requisitos aprobados pueden alterar el trabajo previsto.  
**Actualización 2026-12-28 (auditoría 1.1):** no se reduce el alcance ni se posponen requisitos aprobados. Una funcionalidad se considera terminada solo cuando existen modelo de datos, reglas de negocio, autorización/validación de servidor, interfaz adecuada para usuarios autorizados, pruebas completas y documentación fiel; una función invocable solo desde código/SQL no cuenta como terminada ni puede exigir IDs internos al propietario.  
**Decisión de dirección 2026-12-28:** BookingCore no tiene clientes comerciales ni datos que preservar; `v0.1.0` es una demo histórica. No se exige compatibilidad ni migración desde v0.1.0; el nuevo modelo es la única fuente de verdad y se autoriza retirar mecanismos legacy innecesarios y estudiar la consolidación de migraciones antes de fijar 1.0. El tag `v0.1.0` se conserva intacto; la demo pública actual podrá sustituirse por una instalación nueva cuando 1.0 esté preparado.  
**Roadmap ejecutable:** [TODO.md](../TODO.md) · **Arquitectura:** [architecture.md](architecture.md) · **ADRs:** [adr/README.md](adr/README.md)

## Posicionamiento

BookingCore es un **motor genérico de reservas, contratación de servicios, ocupación de recursos y gestión de capacidad**, con **plantillas sectoriales reutilizables** (inicialmente Norte Barbería y Centro de estética con recursos compartidos), una **instalación independiente por negocio** (sin multitenancy/multisede en 1.0), inicialmente en **instalaciones gestionadas** y con una futura edición licenciada para terceros. La web pública de reservas es una página independiente enlazable desde cualquier sitio (widget incrustable fuera de 1.0).

## Incluido en BookingCore 1.0

### Motor de reservas
- Citas individuales y **multiservicio** consecutivo con un mismo profesional (arquitectura preparada para múltiples profesionales), compatibilidad/orden configurable y packs.
- **Variantes** configurables de servicio (un grupo excluyente por servicio) con precio/duración/márgenes; **precios, duraciones y márgenes por profesional** (`StaffService`) y overrides opcionales dispersos por profesional+variante (`StaffServiceVariant`), con herencia `null` vs valor explícito `0`.
- **Packs comerciales** preconfigurados con precio suma o fijo, divisibles/indivisibles (indivisible por defecto), prorrateo exacto por céntimos y snapshots históricos.
- **Recurrencia** diaria, semanal, quincenal y mensual con fecha final o número de repeticiones; límites iniciales **60 ocurrencias/1 año**; meses sin día 29-31 configurables (omitir o ajustar) con previsualización; conflictos mostrados antes de confirmar; modificación/cancelación de una ocurrencia, las siguientes o toda la serie respetando el pasado.
- **Lista de espera básica** FIFO para servicios, recursos y sesiones, con invitados; aviso de disponibilidad sin bloquear plaza ni reserva/asignación automática.
- **Cancelaciones y reprogramaciones parciales** según reglas; mantener horas restantes; packs divisibles/indivisibles; liberación de huecos internos solo si es compatible con todas las ocupaciones/márgenes/reglas.
- **Inicio anticipado** con disponibilidad efectiva, **finalización temprana/liberación temprana** respetando márgenes, estado **`interrupted`** con motivo/auditoría, **no-show** con tolerancia configurable y **corrección de estados finales** con permiso/motivo/auditoría/revalidación.
- **Condiciones históricas** (precio, duración, márgenes, nombres, política de cancelación/reprogramación/modificaciones, pack) conservadas salvo modificación explícita auditada; cambios de profesional/servicio muestran nuevas condiciones y requieren cotización/confirmación segura.

### Disponibilidad y capacidad
- Horarios semanales, individuales por profesional y recurso, **temporadas**, **excepciones por fecha**, festivos/cierres, descansos/bloqueos y **excepciones positivas autorizadas** (permiso + justificación); turnos nocturnos pospuestos; DST correcto (horas inexistentes/ambiguas); márgenes `Bpre`/`Bpost`/gap global nunca recortados silenciosamente, con política restrictiva por defecto y configurable antes/después de horario.
- **Recursos físicos exclusivos y compartidos con capacidad**, grupos de recursos equivalentes, requisitos múltiples simultáneos por servicio/variante, horarios/bloqueos/mantenimiento propios, **reservas sin profesional**, visibilidad configurable del recurso asignado; capacidad shared calculada por **máximo de ocupación simultánea** mediante barrido bajo lock.
- **Sesiones grupales** (`GroupSession`, evitando colisión con `Session` de Better Auth) con horario, profesional opcional, recursos, plazas, abiertas/privadas, precio por plaza o fijo de grupo privado, una o varias plazas por cliente con participantes nominales opcionales, capacidad máxima y mínimo opcional (**el mínimo solo avisa al negocio, no cancela automáticamente**), cancelación parcial de plazas, asistencia/no-show.
- **Descarga de citas en ICS** (archivo descargable) en 1.0; **sin** feed de suscripción ni sincronización bidireccional.

### Clientes y seguridad
- Cuentas e invitados con **acceso seguro por enlace/OTP temporal** configurable; modalidades públicas (invitados/registrados/ambas); email obligatorio online; verificación de invitado **separada** de aprobación comercial; teléfonos compartidos (`CustomerContact`), sin unicidad global ni prueba de identidad; reservas públicas/usuario autenticado.
- **Campos adicionales configurables** por negocio (definiciones tipadas + JSONB validado; sin campos clínicos/salud en 1.0); **fusión manual de clientes** con auditoría; **claim de historial legacy** con evidencia/revisión; fusión de dos cuentas solo con identidad comprobada y confirmación de ambos titulares; **reservas para terceros** desactivadas por defecto, titular/beneficiario verificado; **bloqueo de nuevas reservas online** con motivo/duración/permiso/auditoría conservando historial y gestión de citas existentes; reservas administrativas autorizadas.
- **Roles personalizados, permisos y excepciones individuales**, `staff` sobre otras agendas/citas si el negocio lo autoriza; permisos diferenciados para contacto, historial y notas internas; **MFA opcional** para todo el personal con política de negocio que pueda exigirla y **reautenticación** para operaciones críticas; gestión/revocación de sesiones activas.
- **Privacidad, auditoría y portabilidad**: exportación de datos, rectificación, solicitudes de eliminación/anonimización controladas, retención, consentimientos versionados; auditoría append-only, redacción de PII, historial visible; exportación completa de datos del negocio.

### Panel administrativo
- **Calendario interactivo** con vistas día/semana/mes/agenda y **timeline de profesionales y recursos**: creación, arrastre, reprogramación, redimensionado y cambio de profesional/recurso con permisos, cotización/validación de nuevas condiciones, locks, auditoría y restauración visual ante fallo; visualización de reservas, sesiones, márgenes, bloqueos, ausencias, festivos, cierres, excepciones, capacidad y conflictos; filtros; rango/DST; móvil y teclado con alternativa a drag & drop.
- **Dashboard personalizable por usuario** (visibilidad y orden) mediante extensiones propias sobre Dashild; widgets por rol; **informes** por profesional/recurso con filtros y permisos; **estadísticas** de reservas, ocupación (horas trabajadas vs previstas vs márgenes vs capacidad comprometida), cancelaciones, inasistencias, clientes nuevos/recurrentes, servicios/variantes/packs populares; **importes previstos vs valor de servicios realizados vs cobros registrados** (en 1.0 sin pagos, cobros se muestra como no disponible/`—`, nunca como cobrado).
- **Exportación CSV y PDF** de informes principales; integración de Dashild A–D; español e inglés completos (panel por usuario independiente de formato regional, zona horaria y moneda).

### Comunicaciones
- **Email Resend o SMTP**, **notificaciones internas** en panel y área de cliente, recordatorios múltiples configurables (por defecto 24 h y 30 min; cliente puede desactivar no esenciales), plantillas editables ES/EN versionadas con variables controladas/previsualización/restauración, outbox transaccional con reintentos/DLQ/superseción, separación de comunicaciones de servicio y comerciales con preferencias/consentimiento (sin módulo de campañas).

### Distribución y operación
- Una instalación independiente por negocio; **Netlify y VPS/Docker**; PostgreSQL local/gestionado; almacenamiento serverless sin filesystem local persistente; Resend y SMTP; scheduler Netlify o cron convencional autenticado/idempotente; **instalación, bootstrap, doctor, upgrade, backups y restauración**; documentación técnica/instalación/actualización/operación/usuario **en español e inglés**; dos plantillas (Norte Barbería demo y Centro de estética) con datos ficticios/protecciones; versionado semántico/changelog; inventario de instalaciones gestionadas, healthchecks, alertas y backups.

## Fuera de alcance de 1.0 (documentado para versiones/módulos posteriores)

- **Módulo comercial de pagos** (pagos online, manuales, depósitos, reembolsos, conciliación): solo documentación y arquitectura conceptual; **no** tablas financieras, adaptadores vacíos ni funcionalidades de cobro en 1.0.
- **Módulo de notificaciones WhatsApp/SMS**: post-1.0; 1.0 email + notificaciones internas, arquitectura de canal preparada sin adaptadores vacíos.
- **API pública y webhooks**: post-1.0; se preparan contratos internos de casos de uso/eventos.
- **Sincronización bidireccional de calendarios externos** (Google/Outlook): post-1.0; solo descarga ICS en 1.0.
- **Widget incrustable** en webs de terceros: post-1.0 (página de reservas independiente enlazable en 1.0).
- **Fidelización, bonos, cupones, marketing y campañas**: post-1.0.
- **Multitenancy y multisede**: no en 1.0.
- **Servidor central de activación de licencias/DRM**: no en 1.0.
- **Turnos nocturnos, analítica avanzada/materialización, RRULE completa, tramos de procesamiento con profesional libre, pools avanzados/balanceo, lista de espera avanzada**: pospuestos.
- **Plantillas sectoriales adicionales más allá de Norte Barbería y Centro de estética**, App móvil, etc.: posteriores.

## Decisiones comerciales definitivas

- **Cobro único por instalación y personalización**.
- **Mantenimiento opcional**; no es una renovación anual obligatoria ni una licencia de pago forzada. Si no se mantiene/renueva, la instalación sigue funcionando y conserva acceso a sus datos; deja de recibir actualizaciones y soporte incluidos en mantenimiento. Hosting/dominio son conceptos aparte.
- **Instalaciones gestionadas inicialmente**; futura distribución de una **edición licenciada para terceros** como posibilidad.
- **Sin servidor central de activación ni DRM en 1.0**; la expiración de licencia/contrato no bloquea técnicamente la instalación ni el acceso/exportación de datos.
- **Captación comercial después de 1.0**, comenzando en **Bellavista** mediante demostraciones presenciales, recomendaciones y captación digital.
- Dos plantillas iniciales: **Norte Barbería** (demo pública mantenida) y **Centro de estética** (servicios y recursos compartidos).

## Dependencias externas obligatorias (Dashild — Darío)

A–D son requisito de **integración y cierre de 1.0**, no bloquean ADR ni inicio del dominio:
- **DSH-A (P0):** seguridad e integridad de formularios/permisos/relaciones/datos, incluida autorización sobre valores finales y compatibilidad no excusa de inseguridad.
- **DSH-B (P1):** internacionalización declarativa y formatos regionales.
- **DSH-C (P1):** idioma dinámico por usuario y campos nullable/tri-state.
- **DSH-D (P1):** editor nativo de relaciones con atributos y delegación transaccional al dominio con rollback real y orden de locks.
- **DSH-E (P2/post):** autorización avanzada/escalabilidad.
Dashild es framework administrativo genérico de Darío; única persona autorizada a modificarlo; sin forks/parches directos desde BookingCore.

## Nota de cumplimiento

La implementación no ha comenzado por esta consolidación documental. El porcentaje estimado de avance funcional es ~25–30 % del alcance 1.0 (no horas/tiempo). La aprobación final del roadmap y ADR corresponde a Daljomar y al analista externo; cualquier implementación requiere autorización adicional.
