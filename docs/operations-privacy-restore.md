# Runbook: restore con privacidad (anonimizaciones, redacciones y tokens revocados)

Complementa [Operaciones: backups, restauración y monitorización](operations.md).
Aplica cuando se restaura una copia lógica (`pg_dump`/`pg_restore`) o un punto
PITR/branch de Neon en una base temporal o de producción.

> **Actualización 2026-12-28 (bloque A / modelo único, rama `feature/block-a-model-unique`, integrada en `develop`):** la línea base única `20261228120000_bookingcore_1_0_baseline` sustituye las 28 migraciones históricas (sin columnas/triggers legacy; sin upgrade desde `v0.1.0`). `privacy-export` es **v2** (al igual que `business-export` v2, que rechaza v1 y `StaffServiceLegacyLink`/`_ServiceToStaff`); `Hold` queda excluido del paquete de negocio y documentado. `privacy-restore` y `ops:restore` se adaptaron al modelo único, con restore **fail-closed** y alineación de versión mayor PostgreSQL (`pg_client_server_mismatch`/`pg_version_check_failed`). Evidencia ejecutada del bloque A: integración **143/143** en una pasada con PG16 alineado, typecheck/lint OK (1 warning preexistente `.opencode/plugins/graphify.js`), `dashild doctor` 0/0 en 6 recursos, `release:verify` OK y `db:verify` `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; revisión final de Sergio **apto sin bloqueantes P0 ni regresiones**, con P1-1 preexistente (residuos de passkeys/recuperación en anonimización) corregido con borrado/detección en `privacy.ts`/`scripts/privacy-restore.ts` y `userId` persistido en `AnonymizationRecord.scope`. unit **256/256** y builds Norte/Centro **exit 0**. **E2E real ejecutado:** 51 passed, 2 skipped demo, 0 failed. **Pendiente:** validación de restore real sobre la nueva línea base en staging; las cifras de restore drill de abajo son evidencia histórica del esquema previo y referencia local, no staging ni RPO/RTO definitivo.

> **Regla de oro:** no se abre tráfico, ni scheduler/workers, hasta completar la
> verificación de esta guía. Una copia creada no es un restore probado; una
> restauración ejecutada no es una restauración validada.

## 1. Backup frente a restore real

Distinguir siempre cuatro estados al informar:

| Estado | Qué es | Qué demuestra | Qué NO demuestra |
| --- | --- | --- | --- |
| Copia creada | `pg_dump` generado y guardado, o rama Neon creada | Que existe un archivo/rama | Que se puede restaurar ni que los datos son utilizables |
| Restore ejecutado | `pg_restore` o rama PITR montada en una base de destino | Que el archivo/rama se carga | Que la app funciona ni que no hay PII residual |
| Restore verificado | Restore + `prisma migrate deploy` + `pnpm db:verify` + dry-run de privacidad + smoke tests | Integridad estructural y de datos | Recuperación medida en tiempo/objetivos |
| Restore probado en staging | Ensayo cronometrado con datos ficticios y validación de tráfico | Procedimiento y tiempos observados | Nada sobre producción si no se repite el ensayo |

En este repositorio **no hay RPO/RTO medidos en staging todavía**. No prometas
cifras de recuperación: indícalas como pendiente de medir en un ensayo de
staging con fecha, base de origen, tamaño, duración de copia, duración de
restore, duración de migraciones y duración de validación. Hasta entonces,
cualquier cifra es una estimación no verificada.

## 2. Por qué un restore puede reintroducir PII redactada

Una copia anterior a una anonimización, redacción de auditoría o retención puede
contener:

- filas de cliente/usuario/reservas/CSV/notificaciones con PII que después se
  anonimizó;
- eventos `AuditEvent` con snapshots o motivos redactados después;
- tokens de exportación (`CsvExportToken`) o de acceso a reserva
  (`BookingAccessToken`) que después se revocaron;
- solicitudes `PrivacyRequest` con `legalHold` o estados posteriores que el
  backup no refleja.

El ledger de anonimización/redacción (`AnonymizationRecord`, `AuditRedaction`,
`PrivacyRequest`/`PrivacyRequestEvent`) y las revocaciones viven dentro de la
misma base. Si el backup es anterior a esos cambios, restaurar solo la base
**pierde el ledger**. Por eso hay que conservar una copia del ledger fuera del
backup restaurado y reconciliarla antes de reaplicar.

## 3. Conservar el ledger fuera del backup restaurado

Antes de cambios arriesgados y de forma periódica (como mínimo con la misma
frecuencia que los backups, y con retención ≥ retención de backups + margen):

1. Exporta las tablas de ledger/revocaciones a un volcado separado **cifrado en
   reposo**, fuera de la máquina de despliegue y fuera de Git. Ejemplo con
   `pg_dump` usando la URL directa:

   ```sh
   pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges \
     --table='"AnonymizationRecord"' \
     --table='"PrivacyRequest"' \
     --table='"PrivacyRequestEvent"' \
     --table='"AuditRedaction"' \
     --table='"RetentionPolicy"' \
     --table='"RetentionRun"' \
     --table='"CsvExportToken"' \
     --table='"BookingAccessToken"' \
     --file="privacy-ledger-$(date +%Y%m%d-%H%M).dump"

   # Guarda también un checksum y verifica que el archivo se lee.
   sha256sum privacy-ledger-YYYYMMDD-HHMM.dump > privacy-ledger-YYYYMMDD-HHMM.sha256
   pg_restore --list privacy-ledger-YYYYMMDD-HHMM.dump >/dev/null
   ```

   Cifra el archivo antes de salir del servidor (por ejemplo con `age` o
   `gpg`), restringe accesos y no lo incluyas en logs ni en el repositorio. Para
   exportaciones de solo datos/JSON con el mismo objetivo, mantén el mismo
   cifrado y control de acceso.

2. Registra fuera de la base (en la bitácora operativa, sin PII) fecha/hora,
   checksum, recuento de filas por tabla y responsable. Ese manifiesto es lo que
   luego se compara con el restore.

3. El ledger contiene identificadores y motivos de redacción que pueden ser
   sensibles: trátalo como dato personal restringido, no como log público.

Al restaurar en una base temporal (`$SCRATCH_DATABASE_URL`):

1. Restaura el backup principal y aplica migraciones (`prisma migrate deploy`).
2. Si el backup es anterior al último ledger exportado, restaura/mergea el
   ledger en la base temporal **antes** de reaplicar anonimizaciones:
   - `AnonymizationRecord` y `PrivacyRequest`/`PrivacyRequestEvent`: inserta o
     upserta por `id` las filas del ledger posteriores al backup (sin duplicar
     las que ya existan). Sin `AnonymizationRecord`, el script no sabe qué
     clientes debe reaplicar.
   - `AuditRedaction`: restaura las filas del ledger; son append-only (no se
     actualizan ni borran). Para cada redacción posterior al backup, localiza su
     `AuditEvent` por `eventId` en el restore y reaplica la redacción con
     `redactAuditEvent` (permiso `audit.redact`, mismos `fields` y motivo desde
     el ledger) para volver a dejar tombstones HMAC en `AuditEvent`. Insertar
     solo la fila de `AuditRedaction` no sustituye los valores PII del evento.
     Esta reaplicación de redacciones es **manual y no está automatizada** por
     `scripts/privacy-restore.ts`.
   - Revocaciones: conserva la lista de `CsvExportToken.id`/`revokedAt` (y
     `consumedAt`) y `BookingAccessToken.id`/`revokedAt` del ledger posterior al
     backup y reflíjalas en el restore (`UPDATE ... SET "revokedAt" = ... WHERE
     "id" IN (...)` o el procedimiento equivalente), y confirma que ningún token
     revocado vuelve a estar activo. Los tokens de exportación se consumen/revocan
     con TTL corto; las sesiones/cuentas/2FA/verificación de clientes
     anonimizados las elimina la reaplicación de anonimización.
3. Compara los recuentos del restore con el manifiesto del ledger. Si
   `AnonymizationRecord` del restore es menor que el del ledger, **no ejecutes
   `--apply` todavía**: faltan registros que reaplicar.
4. No restaures encima de producción ni cambies `DATABASE_URL`/`DIRECT_URL` de
   producción sin ventana de mantenimiento y autorización.

## 4. Procedimiento de reaplicación y verificación

El script operativo es `scripts/privacy-restore.ts` (no requiere script en
`package.json`; se ejecuta con `pnpm exec tsx`).

### 4.1 Confirmar destino y pausar tráfico/workers

- Confirma que `DATABASE_URL` (y `DIRECT_URL`) apuntan a la base temporal de
  validación o a la base de producción en ventana autorizada. El script usa
  `DATABASE_URL` a través del cliente Prisma de la aplicación.
- Mantén cerrado el tráfico público y pausa scheduler/workers/outbox hasta
  validar; un restore puede reactivar notificaciones pendientes o correos con
  PII antigua. No envíes correos reales durante la validación.
- Ejecuta primero contra la copia temporal, nunca directamente contra producción
  sin autorización explícita.

### 4.2 Dry-run (solo lectura, sin modificar la base)

```sh
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
  pnpm exec tsx scripts/privacy-restore.ts --dry-run
