# CLI operativa 1.0: bootstrap, doctor, upgrade, backup y restore

> Implementación de `BC-OPS-01` (ADR-004). Base operativa 1.0 **sin DRM ni
> servidor de activación/licencias**. Una instalación = código + PostgreSQL
> propio + configuración; los datos y la exportación no dependen de licencia o
> mantenimiento activos.
>
> Runbook complementario para privacidad y ledger:
> [operations-privacy-restore.md](operations-privacy-restore.md).
> Monitorización y backups actuales: [operations.md](operations.md).
> Despliegue Netlify/Docker: [deployment.md](deployment.md).
>
> **Actualización 2026-12-28 (bloque A / modelo único, rama `feature/block-a-model-unique`, integrada en `develop`):** la línea base es la migración única `20261228120000_bookingcore_1_0_baseline` (28 históricas eliminadas); `ops:bootstrap`/`ops:upgrade` la aplican en una instalación limpia y **no existe upgrade desde `v0.1.0`**. `ops:restore` es **fail-closed** y exige alineación de versión mayor PostgreSQL (`pg_client_server_mismatch`/`pg_version_check_failed`); `verifyMigrationData` (`db:verify`) fue reescrito para el modelo único. Evidencia ejecutada del bloque A: typecheck OK, lint 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`), integración **142/142** en una pasada con PG16 alineado, `dashild doctor` 0/0 en 6 recursos, `release:verify` OK, `db:verify` `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; revisión final de Sergio **apto sin bloqueantes P0 ni regresiones**, con P1-1 y P2-1…P2-4 corregidos con pruebas de regresión. unit **256/256** y builds Norte/Centro **exit 0**. **E2E real ejecutado:** 50 passed, 2 skipped demo, 0 failed. **Pendientes:** validación real de instalación limpia/restore/rollback en staging y staging/legal/licencias/Dashild `0.1.0` estable externos.

## 1. Principios y variables de entorno

- La CLI lee **variables de entorno del proceso** (`process.env`). **No asume ni
  carga automáticamente `.env.development.local`**. Si quieres cargar un archivo
  concreto, pásalo con `--ops-env-file <ruta>` o `--ops-env-file=<ruta>`: se usa
  `dotenv` sin sobrescribir variables ya definidas en el proceso. Si el archivo
  no existe, el comando falla. (No se usa `--env-file` porque Node/tsx lo
  intercepta como opción propia del runtime; `docker compose --env-file` sí
  mantiene su significado en los ejemplos de Compose.)
- **Salida JSON sin secretos**: las salidas y los errores redactan valores de
  variables sensibles (`*SECRET*`, `*PASSWORD*`, `*TOKEN*`, `*KEY*`,
  `DATABASE_URL`, `DIRECT_URL`, `SMTP_*`, `RESEND_API_KEY`...), URLs de
  conexión, cabeceras `Bearer` y URLs con credenciales. No se imprimen PII,
  correos de propietario, contraseñas, tokens ni URLs completas.
- Node.js **>= 22** y `pnpm` 12. Los comandos se ejecutan con `pnpm <script>` o
  `pnpm exec tsx scripts/ops/<comando>.ts`.
- Herramientas PostgreSQL: `pg_dump` y `pg_restore` en `PATH` o en
  `PG_DUMP_BIN`/`PG_RESTORE_BIN`. Deben ser compatibles con el servidor (la
  imagen Docker incluye `postgresql-client-16`). Si `pg_dump` es más nuevo que
  el servidor (p. ej. 18 contra 16), el restore puede emitir el error no fatal
  `transaction_timeout`; solo se toleran patrones exactos y acotados (ver
  `ops:restore`): `ERROR: unrecognized configuration parameter
  "transaction_timeout"` y `pg_restore: error: [could not execute query:
  ERROR: ]<objeto> "..." does not exist, skipping`. Cualquier otro error (o una
  frase benigna dentro de un error más largo) aborta el restore, incluso con
  código de salida 0.
- **Timeouts fijos de la CLI:** probe de `pg_dump`/`pg_restore` **5 s**,
  `pg_dump` **30 min** (constante `PG_DUMP_TIMEOUT_MS`, no variable de entorno),
  `pg_restore --list` **60 s**; la ejecución real de `pg_restore` en
  `ops:restore` usa 30 min internos.
- **Placeholders conocidos:** valores de plantilla `cambia_*`, `cambia_password`,
  `REPLACE_ME` (y variantes `replace_me`/`replace-me`) o `changeme`/`change_me`/
  `change-me` en variables sensibles se detectan sin mostrar el valor. En
  `ops:bootstrap` son error (`env_placeholder_secret` bloquea); en `ops:doctor`
  se reportan en el check `env_placeholders` como error; en validadores de
  secreto/correo/scheduler se reportan como `*_placeholder` (error). Sustituye
  todos los valores de ejemplo de `deploy/env.production.example`.
- Variables críticas:
  - `DATABASE_URL` (obligatoria; URL pooled en Neon o conexión de la app).
  - `DIRECT_URL` (recomendada; si falta se usa `DATABASE_URL` y se avisa).
  - `BETTER_AUTH_SECRET` (>= 32 caracteres, sin placeholder) y
    `BETTER_AUTH_URL`.
  - Opcionales validadas: correo (`RESEND_API_KEY` + `EMAIL_FROM`, o
    `SMTP_URL`/`SMTP_HOST` + remitente, o `EMAIL_OUTBOX` solo dev/tests),
    `SCHEDULER_MODE=netlify|external|none` y `SCHEDULER_SECRET` (obligatorio con
    `external`), `RETENTION_SCHEDULER_MODE=dry_run|execute|off`, `TEMPLATE_SLUG`.
  - Operación: `BACKUP_DIR`, `BACKUP_ENCRYPTION_KEY`, `OPS_HEALTH_TOKEN`
    (>= 24 caracteres; corto = aviso, placeholder = error), `OPS_HEALTH_URL`,
    `OPS_SMOKE_URL`, `OPS_CONFIRM`, `RESTORE_DATABASE_URL`,
    `OPS_PREVIOUS_VERSION`, `PG_DUMP_BIN`, `PG_RESTORE_BIN`.
