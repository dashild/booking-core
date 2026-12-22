# Motor de disponibilidad

Implementado en `src/domain/availability.ts`, `src/domain/bookings.ts` y `src/domain/customer-bookings.ts`.

1. Construir los intervalos hábiles de cada profesional intersectando sus horarios individuales con los del negocio y restando descansos, ausencias, bloqueos y cierres.
2. Evaluar los candidatos en la zona horaria IANA del negocio. Los cambios de hora requieren distinguir instantes repetidos y descartar horas inexistentes.
3. Comprobar antelación, asignación al servicio, duración y márgenes aplicados, y ausencia de ocupaciones incompatibles.
4. Recalcular dentro de la transacción que confirma o reprograma. Una restricción de exclusión GiST sobre el profesional y el rango temporal es la última barrera contra carreras; `btree_gist` está instalado por migración.

Los límites se modelarán como `[inicio, fin)`, para permitir citas consecutivas. Una reserva cancelada liberará el intervalo. Las reglas se usarán desde Dashild, la web y la cuenta sin depender de sus componentes.

## Integridad y concurrencia

La restricción propuesta usa `staffId WITH =` y `tstzrange(startsAt, occupiedUntil, '[)') WITH &&`, con el predicado `status <> 'cancelled'`. `occupiedUntil` incluirá los márgenes aplicados en el momento de reservar. Las comprobaciones de intervalo exigirán `startsAt < endsAt <= occupiedUntil`; los cambios de servicio no recalcularán reservas anteriores.

La exclusión protege contra dos reservas incompatibles aunque ambas vean el mismo slot inicialmente libre. No protege por sí sola de cambios simultáneos de horario o bloqueos: su escritura y la validación final de reservas deberán coordinarse en PostgreSQL. Las pruebas de integración comprobarán esa carrera y el caso de solicitudes concurrentes para distintos profesionales. Las pruebas unitarias cubrirán horarios partidos, ventanas de antelación y saltos de hora; la regla de solapamiento se probará en la base real.