```

- Recorre los `AnonymizationRecord` con `customerId` y comprueba residuos PII
  con una comprobación local equivalente a `customerHasResidualPii` (el dominio
  no expone un `dryRun` en `reapplyPrivacyAnonymizations` y no se modifica para
  ello).
- Salida: JSON con `recordsChecked`, `customersMissing`, `residualCustomers`,
  `residualChecks` (contadores por categoría/tabla) y `ledger` (recuentos de
  `AnonymizationRecord`, `AuditRedaction`, eventos redactados, `PrivacyRequest`,
  `RetentionRun`, tokens revocados). **No imprime PII, emails, teléfonos, IDs de
  clientes ni tokens.**
- Código de salida `0` si no quedan residuales; `1` si hay residuales. Un `1`
  con residuales en la copia restaurada es esperado cuando el backup es anterior
  a las anonimizaciones: indica qué reaplicar. Un `1` inesperado con
  `recordsChecked: 0` y ledger externo con registros indica que falta restaurar
  el ledger.
- Si `customersMissing > 0`, hay registros de anonimización cuyo cliente ya no
  existe; revísalo con el responsable de datos antes de continuar.

### 4.3 Reaplicar anonimizaciones

```sh
DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
  pnpm exec tsx scripts/privacy-restore.ts --apply