- `MediaAsset` (imágenes <= 2 MB) vive en **PostgreSQL**; no se usa filesystem
  local persistente ni volumen de media. Los backups/`pg_dump` incluyen la
  media.

### Scripts disponibles

| Script | Implementación | Uso |
| --- | --- | --- |
| `pnpm ops:bootstrap` | `scripts/ops/bootstrap.ts` | Validación inicial + migraciones + `db:verify` + owner + plantilla |
| `pnpm ops:doctor` | `scripts/ops/doctor.ts` | Diagnóstico read-only JSON/humano |
| `pnpm ops:upgrade` | `scripts/ops/upgrade.ts` | Preflight + backup obligatorio + migraciones + build/smoke |
| `pnpm ops:backup` | `scripts/ops/backup.ts` | `pg_dump --format=custom` (cifrado opcional) |
| `pnpm ops:restore` | `scripts/ops/restore.ts` | Restore con confirmación, privacidad y verificación |
| `pnpm ops:version` | `scripts/ops/version.ts` | Versión app/Dashild/paquetes y migraciones aplicadas |
| `pnpm ops:health` | `scripts/ops/health.ts` | Health CLI (BD/outbox/DLQ/scheduler) y HTTP opcional |
| `pnpm ops:inventory` | `scripts/ops/validate-inventory.ts` | Validación del inventario JSON versionado |

Códigos de salida: `0` correcto; `1` error operativo/validación/argumentos.
`ops:doctor`, `ops:health` (opcional `--strict`) y el resto devuelven `1` si hay
errores. Los errores de argumentos se devuelven como JSON
`{"ok":false,"error":{"code":"invalid_arguments","message":"..."}}`.

### Healthcheck HTTP protegido

`GET /api/health` (en `src/app/api/health/route.ts`):

- Requiere `Authorization: Bearer <OPS_HEALTH_TOKEN>`.
- Sin token, token incorrecto o `OPS_HEALTH_TOKEN` no configurado responde
  **404** (no revela la existencia del endpoint; fail-closed). Comparación en
  tiempo constante. La validación de CLI (`ops:doctor`, `ops:bootstrap`,
  `ops:health`) exige `OPS_HEALTH_TOKEN` >= **24 caracteres**: ausente o corto =
  aviso (`degraded` en `ops:health`), placeholder conocido = error.
- Respuesta JSON sin PII/secretos: versión app/Dashild, estado y latencia de
  BD, última migración aplicada y contador, outbox (`pending/failed/deadLetter`),
  modo de scheduler y última actividad registrada (`RetentionRun` y último
  intento del outbox).
- Cabeceras `Cache-Control: no-store, max-age=0`. HTTP `200` si la BD y el
  esquema responden (`status: ok|degraded`; `degraded` si hay fallidos/DLQ);
  `503` si BD/esquema fallan.
- `src/instrumentation.ts` mantiene `onRequestError` (logs JSON estructurados con mensaje, digest, método, ruta sin query y contexto). **B9 resuelto:** `message` (hasta 500 chars), `digest` (200) y `path` se redactan con `redactSensitiveText` (`src/lib/log-redaction.ts`: credenciales en URLs, cabeceras/cookies, tokens/secretos en JSON/query/formularios, Bearer/Basic, JWT, tokens largos, emails/teléfonos). Tests `tests/unit/log-redaction.test.ts`. No se garantiza inmunidad ante formatos nuevos; revisar acceso/retención de logs.

## 2. Comandos

### `ops:bootstrap`

Uso:

```sh
pnpm ops:bootstrap
# o con un archivo concreto sin sobrescribir el entorno:
pnpm ops:bootstrap --ops-env-file /etc/booking-core/booking-core.env
# o vía tsx:
pnpm exec tsx scripts/ops/bootstrap.ts
```

Pasos (idempotentes; segunda ejecución no repite migraciones ni owner):

1. Valida Node >= 22, `DATABASE_URL`/`DIRECT_URL`, `BETTER_AUTH_SECRET` >= 32
   sin placeholders conocidos, `OPS_HEALTH_TOKEN` (>= 24 recomendado; placeholder
   es error), `TEMPLATE_SLUG` (si está definido), correo, scheduler y almacén
   (`MediaAsset` en PostgreSQL). Cualquier placeholder conocido en variables
   sensibles (`env_placeholder_secret`) bloquea el bootstrap antes de tocar la BD.
2. Conecta a PostgreSQL; comprueba `btree_gist` y, si falta, intenta
   `CREATE EXTENSION IF NOT EXISTS btree_gist` (requiere privilegios; si falla,
   error).
3. Ejecuta `prisma migrate deploy` con `DIRECT_URL` (o `DATABASE_URL`).
4. Ejecuta la verificación de integridad (`verifyMigrationData`, equivalente a
   `pnpm db:verify`) e informa `ok`/issues sin PII.
5. Si no existe usuario `owner`:
   - con `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` (12–128) válidos, crea el
     propietario con la misma lógica transaccional de `scripts/create-owner.ts`
     (advisory lock, usuario + ficha de personal + cuenta de credenciales);
   - si faltan credenciales, no falla: devuelve `owner.status =
     "missing_credentials"` con la instrucción para definirlas y ejecutar
     `pnpm ops:bootstrap` o `pnpm owner:create`.
6. Valida `BusinessSettings.templateSlug` (slug `^[a-z0-9]+(?:-[a-z0-9]+)*$`).
   Si la fila `id=1` no existe aún, avisa `template_not_configured`; si
   `TEMPLATE_SLUG` no coincide con la BD, avisa `template_env_mismatch`.