```

- Llama a `reapplyPrivacyAnonymizations()` del dominio. La función procesa cada
  cliente en su propia transacción con `FOR UPDATE`, comprueba residuos con la
  función canónica y, si hay PII, vuelve a anonimizar, actualiza
  `AnonymizationRecord.reappliedAt`, revoca tokens y escribe un evento de
  auditoría `privacy.anonymized` con método `reapply` y contadores sin PII.
- El script añade al final un evento operativo `privacy.retention_run` (actor
  `system`, canal `ops`, `mode: "restore_reapply"`, `scope: "privacy_restore"`,
  contadores y `rowsProcessed`, sin PII) para dejar constancia de la ejecución
  aunque no hubiera clientes que reaplicar.
- La salida JSON incluye `checked`, `reapplied`, contadores de scrub
  (`counts`), `postVerify` (residuales tras reaplicar), `ledger`,
  `auditEventId` y `auditEventType`. Sale con `0` solo si `postVerify` deja
  `residualCustomers: 0`.

### 4.4 Verificación final antes de abrir tráfico

1. Repite el dry-run y exige código `0` y `residualCustomers: 0`:

   ```sh
   DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
     pnpm exec tsx scripts/privacy-restore.ts --dry-run
   ```

2. Ejecuta la verificación del modelo único (bloque A: guardas antilegacy, constraints/índices/triggers/semillas e invariantes por modalidad):

   ```sh
   DATABASE_URL="$SCRATCH_DATABASE_URL" DIRECT_URL="$SCRATCH_DATABASE_URL" \
     pnpm db:verify
   ```

3. Revisa auditoría sin PII: eventos `privacy.anonymized` (`method: "reapply"`) y
   el evento operativo `privacy.retention_run` del script; no deben contener
   emails, teléfonos, notas ni tokens. Verifica que los eventos redactados del
   ledger tienen tombstone/`AuditRedaction` y que no reaparecen valores antiguos.
4. Comprueba tokens revocados: un token de exportación revocado/consumido no
   debe servir datos (`/api/privacy-export/<token>` responde 404) y los tokens
   de acceso a reserva revocados siguen con `revokedAt` no nulo. Comprueba
   también que los clientes anonimizados no tienen sesiones, cuentas, 2FA ni
   verificaciones activas.
5. Revisa `RetentionRun`/políticas si la copia es anterior a ejecuciones de
   retención; vuelve a ejecutar la retención en dry-run/ejecución autorizada si
   procede, sin borrar datos con `legalHold`.
6. Smoke tests de la app contra la base temporal (páginas públicas, login de
   prueba con datos ficticios, reserva de prueba) y revisa los logs evitando
   volcar secretos. H6: `onRequestError` redacta `message`/`digest`/`path` con
   `src/lib/log-redaction.ts` (URLs con credenciales, cabeceras, tokens
   JSON/query/formularios, Bearer/Basic, JWT, tokens largos, emails/teléfonos);
   aun así revisa acceso/retención de logs y no asumas inmunidad ante formatos
   nuevos.
7. **Criterio de no abrir tráfico:** no se abre tráfico, ni se reactivan
   scheduler/workers, ni se apunta producción a la base restaurada hasta que
   todo lo anterior esté en verde en la copia temporal o en la ventana
   autorizada, exista registro de quién lo validó y el responsable apruebe la
   apertura. Si cualquier paso falla, se mantiene el tráfico cerrado y se
   restaura de nuevo en temporal.

## 5. Límites conocidos y pendientes

- **Evidencia local de restore drill (commits `b98ba35`/`d8d7fa4`, 2026-12-27; esquema previo):** medición local de referencia con backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms y bases temporales eliminadas. **Docker real validado localmente (Docker+PostgreSQL 16, no staging)** ejecutó restore real desde `/backups` con `--single-transaction`, migraciones, privacy-restore y `verifyMigrationData` `ok:true`/`issues:[]` (owner 1 y 28 migraciones; BusinessSettings 0 porque la BD origen de prueba no la tenía), contenedores y volúmenes eliminados (`docker compose down -v`). Es una medida local del esquema previo (28 migraciones), **no staging ni RPO/RTO definitivos**. **Bloque A (2026-12-28):** la línea base única tiene una sola migración; `db:verify` reescrito se ejecutó `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`, pero el restore drill sobre la nueva línea base queda pendiente de validación en staging/local. El restore operativo usa `pg_restore --single-transaction` (B3 resuelto), falla cerrado si la versión mayor cliente/servidor difiere (`pg_client_server_mismatch`) o no se puede parsear (`pg_version_check_failed`), y se alinea con la versión del servidor (p. ej. PG16).
- **RPO/RTO:** pendientes de medir en staging; este runbook no promete cifras.
- **Dry-run local:** el script replica las comprobaciones de
  `customerHasResidualPii` porque `reapplyPrivacyAnonymizations` no acepta
  `dryRun`. `--apply` siempre usa la función canónica del dominio; si el dominio
  añade un `dryRun` nativo en el futuro, el script debe preferirlo.
- **Ejecución por cliente:** `reapplyPrivacyAnonymizations` procesa cada cliente
  en su propia transacción; si una ejecución falla a mitad, los clientes ya
  reaplicados quedan auditados y la reejecución es idempotente.
- **Redacciones de auditoría:** el script no reaplica `AuditRedaction` ni
  inserta ledger; ese merge/reaplicación es manual según la sección 3.
- **Backups antiguos sin ledger conservado:** si no existe copia externa del
  ledger posterior al backup, no es posible reconstruir qué clientes estaban
  anonimizados ni qué eventos se redactaron; documenta el incidente y revisa
  manualmente antes de abrir.
- **Proveedores externos:** Neon/Netlify/Resend tienen sus propios logs y
  retenciones fuera del backup PostgreSQL; no se restauran con `pg_restore`.
- **Restore drill de privacidad:** pendiente de automatizar en staging con
  datos ficticios; los tests de integración de privacidad ya cubren la
  reaplicación de anonimizaciones y CSV, pero no un `pg_restore` real con
  ledger externo. El bloque A adaptó `privacy-export` a v2 y `privacy/restore` al
  modelo único; revisión de Sergio favorable (hallazgos corregidos con pruebas de regresión) y E2E real ejecutado (51 passed, 2 skipped demo, 0 failed).
- **Paquetes v1 / bases pre-1.0:** no son compatibles con la línea base única;
  `business-export`/`privacy-export` v2 rechazan paquetes v1 y referencias
  `StaffServiceLegacyLink`/`_ServiceToStaff`. `Hold` no viaja en el paquete de
  negocio por diseño.