7. Comprueba la tabla `MediaAsset`.

La salida JSON incluye `ok`, `version`, `checks`, `actions` (p. ej.
`btree_gist_created`, `migrations_applied`, `owner_created`), `warnings`,
`errors`, `database`, `migrations`, `verification`, `owner`, `template` y
`storage`. Ejemplo mínimo:

```json
{
  "ok": true,
  "command": "ops:bootstrap",
  "actions": ["migrations_applied", "owner_created"],
  "warnings": ["template_not_configured"],
  "errors": []
}
```

### `ops:doctor`

Diagnóstico **read-only** (no migra ni modifica la BD). Salida JSON por
defecto; `--human` o `--format human` para texto:

```sh
pnpm ops:doctor
pnpm ops:doctor --human
```

Comprueba: Node; variables críticas (`DATABASE_URL`/`DIRECT_URL`,
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`); placeholders conocidos
(`env_placeholders`, error); `OPS_HEALTH_TOKEN` (`healthcheck_token`: ausente o
< 24 = aviso, placeholder = error); correo (proveedor configurado y errores de
config); scheduler (modo, secreto si `external`, retención); `btree_gist`;
migraciones pendientes (compara `prisma/migrations` con `_prisma_migrations`);
existencia de `owner`; almacén `MediaAsset` (conteo y bytes); plantilla válida
(`BusinessSettings.templateSlug` + `TEMPLATE_SLUG`); estado del outbox/DLQ.
Cada check tiene `status: ok|warning|error|skipped`. Código `0` si no hay
errores; `1` si hay algún error (los avisos no fallan).

### `ops:version`

```sh
pnpm ops:version
pnpm ops:version --human
```

Devuelve versión de la app (`package.json`), versión de Dashild/plantilla
(`dashild.json`), versiones de Next/Prisma/Better Auth/`@dashild/core`,
migraciones locales y —si hay `DATABASE_URL` accesible— migraciones aplicadas,
última migración y pendientes. Funciona sin BD (marca
`database.available: false` y el código de error) y siempre sale con `0` salvo
error de argumentos.

### `ops:health` (CLI)

```sh
pnpm ops:health
pnpm ops:health --strict
pnpm ops:health --url https://reservas.ejemplo.com/api/health
pnpm ops:health --human
```

- Checks locales: conexión PostgreSQL, migraciones aplicadas/pendientes,
  outbox (`pending/failed/deadLetter`) y última actividad del scheduler
  (`RetentionRun` y último intento del outbox; no hay tabla dedicada de
  ejecución del scheduler, por lo que estos campos pueden ser `null` si no hubo
  actividad), modo/secreto de scheduler y `OPS_HEALTH_TOKEN` (ausente/corto =
  `degraded`; placeholder = `error`).
- Check HTTP opcional si se pasa `--url` o `OPS_HEALTH_URL`; exige
  `OPS_HEALTH_TOKEN` (>= 24, sin placeholder) y llama a `/api/health` con
  Bearer. No imprime el token ni la URL.
- `status: ok|degraded|error`. `error` cuando falla BD/migraciones/HTTP/placeholder
  de token; `degraded` cuando hay DLQ/fallidos, migraciones pendientes, scheduler
  desactivado o `OPS_HEALTH_TOKEN` ausente/corto. Sale con `1` si `error`, o si
  `degraded` y se pasa `--strict`.

### `ops:backup`

```sh
# Destino en BACKUP_DIR (por defecto ./backups) con nombre con timestamp UTC:
pnpm ops:backup
pnpm ops:backup --backup-dir /srv/backups --ops-env-file /etc/booking-core/booking-core.env

# Archivo explícito:
pnpm ops:backup --file /srv/backups/manual.dump

# A stdout (formato custom binario; el resumen JSON va a stderr):
pnpm ops:backup --stdout > copia.dump
```

- Ejecuta `pg_dump --format=custom --no-owner --no-privileges` usando
  `DIRECT_URL` (fallback `DATABASE_URL`), con la contraseña pasada por
  `PGPASSWORD` (no en `argv`). Probe de herramienta: 5 s; `pg_dump`: 30 min
  (`PG_DUMP_TIMEOUT_MS`); `pg_restore --list`: 60 s.
- Verifica el archivo con `pg_restore --list`. **Distinción explícita**:
  `listVerified: true` significa que el archivo se puede leer/listar; **no** es
  un restore probado. La salida incluye siempre `restoreTested: false`. Si
  `pg_restore` no está disponible para listar, `listVerified` queda `false` y se
  añade `pg_restore_unavailable_for_list_verification` a `warnings`.
- Escribe checksum `*.sha256` (SHA-256) junto al archivo (modo 0600). Si el
  backup está cifrado, el `.sha256` se calcula sobre el **archivo cifrado
  final** (`.enc`). `BACKUP_ENCRYPTION_KEY` con placeholder conocido o < 16
  caracteres se rechaza.
- **Cifrado opcional** si `BACKUP_ENCRYPTION_KEY` (>= 16 caracteres): AES-256-GCM
  con clave derivada por `scrypt`; formato binario `BCBK1` + salt + IV + tag de
  autenticación + ciphertext; extensión `.enc`. El texto plano temporal se
  elimina. Sin clave, el dump queda sin cifrar (modo 0600): para copias offsite
  usa `BACKUP_ENCRYPTION_KEY` o cifrado en reposo externo. Con `--stdout` y
  clave se emite el flujo cifrado; el resumen JSON va a stderr.
- Salida JSON: `ok`, `backup` (`path`, `fileName`, `format`, `encrypted`,
  `bytes`, `sha256`, `checksumPath`, `createdAt`, `listVerified`,
  `restoreTested: false`), `warnings`, `errors`. Nunca incluye la URL ni
  credenciales.

### `ops:restore`

```sh
# Simulacro/dry-run (valida archivo, checksum, herramientas y destino; no
# crea la base destino ni descifra a disco; no restaura):
pnpm ops:restore --file /srv/backups/booking-core-YYYYMMDD-HHMMSS.dump --dry-run

# Restore real en base aislada (crea la base si no existe; solo en ejecución real):
RESTORE_DATABASE_URL="postgresql://usuario:clave@db:5432/booking_core_restore" \
  pnpm ops:restore --file /srv/backups/booking-core-YYYYMMDD-HHMMSS.dump \
    --create-db --yes --confirm booking_core_restore
# Equivalente con OPS_CONFIRM en el entorno:
OPS_CONFIRM=booking_core_restore ... pnpm ops:restore --file ... --create-db --yes
```

Barreras de seguridad (se validan antes de tocar la BD):

- El destino se indica siempre con `RESTORE_DATABASE_URL` o `--target-url`.
  **Nunca** se usa `DATABASE_URL` implícitamente.
- Se exige `--yes` **y** `--confirm <nombre-base>` (o `OPS_CONFIRM=<nombre-base>`)
  con el nombre exacto de la base de destino. Si falta cualquiera, se rechaza.
- Si el destino coincide con **`DATABASE_URL` o `DIRECT_URL`** (host/puerto/base),
  se rechaza salvo `--replace-active`, pensado solo para ventana de
  mantenimiento autorizada. El resultado `guard.matchedActiveUrls` lista cuál(es)
  coincidió.
- Se rechazan bases de sistema (`postgres`, `template0`, `template1`).
- **Checksums:** si existe `<backup>.sha256`, se verifica antes de descifrar o
  restaurar; un hash que no coincide (`backup_checksum_mismatch`) o un archivo
  `.sha256` malformado (`backup_checksum_invalid`: varias líneas, hash no
  hexadecimal, nombre de archivo distinto...) abortan. Si no existe, se permite
  continuar pero se avisa `backup_checksum_missing` (la integridad no está
  verificada). En backups cifrados el checksum se calcula sobre el archivo
  cifrado.
- **Cifrado:** si el backup empieza por `BCBK1`, exige `BACKUP_ENCRYPTION_KEY`
  válida (>= 16 caracteres, sin placeholder) y la autenticación GCM debe
  superarse; clave incorrecta o fallo de autenticación abortan.
- **`--dry-run`:** no crea la base destino (`--create-db` no se ejecuta; no se
  llama a `ensureTargetDatabase`), no conecta a PostgreSQL y **no descifra a
  disco** (si está cifrado, autentica cabecera `BCBK1` y GCM en memoria,
  `plaintextPersisted: false`). Verifica existencia/regularidad del archivo,
  checksum si existe, cifrado/cabecera y disponibilidad de `pg_restore`, y
  devuelve `steps.planned`, `dryRunNotes` y `integrity`. Los errores de
  confirmación (`--yes`/`--confirm`) se muestran como avisos en dry-run; URL de
  destino inválida o base reservada son errores.

Flujo de un restore real:

1. Valida guard/checksum/cifrado, consulta la versión del servidor y comprueba
   la alineación con `pg_restore` (si la base destino aún no existe, consulta
   por `/postgres` o `/template1`; un desalineado o una versión no parseable
   falla cerrado antes de crear la base destino). Solo ahora ejecuta
   `ensureTargetDatabase` (`CREATE DATABASE` si `--create-db` y no existe; un
   nombre de base no seguro falla). Si está cifrado, descifra a un directorio
   temporal privado que se borra al terminar (o al fallar).
2. `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` contra el destino.
   **B3 resuelto:** `--single-transaction` garantiza rollback completo si falla cualquier objeto (compatible con `--clean --if-exists` y dump custom sin `-j`; no se usa `--create-db` de `pg_restore` porque la base se crea antes con `ensureTargetDatabase`). Antes de crear la base destino y de ejecutar `pg_restore`, `ops:restore` consulta la versión del servidor (si la base destino aún no existe, a través de la URL de mantenimiento `/postgres` o `/template1`) y exige la misma versión mayor que `pg_restore`; si no coincide falla cerrado con `pg_client_server_mismatch` sin crear la base destino, migrar ni verificar (p. ej. `pg_restore` 18 contra PostgreSQL 16, donde un dump con `SET transaction_timeout` revierte toda la transacción con `--single-transaction`). Si la versión de `pg_restore` o del servidor no se puede parsear, también falla cerrado con `pg_version_check_failed` (nunca se omite la comprobación). Con `--single-transaction`, cualquier `status != 0` de `pg_restore` es fallo (`restore_failed`, o `pg_client_server_mismatch` si stderr contiene solo el error exacto de `transaction_timeout`): nunca se declara éxito ni se continúa migrando sobre una base vacía. La evaluación de stderr sigue siendo **estricta** (solo patrones exactos y acotados de `transaction_timeout` y `does not exist, skipping`; cualquier otra línea, o una frase benigna dentro de un error más largo, aborta incluso con status 0); la tolerancia del caso benigno solo aplica sin `--single-transaction`.
3. `prisma migrate deploy` contra la base restaurada (si el backup es anterior
   al código desplegado).
4. Ejecuta `scripts/privacy-restore.ts --apply` (reaplica
   `reapplyPrivacyAnonymizations`, revoca tokens y escribe auditoría operativa
   sin PII). Se puede omitir solo de forma excepcional con
   `--skip-privacy-reapply`.
5. Verifica integridad con `verifyMigrationData` (`db:verify`); opcionalmente
   `--skip-migrate` / `--skip-verify` solo para diagnóstico autorizado.
6. Devuelve JSON con `target.database`, `guard`, `steps.restore`,
   `steps.migrate`, `steps.privacy` (informe allowlisted del script de
   privacidad) y `steps.verify`, sin URL ni credenciales.

**Limitaciones y advertencias de restore:**

- Un backup anterior a anonimizaciones/redacciones **no contiene el ledger
  posterior**. Para reconstruir qué clientes estaban anonimizados o qué eventos
  de auditoría se redactaron hay que conservar el ledger fuera del backup y
  reconciliarlo antes de reaplicar (ver
  [operations-privacy-restore.md](operations-privacy-restore.md), secciones 2–3).
- La reaplicación de `AuditRedaction` sobre eventos restaurados y la
  reconciliación de tokens revocados son **manuales** (el script automático
  reaplica anonimizaciones de clientes y verifica residuos).
- Copias antiguas sin ledger externo no permiten reconstruir redacciones: deja
  constancia del incidente y revisa manualmente antes de abrir tráfico.
- Proveedores externos (Resend/SMTP, logs de Netlify/Neon) no se restauran con
  `pg_restore`. Las exportaciones temporales caducan por TTL; no viajan en un
  restore fuera de la copia.
- No restaures sobre producción sin ventana de mantenimiento, con el tráfico y
  scheduler/workers pausados, y confirmación explícita.
- `pg_dump`/`pg_restore` más nuevos que el servidor pueden emitir
  `transaction_timeout`; con `--single-transaction` cualquier error revierte la
  carga completa, por lo que `ops:restore` exige la misma versión mayor y falla
  cerrado (`pg_client_server_mismatch`) en caso contrario; si la versión no se
  puede determinar, falla cerrado con `pg_version_check_failed`. Comprueba la
  versión antes de crear la base destino (`ensureTargetDatabase`). Alinea versiones
  (p. ej. `postgresql-client-16` para PostgreSQL 16).
- Timeouts: probe 5 s, `pg_dump` 30 min (`PG_DUMP_TIMEOUT_MS` como constante),
  `pg_restore --list` 60 s y `pg_restore` real 30 min internos.
- Un restore desde backup puede haber descifrado temporalmente a un directorio
  privado en disco; `--dry-run` evita ese paso y no crea la base destino.

### `ops:upgrade`

```sh
# Preflight + plan sin escribir nada:
pnpm ops:upgrade --dry-run

# Upgrade real: backup obligatorio verificado + migrate deploy + build + smoke:
pnpm ops:upgrade
pnpm ops:upgrade --smoke-url http://127.0.0.1:3000

# En despliegues donde el build ocurre fuera (Netlify o imagen Docker ya construida):
pnpm ops:upgrade --skip-build
```

- **Preflight**: Node, variables críticas, disponibilidad de
  `pg_dump`/`pg_restore`, herramienta de build (`pnpm`, salvo `--skip-build`),
  conectividad PostgreSQL, `btree_gist`, estado de migraciones, owner (aviso si
  falta), plantilla y permisos de escritura en `BACKUP_DIR`.
- Si el preflight tiene errores no se ejecuta ningún paso. `--dry-run` devuelve
  el plan (`backup`, `migrate`, `build`, `smoke`) sin crear backup ni migrar.
- **Backup lógico obligatorio** antes de migrar (`pg_dump --format=custom`) con
  verificación `pg_restore --list`; no existe flag para omitirlo. Si el backup
  falla o no se verifica, no se migra.
- Ejecuta `prisma migrate deploy` (expand/contract: nunca migración destructiva
  incompatible con el código desplegado).
- Build: `pnpm build` salvo `--skip-build` (ADR exige build/smoke; `--skip-build`
  solo cuando el build se hace en otro paso, p. ej. imagen Docker o Netlify).
- Smoke: verificación de integridad de BD (`verifyMigrationData`); si se pasa
  `--smoke-url`/`OPS_SMOKE_URL`, hace `GET /`, `GET /reservar` y —si
  `OPS_HEALTH_TOKEN` está definido— `GET /api/health` con Bearer en la URL
  indicada (si no se indica, el smoke HTTP se omite con aviso
  `smoke_http_skipped`).
- Si falla backup/migración/build/smoke, el comando **no** hace rollback
  automático: devuelve `rollback.instructions` con la ruta del backup, el comando
  `ops:restore` con confirmación/`--replace-active`, la necesidad de desplegar
  la versión anterior (`OPS_PREVIOUS_VERSION` si se define) y repetir
  `ops:doctor`/smoke antes de reabrir tráfico. No es destructivo: solo crea el
  backup y, si el preflight pasa, aplica migraciones; nunca borra datos.
- Salida JSON: `preflight`, `plan`, `backup`, `migrations` (pendientes
  aplicadas), `build`, `smoke`, `rollback` (`null` si todo fue bien),
  `actions`, `warnings`, `errors`. Sin secretos.

## 3. Inventario de instalaciones

El inventario es un JSON versionado en el repositorio/operación (no en la BD del
cliente) para las instalaciones gestionadas. Plantilla:
[`docs/installations-inventory.example.json`](installations-inventory.example.json).

Campos por instalación: `id`, `businessName`, `domain`, `url`, `environment`;
`hosting` (proveedor, región, versión app/plantilla/Dashild, `schemaVersion`,
última migración y número aplicadas); `database` (proveedor, versión motor,
`btreeGist`, `connectionRef`, PITR); `contract` (referencia, tipo de
licencia/mantenimiento, vigencia, exportación de datos disponible);
`backups.logical` (activo, cifrado, offsite, retención, frecuencia, último
backup y verificación) y `backups.restoreDrill` (último ensayo, base aislada,
verificado, privacidad reaplicada, RPO/RTO medidos); `operations` (modo
scheduler, `schedulerSecretRef`, última ejecución, outbox/DLQ, alertas,
healthcheck); `responsibility` (responsable, contacto de operación, ventana de
soporte) e `incidents`.

- **Sin secretos**: solo referencias (`connectionRef`, `schedulerSecretRef`,
  `*Name`, `*Env`, `*Path`, `*Ref`). `isSecretLikeKey` rechaza claves con aspecto
  de secreto, entre otras: `password`/`passwd`, `pass`/`pwd`/`passphrase`
  (incluidos `smtp_pass`, `smtpPass`), `secret`/`*Secret`, `token`/`*Token`,
  `apiKey`, `privateKey`, `encryptionKey`/`encryption_key`,
  `signingKey`, `credential`/`credentials`, `auth`/`basicAuth`/`authToken`,
  `databaseUrl`, `directUrl`, `connectionString`. Se excluyen metadatos
  legítimos de auth (`authUrl`, `authMethod`, `authType`, `authMode`,
  `authProvider`, `authScheme`, `authHeader`, `authFlow`) y sufijos de
  referencia/ nombre/ env/ path/ var.
- Validación:

```sh
pnpm ops:inventory docs/installations-inventory.example.json
pnpm ops:inventory mi-inventario.json --human
```

- RPO/RTO: hasta que se mida un restore drill cronometrado en staging, se
  mantienen `null`/pendientes. No inventes cifras.

## 4. Runbook Netlify

### Instalación limpia

1. Crea el sitio Netlify conectado al repositorio y la base PostgreSQL 16 (Neon
   u otro proveedor) con `sslmode=require`; confirma `btree_gist` disponible.
2. Configura variables de producción en Netlify: `DATABASE_URL` (pooled),
   `DIRECT_URL` (directa), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, correo
   (`RESEND_API_KEY` + `EMAIL_FROM` o `SMTP_*`), `SCHEDULER_MODE=netlify`
   (Scheduled Function `booking-notifications`), `RETENTION_SCHEDULER_MODE`,
   `TRUST_PROXY=netlify`, `OPS_HEALTH_TOKEN` (>= 24 caracteres, sin placeholder),
   `TEMPLATE_SLUG` si aplica. No guardes `OWNER_*` de forma permanente. Sustituye
   cualquier placeholder de plantilla (`cambia_*`, `REPLACE_ME`, `changeme`).
3. Desde una máquina de operaciones con el entorno de producción (sin
   `.env.development.local`), ejecuta:

   ```sh
   pnpm ops:bootstrap --ops-env-file /ruta/prod.env
   ```

   Con `OWNER_NAME`/`OWNER_EMAIL`/`OWNER_PASSWORD` la primera vez; después
   `pnpm ops:doctor` debe salir `0`.
4. Despliega en Netlify (`netlify deploy --prod --build` o push). El build no
   ejecuta migraciones.
5. Verifica `/`, `/reservar` (monitor externo) y `/api/health` con Bearer
   `OPS_HEALTH_TOKEN`. No monitorices `/dashboard` sin sesión.

### Upgrade

1. Preflight y backup lógico en la máquina de operaciones apuntando a
   `DIRECT_URL` (además de la rama/PITR de Neon):

   ```sh
   pnpm ops:doctor --ops-env-file /ruta/prod.env
   pnpm ops:upgrade --dry-run --ops-env-file /ruta/prod.env
   ```

2. Aplica migraciones expand compatibles y crea backup obligatorio verificado
   (el build lo hace Netlify, por eso `--skip-build` en este paso):

   ```sh
   pnpm ops:upgrade --skip-build --ops-env-file /ruta/prod.env
   ```

   El smoke DB se ejecuta; opcionalmente `--smoke-url` apunta al sitio actual.
3. Despliega el nuevo código en Netlify (deploy de producción o rollback al
   deploy anterior si falla el arranque). Comprueba `/`, `/reservar` y
   `/api/health`; revisa logs de funciones y DLQ.
4. Las migraciones contract destructivas se aplican en una release posterior
   solo cuando el código antiguo ya no está desplegado.

### Rollback

- **App**: usa el rollback de deploys de Netlify a la versión anterior (o
  redepliega el tag anterior) sin tocar `.env`.
- **BD**: si solo hubo migración expand compatible, normalmente basta la app
  anterior; si hay que revertir datos/esquema, restaura desde la rama/PITR de
  Neon o desde el backup lógico siguiendo `ops:restore` en una rama/base nueva,
  aplica migraciones, `privacy-restore --apply` y `db:verify`, valida y cambia
  `DATABASE_URL`/`DIRECT_URL` en ventana autorizada. Nunca borres la rama de
  respaldo hasta validar.
- Sigue las instrucciones `rollback.instructions` que devuelve `ops:upgrade` si
  falló; no ejecutes restores sobre producción sin confirmación explícita.

### Restore y restore drill en Netlify/Neon

- Para PITR: crea una rama de Neon en el punto deseado, valida con la app
  apuntando a esa rama en staging, aplica `prisma migrate deploy`, ejecuta
  `privacy-restore.ts --dry-run`/`--apply` y `db:verify`.
- Para backup lógico: `pnpm ops:restore` contra una base/rama temporal
  (`RESTORE_DATABASE_URL`, `--create-db`, `--yes --confirm <base>`), ejecuta
  privacidad y verificación; mide duración de copia/restore/migraciones (RPO/RTO
  pendientes de staging).

## 5. Runbook Docker/VPS

### Ficheros incluidos

- `Dockerfile` multi-stage (Node 22 + pnpm 12, Prisma, `postgresql-client-16`,
  `openssl` y `ca-certificates` en la etapa base para que Prisma instale
  `schema-engine-debian-openssl-3.0.x`; usuario no root `node`, build estándar
  `pnpm build` + `next start`; no se cambia `output: "standalone"` para no
  afectar Netlify/tests).
- `docker-compose.yml`: PostgreSQL 16 fijado por digest `@sha256:...` (`postgres-data`) + app; únicos volúmenes `postgres-data` (datos) y `backups` (`/backups`); sin volumen de media (los `MediaAsset` siguen en PostgreSQL). La app se publica solo en `127.0.0.1:${APP_PORT:-3000}` para ir detrás de un reverse proxy local. Healthcheck de BD (`pg_isready`) y app (`fetch /`). **B7 resuelto/endurecido:** `no-new-privileges` en ambos servicios, `cap_drop: ALL` en app, `read_only: true` con tmpfs para `/tmp` y `/app/.next/cache`, y `SCHEDULER_SECRET` obligatorio con `SCHEDULER_MODE=external` (valor por defecto). CI fija GitHub Actions por SHA de commit y PostgreSQL por digest.
- `deploy/env.production.example`: plantilla sin secretos reales pero con
  placeholders conocidos (`cambia_*`, `cambia_password`, etc.) que **deben
  sustituirse** antes de ejecutar la CLI; si se dejan, `ops:bootstrap`/`doctor`
  los rechazan (`env_placeholder_secret` / `*_placeholder`).
- `deploy/systemd/booking-core.service`: unidad systemd que levanta Compose.
- `deploy/systemd/booking-core-scheduler.service` + `.timer` + `booking-core-scheduler.sh`: tick de scheduler externo cada 5 minutos (solo con `SCHEDULER_MODE=external`). **B6 resuelto:** la unidad usa `LoadCredential=scheduler-secret:/etc/booking-core/scheduler-secret` (fichero `root:root` `0600`) y ejecuta el script `/opt/booking-core/deploy/systemd/booking-core-scheduler.sh` (`0755`), que lee el secreto de `$CREDENTIALS_DIRECTORY`, valida caracteres base64/url-safe y llama a `curl` con `env -i` y `--config -` por stdin; el secreto no viaja en `argv` ni en el entorno heredado. Endurecimiento systemd: `DynamicUser`, `NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict`, `ProtectHome`, `PrivateDevices`, `RestrictAddressFamilies`, `LockPersonality`, `MemoryDenyWriteExecute`.

### Instalación

1. Copia el repositorio a `/opt/booking-core` y prepara
   `/etc/booking-core/booking-core.env` a partir de
   `deploy/env.production.example` sustituyendo **todos** los placeholders por
   secretos reales (permisos 0600), dominio TLS en el reverse proxy
   (Nginx/Traefik) y `TRUSTED_PROXY_IPS`. `OPS_HEALTH_TOKEN` debe tener >= 24
   caracteres sin placeholder.
2. Construye y levanta:

   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env up -d --build
   ```

3. Instala las unidades systemd (`deploy/systemd/*` en
   `/etc/systemd/system/`), `systemctl daemon-reload && systemctl enable --now
   booking-core.service`. Si `SCHEDULER_MODE=external`, crea
   `/etc/booking-core/scheduler-secret` con el mismo valor que `SCHEDULER_SECRET`
   con propietario `root:root` y permisos `0600`, instala
   `/opt/booking-core/deploy/systemd/booking-core-scheduler.sh` con permisos
   `0755` y habilita `booking-core-scheduler.timer`. Si usas
   `SCHEDULER_MODE=netlify` no en VPS, usa `external` o `none`.
4. Bootstrap y owner (una vez; el contenedor incluye `prisma`/`tsx`):

   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:bootstrap
   # con OWNER_NAME/OWNER_EMAIL/OWNER_PASSWORD añadidos al env solo para esta ejecución
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:doctor
   ```

5. Verifica `/`, `/reservar` y `/api/health` con token.

> **Validación local Docker (2026-12-27, no staging; evidencia histórica del esquema previo con 28 migraciones y alpha.28):** `Dockerfile` con `openssl`/`ca-certificates` para schema-engine OpenSSL 3.0; `pnpm-workspace.yaml` con alpha.28 en `minimumReleaseAgeExclude` y builds opcionales `@parcel/watcher`/`@swc/core` denegados para `pnpm install --frozen-lockfile` sin aprobación interactiva; imagen `booking-core-h5-app` con `postgres:16-bookworm@sha256:13549a9...`; `db` y `app` healthy; `ops:bootstrap` aplicó 28 migraciones y creó owner; `GET /` 200, `/api/health` 404 sin token y 200 con Bearer; `ops:version`/`ops:doctor` 0 errores (3 avisos esperados de entorno de prueba); `ops:backup` generó dump custom de 285.125 bytes + `.sha256` (0600); `ops:restore --dry-run` confirmó plan sin crear base/restaurar y el restore real aplicó `--single-transaction`, migraciones, privacy-restore y `verifyMigrationData` `ok:true`/`issues:[]` (owner 1 y 28 migraciones; BusinessSettings 0 en la BD origen de prueba); contenedores y volúmenes eliminados (`docker compose down -v`). **Bloque A (2026-12-28):** la línea base única sustituye las 28 migraciones; `db:verify` reescrito se ejecutó `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; el restore drill sobre la nueva línea base queda pendiente de validación en staging/local.

### Upgrade

1. Construye/obtén la nueva imagen con tag de versión; guarda el tag anterior
   para rollback.
2. Preflight y backup+migraciones (sin build dentro del paso si ya construiste
   la imagen; `--skip-build`; el smoke DB se ejecuta y `--smoke-url` puede
   comprobar la app aún en marcha):

   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --dry-run --skip-build
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --skip-build --smoke-url http://127.0.0.1:3000
   ```

   El backup queda en el volumen `backups` (`/backups`) con checksum; copia las
   copias cifradas fuera del servidor.
3. Despliega la nueva imagen (`docker compose ... up -d app`) y ejecuta smoke
   HTTP real (`/`, `/reservar`, `/api/health`) y `pnpm ops:health` dentro del
   contenedor. Revisa logs y DLQ.
4. Si falla: vuelve al tag anterior y, si es necesario, restaura el backup en
   ventana autorizada (`ops:restore`, ver abajo).

### Rollback y restore en VPS

- App: `docker compose` con la imagen/tag anterior; conserva `.env` y el volumen
  `backups`.
- Restore aislado (sin tocar la base activa): define `RESTORE_DATABASE_URL`
  apuntando a otra base en el mismo PostgreSQL (o contenedor temporal), crea la
  base si hace falta y ejecuta:

  ```sh
  docker compose --env-file /etc/booking-core/booking-core.env run --rm \
    -e RESTORE_DATABASE_URL="postgresql://.../booking_core_restore" app \
    pnpm ops:restore --file /backups/booking-core-YYYYMMDD-HHMMSS.dump \
      --create-db --yes --confirm booking_core_restore
  ```

- Restore de emergencia sobre la base activa: pausa app/scheduler, confirma
  destino y ejecuta con `--replace-active --yes --confirm <base>` y
  `RESTORE_DATABASE_URL` igual a la base activa; tras el restore reaplica
  privacidad/`db:verify` y reabre tráfico solo si todo está en verde.

### Backups programados y restore drills

- Programa `pnpm ops:backup` (cron/systemd timer) con `BACKUP_ENCRYPTION_KEY` y
  `BACKUP_DIR=/backups`; copia el `.dump.enc` + `.sha256` fuera del servidor
  (offsite) y aplica la retención acordada (inicial 30 días, pendiente de
  validación legal). Para Neon, acompáñalo de PITR/ramas.
- **Restore drill periódico** (mensual o antes de release): valida primero con
  `ops:restore --dry-run` (no crea base ni descifra a disco; verifica checksum si
  existe y cabecera/GCM) y después restaura el último backup en una base aislada
  con `ops:restore`, verifica privacidad/`db:verify`, arranca la app contra esa
  base y anota fecha, tamaño, duración de copia, restore, migraciones y
  validación. Actualiza `backups.restoreDrill`/`rpoMinutes`/`rtoMinutes` en el
  inventario.
- **RPO/RTO**: no hay cifras medidas en staging todavía; no prometas valores.
  Mide en el primer ensayo cronometrado y documenta los resultados. Referencia local (no staging/RPO-RTO definitivo): restore drill local medido con backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms y bases temporales eliminadas; ver [operations-privacy-restore.md](operations-privacy-restore.md) y [quality.md](quality.md).

## 6. Limitaciones conocidas (H6 `BC-OPS-01`)

- No hay DRM, activación ni bloqueo por licencia/mantenimiento; la exportación
  de datos debe seguir disponible aunque el contrato finalice.
- El backup lógico es `pg_dump --format=custom`; el cifrado solo se aplica si
  `BACKUP_ENCRYPTION_KEY` está definido. Un backup sin cifrar debe protegerse en
  tránsito/reposo.
- `listVerified` (pg_restore --list) no equivale a restore probado; solo un
  restore drill en base aislada demuestra recuperación.
- Backups antiguos sin ledger externo no permiten reconstruir anonimizaciones ni
  redacciones de auditoría; la reaplicación de `AuditRedaction` es manual (ver
  [operations-privacy-restore.md](operations-privacy-restore.md)).
- Retención de backups/ledger y RPO/RTO pendientes de validación legal y ensayo
  en staging.
- `--skip-build`, `--skip-migrate`, `--skip-verify` y
  `--skip-privacy-reapply` son escotillas de diagnóstico/operación y deben
  justificarse; el flujo por defecto no las usa.
- `--dry-run` de restore no prueba la restauración real: no crea la base, no
  conecta a PostgreSQL ni descifra a disco; valida archivo/checksum/cifrado/
  herramientas/plan. Un `.sha256` ausente se avisa (`backup_checksum_missing`),
  no se considera verificado; mismatch/malformado abortan.
- `OPS_HEALTH_TOKEN` corto (<24) es aviso; los placeholders conocidos son error
  y bloquean bootstrap (el endpoint `/api/health` siempre responde 404
  fail-closed sin token válido).
- **Residuales H6 resueltos:** B3 (`--single-transaction` + alineación cliente/servidor), B6 (`LoadCredential` + `env -i curl --config -` sin secreto en argv), B7 (Actions por SHA, Postgres por digest, Compose con `no-new-privileges`/`cap_drop`/`read_only`/tmpfs y `SCHEDULER_SECRET` obligatorio con external), B9 (`onRequestError` con `log-redaction`), M8 (`DEMO_ALLOWED_DB_NAMES` exacto junto a `DEMO_ALLOWED_DB_HOSTS`).
- **Docker real validado localmente con Docker+PostgreSQL 16 (no staging)** (detalle en la validación local de la sección 5). **Pendientes externos:** staging real Netlify/Neon/VPS productivo (ensayos de instalación/upgrade/rollback/restore), RPO/RTO medidos en staging (la cifra local de restore drill no equivale a staging), proveedor SMTP externo real (el test local con servidor TCP efímero no lo sustituye) y autenticador físico real; H5 implementado y verificado (E2E `h5.spec.ts` 5/5; E2E Norte 48/1 skipped y Centro 17/1 skipped; builds Norte/Centro exit 0; `BC-A11Y-01` con límite explícito de lector de pantalla/WebKit host), H7 independiente iniciado y H7 completo pendiente con reunión con Alex pendiente. Dashild `0.1.0-beta.1` integrado (2026-12-28; `panel-a11y.tsx` retirado; `panel-a11y.css` solo `:focus-visible`/CalendarKit). La imagen Docker usa build estándar + `next start` (no standalone) para no romper Netlify ni las pruebas actuales; incluye `node_modules` para permitir `ops:*`/Prisma dentro del contenedor.
