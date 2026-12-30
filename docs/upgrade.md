# Actualización, rollback y portabilidad / Upgrade, Rollback and Portability

> **Actualización 2026-12-28 (auditoría 1.1 y ejecución del bloque A):** documento histórico del estado previo; **H1–H6 no se declaran cerrados**. **No es obligatorio migrar ni preservar datos desde `v0.1.0`** (demo histórica; tag intacto). El esquema definitivo de 1.0 es la **línea base única limpia** `prisma/migrations/20261228120000_bookingcore_1_0_baseline` (28 migraciones históricas eliminadas; sin columnas/triggers legacy). La reinstalación limpia está autorizada; se mantienen como obligatorios backup/restore, rollback, instalación limpia y actualizaciones futuras desde 1.0. **Paquetes de negocio `formatVersion: 1` y bases previas a 1.0 no son compatibles:** `business-export`/`privacy-export` v2 rechazan paquetes v1. Ver [TODO.md](../TODO.md) y [roadmap.md](roadmap.md).

**Idioma / Language:** [Español](#español) · [English](#english)

> **Estado:** documentación H6/H5 `BC-DOC-01` para `1.0.0-dev.1` en desarrollo (pre-release; sin tag ni release publicada). Los comandos `ops:*` existen y tienen pruebas unitarias/integradas sobre PostgreSQL local aislado (**evidencia histórica 2026-12-27 con Dashild `0.1.0-alpha.28`:** unit 245/245, integración **134/134 en una sola pasada** `/tmp/a28-integration.log`, builds Norte/Centro exit 0) y un restore drill local de referencia (backup interno 1,986 s / pared 2,852 s, restore pared 11,272 s, `db:verify` 845 ms; medida local, no staging ni RPO/RTO definitivos). **Docker real validado localmente con Docker+PostgreSQL 16 (no staging, esquema previo):** bootstrap con 28 migraciones + owner, healthchecks, backup custom + `.sha256` y restore real con `--single-transaction`/migraciones/privacy-restore/verify OK; contenedores/volúmenes eliminados. **No se ha ejecutado todavía un upgrade/rollback real en staging Netlify/Neon/VPS productivo** (`BC-OPS-01`/`BC-TEST-01` pendientes). RPO/RTO de staging no medidos. **Estado bloque A (rama `feature/block-a-model-unique`, 2026-12-28, integrada en `develop`):** modelo único y línea base limpia implementados; `db:verify` reescrito ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing`; restore adaptado fail-closed con alineación de versión PG; portabilidad v2. Evidencia ejecutada: typecheck OK, lint 0 errores (1 warning preexistente `.opencode/plugins/graphify.js`), integración **143/143** en una pasada con PG16 alineado, `dashild doctor` 0/0 en 6 recursos, `release:verify` OK; revisión final independiente de Sergio **apto sin bloqueantes P0 ni regresiones**, con P1-1 y P2-1…P2-4 corregidos con pruebas de regresión. unit **256/256** y builds Norte/Centro **exit 0**. **E2E real ejecutado:** 51 passed, 2 skipped demo, 0 failed (`/tmp/e2e-final-rc1.log`). **Pendientes del bloque A:** staging y revisión legal/licencias; Dashild `0.1.0` estable se integró el 2026-12-29. H5 implementado y verificado históricamente; `BC-A11Y-01` con límite explícito (lector de pantalla/WebKit host). Dashild `0.1.0-beta.1` fue integrado históricamente; la versión vigente es `0.1.0` estable. Bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente; reunión con Alex pendiente. No edites core ni plantillas en una instalación: las personalizaciones deben vivir en BD/configuración.

## Español

### 1. Principios

- **Nunca edites el código core ni la plantilla** en una instalación. Las personalizaciones de negocio viven en la base de datos (`BusinessSettings`, copy/tema permitidos, `MediaAsset`, catálogo, personal, recursos, horarios, políticas, campos personalizados, plantillas de notificación, etc.) y en la configuración de entorno (`.env`/secretos). El despliegue sustituye el código de la release.
- **Backup obligatorio antes de migrar/desplegar.** `pnpm ops:upgrade` crea y verifica un `pg_dump --format=custom` antes de aplicar migraciones; no existe flag para omitirlo. Añade además la salvaguarda del proveedor (rama/PITR en Neon) y copia offsite cifrada en VPS.
- **Línea base única y actualizaciones futuras:** la 1.0 parte de una línea base limpia (`20261228120000_bookingcore_1_0_baseline`); **no existe upgrade soportado desde `v0.1.0` ni desde el esquema pre-1.0**. En una instalación nueva se aplica la línea base y `pnpm db:verify`; desde 1.0, las actualizaciones se harán con migraciones controladas y backup obligatorio. `verificar` con `pnpm db:verify`.
- **Paquetes v1/pre-1.0 no compatibles:** el formato de portabilidad vigente es **v2**; la importación rechaza `formatVersion: 1` y referencias legacy (`StaffServiceLegacyLink`, `_ServiceToStaff`). No importes paquetes generados antes del modelo único en una base 1.0.
- **Rollback planificado:** `ops:upgrade` no hace rollback automático; si falla, devuelve `rollback.instructions` con la ruta del backup, el comando `ops:restore` y la necesidad de desplegar la versión anterior. El rollback de aplicación es siempre la primera opción; el restore de BD es el último recurso y se valida en base aislada.
- **Sin DRM:** ni la actualización ni la falta de mantenimiento/licencia bloquean la instalación, el acceso a datos ni la exportación. La exportación/importación de negocio está siempre disponible (ver sección 6).

### 2. Antes de actualizar (preflight y backup)

1. **Lee las release notes:** [CHANGELOG.md](../CHANGELOG.md), este documento y los cambios de seguridad de Dashild/Upstram aplicables (`docs/upstream-feedback.md`). Confirma la versión destino (`package.json`/`dashild.json`) y si hay migraciones nuevas en `prisma/migrations`. **Estado bloque A:** la línea base `20261228120000_bookingcore_1_0_baseline` es el origen del historial; existen migraciones posteriores en `prisma/migrations/`; las referencias históricas a migraciones H5 (`20261227110000_h5_dashboard_preferences`, `20261227110100_h5_report_permissions`) están consolidadas en ella. La instalación limpia es el único camino autorizado; no hay upgrade desde `v0.1.0`. `ops:upgrade` sigue siendo el procedimiento para futuras revisiones una vez fijado 1.0.
2. **Preflight sin escribir:**
   ```sh
   pnpm ops:doctor --ops-env-file /ruta/prod.env
   pnpm ops:upgrade --dry-run --ops-env-file /ruta/prod.env
   pnpm ops:version --ops-env-file /ruta/prod.env
   ```
   El preflight comprueba Node, variables críticas, placeholders conocidos (`cambia_*`, `REPLACE_ME`, `changeme`) y `OPS_HEALTH_TOKEN` (>= 24 caracteres; corto = aviso, placeholder = error), `pg_dump`/`pg_restore`, herramienta de build (salvo `--skip-build`), conectividad PostgreSQL, `btree_gist`, estado de migraciones, owner (aviso si falta), plantilla y permisos de escritura en `BACKUP_DIR`. Si hay errores no se ejecuta ningún paso. `--dry-run` devuelve el plan (`backup`, `migrate`, `build`, `smoke`) sin crear backup ni migrar.
3. **Backup explícito adicional (recomendado incluso antes del upgrade):**
   ```sh
   pnpm ops:backup --ops-env-file /ruta/prod.env
   ```
   - Salida por defecto en `BACKUP_DIR` (o `--backup-dir`/`--file`); `--stdout` escribe el dump por stdout y el resumen JSON por stderr.
   - Genera `*.sha256`; si `BACKUP_ENCRYPTION_KEY` (>=16) está definida cifra AES-256-GCM (`BCBK1`, `.enc`) y elimina el texto plano temporal; en backups cifrados el `.sha256` se calcula sobre el archivo cifrado final.
   - `listVerified: true` solo significa que `pg_restore --list` pudo leer el archivo; la salida declara siempre `restoreTested: false`. Un restore drill en base aislada es la única prueba real de recuperación.
   - En **Neon**: crea una rama de respaldo en la producción/PITR antes de migrar y no la borres hasta validar. En **VPS**: conserva el volumen `backups` y copia `.dump[.enc]` + `.sha256` fuera del servidor.
4. **Ventana de mantenimiento** si se va a restaurar o si el cambio es de riesgo alto: pausa tráfico/scheduler/workers y avisa. Los backups no incluyen proveedores externos (Resend/SMTP, logs de Netlify/Neon); las exportaciones temporales caducan por TTL.

### 3. Procedimiento de actualización

#### 3.1 Netlify

1. Desde una máquina de operaciones con el entorno de producción (sin `.env.development.local`), aplica migraciones expand y backup obligatorio **antes** de desplegar el nuevo código; el build lo hace Netlify, por eso se usa `--skip-build`:
   ```sh
   pnpm ops:upgrade --skip-build --ops-env-file /ruta/prod.env
   ```
   El smoke de BD (`db:verify`) se ejecuta; opcionalmente `--smoke-url https://reservadominio/api...` (base del sitio) comprueba `/`, `/reservar` y `/api/health` si hay `OPS_HEALTH_TOKEN` (si no se indica URL, el smoke HTTP se omite con aviso `smoke_http_skipped`).
2. Despliega el nuevo código en Netlify (push o `netlify deploy --prod --build`). El build de Netlify **no** ejecuta migraciones. Si el arranque falla, haz rollback de deploy en Netlify al deploy anterior (no toca `.env`).
3. Verifica:
   - `GET /`, `GET /reservar` (y login/reserva de prueba en staging/ventana controlada).
   - `GET /api/health` con Bearer `OPS_HEALTH_TOKEN`; `pnpm ops:health --strict`.
   - Logs de funciones Netlify, outbox/DLQ y última ejecución del scheduler.
4. Las migraciones **contract** destructivas se aplican en una release posterior, solo cuando el código antiguo ya no está desplegado.

#### 3.2 Docker/VPS

1. Construye/obtén la nueva imagen con tag de versión y **guarda el tag anterior** para rollback. No borres la imagen antigua hasta validar.
2. Aplica preflight, backup y migraciones sin build dentro del paso (la imagen ya está construida):
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --dry-run --skip-build
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --skip-build --smoke-url http://127.0.0.1:3000
   ```
   El backup queda en el volumen `backups` (`/backups`) con checksum; copia las copias cifradas offsite.
3. Despliega la nueva imagen (`docker compose ... up -d app`) y ejecuta:
   - `pnpm ops:health --strict` dentro del contenedor.
   - Smoke HTTP real: `/`, `/reservar`, `/api/health` con token.
   - Comprobación de logs (`docker compose logs`), outbox/DLQ, scheduler (`SCHEDULER_MODE=external` con el timer activo) y restaurar/verificar que el scheduler no quedó duplicado.
4. Si falla, vuelve al tag anterior (sección 4).

### 4. Rollback

#### 4.1 Aplicación primero

- **Netlify:** usa el rollback de deploys de Netlify a la versión anterior o redepliega el tag anterior; no toca `.env`.
- **VPS/Docker:** levanta la imagen/tag anterior conservando `.env` y el volumen `backups`.
- Si solo se aplicaron migraciones **expand** compatibles, normalmente basta con volver a la app anterior; no restaures datos sin necesidad.

#### 4.2 Restore de base de datos (si es imprescindible)

Sigue las instrucciones `rollback.instructions` que devuelve `ops:upgrade` si falló. Nunca restaures sobre producción sin ventana de mantenimiento, tráfico y scheduler/workers pausados y confirmación explícita.

1. **Restore aislado y validación previa:**
   ```sh
   pnpm ops:restore --file /ruta/backup.dump --dry-run
   RESTORE_DATABASE_URL="postgresql://usuario:clave@host:5432/booking_core_restore" \
     pnpm ops:restore --file /ruta/backup.dump \
       --create-db --yes --confirm booking_core_restore
   ```
   - El destino se indica siempre con `RESTORE_DATABASE_URL` o `--target-url`; nunca se usa `DATABASE_URL` implícitamente.
   - Exige `--yes` **y** `--confirm <nombre-base>` (o `OPS_CONFIRM=<nombre-base>`). Rechaza bases de sistema y, si el destino coincide con `DATABASE_URL` **o** `DIRECT_URL` (host/puerto/base), exige `--replace-active` en ventana autorizada.
   - Si existe `<backup>.sha256` se verifica antes de descifrar/restaurar: un hash incorrecto o archivo malformado aborta; si falta se avisa `backup_checksum_missing`. En backups cifrados el checksum se calcula sobre el archivo cifrado y la autenticación GCM valida la clave (clave incorrecta falla).
   - `--dry-run` **no crea la base destino** (`--create-db` no se ejecuta), no conecta a PostgreSQL ni descifra a disco: valida archivo, checksum, cabecera/GCM si está cifrado, herramientas y destino, y devuelve plan/avisos (los errores de confirmación se muestran como avisos; URL inválida/base reservada son errores). Solo en ejecución real se ejecuta `ensureTargetDatabase`/`CREATE DATABASE` y, si está cifrado, el descifrado a un temporal que se elimina al terminar.
   - Flujo real: `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` (B3 resuelto: rollback completo si falla cualquier objeto; sin restauración paralela) → `prisma migrate deploy` si el backup es anterior al código → `scripts/privacy-restore.ts --apply` (reaplica anonimizaciones, revoca tokens y audita sin PII; omitible solo excepcionalmente con `--skip-privacy-reapply`) → `verifyMigrationData` (`db:verify`). **Matiz de versión (fail-closed, bloque A):** alinea `pg_restore` con el servidor (p. ej. `postgresql-client-16` para PostgreSQL 16); `ops:restore` falla cerrado si la versión mayor difiere (`pg_client_server_mismatch`) o no se puede parsear (`pg_version_check_failed`). Un dump de `pg_dump` 18 con `SET transaction_timeout` contra PG16 no se puede restaurar con `--single-transaction` aunque el error sea no fatal sin la opción. El `--dry-run` incluye `--single-transaction` en el plan. `verifyMigrationData` (`db:verify`) aplica las comprobaciones del modelo único del bloque A.
   - Tolerancia estricta de `pg_restore`: solo se aceptan el error exacto `transaction_timeout` y la forma acotada `pg_restore: error: [could not execute query: ERROR: ]<objeto> "..." does not exist, skipping`; cualquier otro error (o una frase benigna dentro de un error más largo) aborta, incluso con status 0.
   - Timeouts: probe de `pg_dump`/`pg_restore` 5 s, `pg_dump` 30 min (`PG_DUMP_TIMEOUT_MS` es constante de código, no variable de entorno), `pg_restore --list` 60 s y `pg_restore` de restore 30 min internos.
2. **Restore de emergencia sobre la base activa:** mismo comando con `RESTORE_DATABASE_URL` igual a la base activa, `--replace-active --yes --confirm <base>`, tras pausar app/scheduler y confirmar. Después reaplica privacidad/`db:verify`, arranca smoke y reabre tráfico solo si todo está en verde.
3. **Neon:** opción preferente PITR/rama en el punto deseado, validar la app en staging contra la rama, aplicar `prisma migrate deploy`, `privacy-restore.ts --dry-run`/`--apply` y `db:verify`; cambiar `DATABASE_URL`/`DIRECT_URL` en ventana autorizada. No borres la rama de respaldo hasta validar.
4. **Privacidad tras restore:** un backup anterior a anonimizaciones/redacciones no contiene el ledger posterior; conserva/reconcilia el ledger externo y sigue [operations-privacy-restore.md](operations-privacy-restore.md). La reaplicación de `AuditRedaction` y la reconciliación de tokens revocados son manuales; no abras tráfico hasta verificar que no quedan PII residuales.
5. **Métricas:** anota fecha, tamaño, duración de copia/restore/migraciones y resultado en el inventario (`backups.restoreDrill`); hasta medir en staging, deja `rpoMinutes`/`rtoMinutes` en `null` y no prometas cifras.

### 5. Preservación de personalizaciones y plantillas

- **Se preservan:** `.env`/secretos, la base de datos PostgreSQL (datos, configuración, `MediaAsset`), campos personalizados, consentimientos, plantillas de notificación configurables, catálogo/personal/recursos/horarios/políticas, archivos subidos por el negocio y la selección `BusinessSettings.templateSlug`. La actualización sustituye el código de la release y ejecuta migraciones sin borrar esos datos.
- **No se preservan si editaste archivos del repo:** si modificaste `src/` o una plantilla en la instalación, el despliegue puede sobrescribirlo y el upgrade no está soportado en ese estado. Mueve la personalización a configuración/BD o coordina una extensión aprobada.
- **Plantillas:** una release actualiza el código y los assets base de la plantilla; los assets personalizados del negocio deben estar en `MediaAsset`/configuración, no sobrescribiendo `public/`. Un cambio de plantilla en una instalación existente no es automático: requiere operación/migración explícita sobre `BusinessSettings.templateSlug`, coordinada con el seed/migración correspondiente (ver [installation.md](installation.md#6-selección-de-plantilla)).
- **Dashild:** BookingCore no modifica Dashild ni crea forks; los cambios de seguridad de Dashild llegan por su versión (`dashild.json`) y deben revisarse en las release notes antes de actualizar. **Actualización a `0.1.0-rc.1` (release candidate en canal `rc`, sin cambios de contrato público ni migraciones; incluye correcciones de accesibilidad A6/A7/A9/A10/A12/A13 y tooling de release):** fijar el destino con `pnpm dashild upgrade --to 0.1.0-rc.1` (el canal `latest` ya apunta a `0.1.0` estable); añadir/confirmar en `pnpm-workspace.yaml` los overrides de dependencias Prisma del scaffolder (`effect: ^3.22.6`, `mysql2: >=3.27.0`; `shadcn` en `^4.24.1`), regenerar el lockfile con `pnpm install`, ejecutar `pnpm prisma generate`, `pnpm dashild doctor`, `pnpm audit --audit-level high`, typecheck, pruebas y build. Para `0.1.0` estable se exigirá el mismo procedimiento con la versión publicada en canal estable y autorización de Daljomar.

### Portabilidad: exportación e importación

La portabilidad está disponible **aunque no haya licencia o mantenimiento activos** y no incluye secretos, cuentas de autenticación ni tokens. Sirve para backup lógico de negocio, auditoría, migración a otra instalación o copia antes de un cambio.

```sh
# Exportar: --out debe ser un directorio nuevo o vacío
pnpm business:export --out /ruta/paquete-negocio [--actor <userId>]

# Importar: validar sin escribir
pnpm business:import --in /ruta/paquete-negocio --dry-run

# Importar en base vacía (confirmación obligatoria)
pnpm business:import --in /ruta/paquete-negocio --yes
# o con OPS_CONFIRM=1 / true / yes

# Importar reemplazando datos de negocio de una base con datos (transaccional)
pnpm business:import --in /ruta/paquete-negocio --replace --yes
```

- **Formato (`formatVersion: 2`, bloque A):** `manifest.json` (versión de app/plantilla, timestamp, checksum por entidad, manifiesto de media, entidades excluidas), `entities/<Entidad>.ndjson` (una fila JSON canónica por línea, fechas ISO UTC y `YYYY-MM-DD` para `@db.Date`), `media/<id>.bin` (bytes de `MediaAsset`; nunca base64 en NDJSON). **La importación rechaza `formatVersion: 1` y referencias legacy (`StaffServiceLegacyLink`, `_ServiceToStaff`)** y valida semánticamente las invariantes del modelo único antes de escribir. La exportación de privacidad (`privacy-export`) también es **v2**.
- **Permisos y límites (el paquete contiene PII):** la exportación crea directorios `0700` y ficheros `0600` (respetando umask); **no cifra** el contenido, así que protege el directorio/transporte con cifrado externo. La importación aplica límites duros de `BUSINESS_IMPORT_LIMITS`: manifiesto <= **5 MiB**, NDJSON por entidad <= **200 MiB**, línea <= **2 MiB**, <= **500.000 registros por entidad**, media total <= **1 GiB**, media por fichero <= **2 MiB** y <= **10.000 elementos**. El tamaño se comprueba antes de leer si el reader expone `stat` y se revalida en memoria; si se supera cualquier límite se rechaza el paquete **sin escribir** (sin importación parcial).
- **Incluye:** configuración de negocio, catálogo (servicios, categorías, variantes, packs, `StaffService`/variantes), personal, recursos/grupos/requisitos, horarios/reglas/temporadas/excepciones/ausencias/bloqueos/cierres, reservas/items/eventos/allocations/envelopes/gaps con snapshots, sesiones grupales/inscripciones/plazas, series, lista de espera, clientes/contactos primarios/consentimientos/preferencias/campos personalizados, plantillas de notificación/recordatorios, etc. según el registro `BUSINESS_EXPORT_ENTITIES`.
- **Excluye:** cuentas y seguridad (`User`, `Account`, sesiones, tokens, passkeys, recovery codes, `Role*`, `UserPermission`), outbox/notificaciones internas, rate limits, **`Hold`** (exclusión documentada en el bloque A), idempotencia, ledger de privacidad/auditoría (`AuditEvent`/`AuditRedaction`/`PrivacyRequest*`/`AnonymizationRecord`), CSV staging/tokens y campos prohibidos (tokens, secretos, hashes, `*UserId`/`*ById`). Las cuentas web (`Customer`/`Staff` sin `userId`) se recrean o invitan después en la instalación destino.
- **Seguridad y auditoría:** la exportación exige actor con permiso `settings.manage` o `system` de operación (CLI) y audita `business.exported` con conteos/checksums sin PII; la importación valida manifiesto, versión, checksums, conteos, secretos/campos prohibidos, referencias e invariantes semánticas antes de escribir, ejecuta todo en una transacción y audita `business.imported`. Un error revierte todo.
- **Limitaciones:** no transporta auth, sesiones, ledger de auditoría/privacidad, holds ni notificaciones ya enviadas; no sustituye un `pg_dump` completo de la instalación; los IDs originales se conservan, pero las relaciones con usuarios que no viajan quedan sin `userId`. No hay ruta HTTP pública de exportación en esta tarea. **Incompatibilidad:** los paquetes v1 o de base pre-1.0 no son importables; en una instalación 1.0 se deben generar paquetes v2 nuevos.

### 6. Límites conocidos y próximos pasos

- **Docker real validado localmente con Docker+PostgreSQL 16 (no staging)**; sin ensayo real de upgrade/rollback en staging Netlify/Neon/VPS productivo; sin RPO/RTO de staging medidos (`BC-OPS-01`/`BC-TEST-01`).
- `ops:upgrade` no automatiza rollback tras fallo: devuelve instrucciones y no borra datos.
- Los backups antiguos sin ledger externo no permiten reconstruir anonimizaciones/redacciones; la reaplicación de `AuditRedaction` es manual.
- Retención de backups/ledger y RPO/RTO pendientes de validación legal y ensayo en staging.
- El manifiesto automático de checksums de archivos de release para el upgrade queda ligado a los gates de release H7 (`BC-REL-01`); no se afirma que exista.
- H5 implementado y verificado (`BC-CAL-01`/`BC-DASH-01`/`BC-REP-01`; E2E `h5.spec.ts` 5/5; E2E Norte 48/1 skipped y Centro 17/1 skipped — evidencia histórica alpha.28; builds Norte/Centro exit 0; `BC-A11Y-01` con límite explícito de lector de pantalla/WebKit host); bloque `BC-CIERRE-A` implementado, verificado en integración (143/143, `db:verify`/`release:verify`/doctor) y revisado por Sergio (apto sin bloqueantes P0 ni regresiones; P1-1 y P2-1…P2-4 corregidos con pruebas de regresión), con E2E real ejecutado (51 passed, 2 skipped demo, 0 failed); bloques `BC-CIERRE-B…E` en ejecución; H7 independiente iniciado y H7 completo pendiente; reunión con Alex pendiente.
- Dashild `0.1.0` estable integrado (`pnpm dashild upgrade --to 0.1.0`, canal `latest`, tag `v0.1.0` sobre `812e249`, auditada por Álex; funcionalmente idéntico a RC.3, sin cambios de API pública, esquema ni migraciones; `dashild doctor` 0/0 y `diagnostics: []` en 6 recursos; overrides mantenidos, lockfile actualizado y `pnpm audit --audit-level high` limpio; sin parches locales). **Cierre de la dependencia Dashild estable para BookingCore 1.0: cumplido el 2026-12-29**; restan otros gates H7/staging/legal/aprobación comercial. Historial: `0.1.0-rc.3` integrado (puerta de hidratación nativa en formularios Dashild y plantillas auth generadas, extendida a los formularios propios de autenticación).
- Dashild `0.1.0-rc.3` integrado (`pnpm dashild upgrade --to 0.1.0-rc.3`; release candidate publicada en canal `rc`, tag `v0.1.0-rc.3` sobre `17680c2`, auditada por Álex; sin cambios de contrato público ni migraciones respecto a RC.2; añade puerta de hidratación nativa en `ResourceForm`, `PageForm`, `ActionForm`, `RelationEditor` y plantillas auth generadas, con estado accesible y `method="post"`; BookingCore aplica la misma puerta a sus formularios propios de autenticación y amplía i18n `auth.form`; overrides mantenidos, lockfile actualizado y `pnpm audit --audit-level high` limpio; `dashild doctor` 0/0 en 6 recursos). Historial: Dashild `0.1.0-rc.2` integrado (`pnpm dashild upgrade --to 0.1.0-rc.2`; diagnóstico `Project:`/`diagnostics` de overrides Prisma 7, toolchain de docs Astro 7 y release tooling).
- Dashild `0.1.0-rc.2` integrado (`pnpm dashild upgrade --to 0.1.0-rc.2`; última release candidate prevista antes de `0.1.0` estable, publicada en canal `rc` y auditada por Álex; sin cambios funcionales, de contrato ni migraciones respecto a RC.1; añade diagnóstico `Project:`/`diagnostics` de overrides Prisma 7 en `dashild doctor` —`diagnostics: []` y 0 avisos con `effect@^3.22.6`/`mysql2@^3.27.0`—, toolchain de docs Astro 7 y release tooling; overrides `effect`/`mysql2`/`shadcn` mantenidos, lockfile actualizado y `pnpm audit --audit-level high` limpio; sin parches locales). Historial: Dashild `0.1.0-rc.1` integrado (`pnpm dashild upgrade --to 0.1.0-rc.1`; release candidate en canal `rc`, contratos públicos congelados y sin migraciones; incluye correcciones de accesibilidad admin A6/A7/A9/A10/A12/A13 y tooling de release RC/estable; BookingCore sincroniza los tokens de panel `--border`/`--input`/`--ring`/`--sidebar-*`/`--chart-1..5` y `outline-ring` de `globals.css` con la base de RC.1; `dashild doctor` 0/0 en 6 recursos; overrides `effect: ^3.22.6`, `mysql2: >=3.27.0` y `shadcn: ^4.24.1`, lockfile actualizado y `pnpm audit --audit-level high` limpio; `ThemeScript` endurecido, correcciones Prisma 7 en `relationEditor`/`relationMutation` y accesibilidad A1–A5). Historial: `0.1.0-alpha.29` corrigió la regresión de tipos de alpha.28 y el `tar` vulnerable de `create-dashild`, añadió `dashild skill install` y la skill oficial en `.claude`/`.opencode`; #25–#28 cerrados e integrados; `jsonFieldWidgetPreferences`/`WidgetPreferencesSaveResult`/`PageDefinition<TUser>`; `panel-a11y.tsx` retirado y `panel-a11y.css` solo `:focus-visible`/CalendarKit. Evidencia bloque A tras beta.1/step-up: integración 143/143 en una pasada con PG16 alineado, `db:verify`/`release:verify`/typecheck/lint/doctor verdes; unit **256/256** y builds Norte/Centro **exit 0**; E2E real ejecutado (51 passed, 2 skipped demo, 0 failed).
- **Restore/instalación limpia sobre el esquema definitivo (bloque A 2026-12-28):** línea base única `20261228120000_bookingcore_1_0_baseline` implementada, `db:verify` reescrito ejecutado `ok:true`/`issues:[]`/`warnings:[]` sobre `booking_core_testing` y restore adaptado fail-closed con alineación de versión PG; integración **143/143** en una pasada con PG16 alineado; reinstalación limpia autorizada (sin upgrade desde `v0.1.0`); revisión final de Sergio **apto sin bloqueantes P0 ni regresiones** (P1-1 y P2-1…P2-4 corregidos con pruebas de regresión). **Pendientes:** validación de instalación limpia/restore/rollback sobre la línea base en staging; las validaciones de restore/Docker anteriores son históricas (`b98ba35`/`d8d7fa4`, alpha.28, esquema previo) y de referencia local, no de staging.
- Licencias/assets: revisión legal/DJ, `LICENSE` definitivo y confirmación formal de autoría/cesión de assets propios pendientes (`BC-LIC-01`); imágenes Norte ya propias sin stock Unsplash en el repo; ver [commercial-policy.md](commercial-policy.md).

---

## English

### 1. Principles

- **Never edit core code or the template** in an installation. Business customisations live in the database (`BusinessSettings`, allowed theme/copy, `MediaAsset`, catalogue, staff, resources, schedules, policies, custom fields, notification templates, etc.) and in environment configuration (`.env`/secrets). Deployment replaces release code.
- **Mandatory backup before migrating/deploying.** `pnpm ops:upgrade` creates and verifies a `pg_dump --format=custom` before applying migrations; there is no flag to skip it. Also keep the provider safeguard (Neon branch/PITR) and encrypted offsite copies on VPS.
- **Single clean baseline and future updates:** 1.0 starts from the clean baseline (`20261228120000_bookingcore_1_0_baseline`); **no supported upgrade from `v0.1.0` or the pre-1.0 schema exists**. A new installation applies the baseline and runs `pnpm db:verify`; from 1.0 onwards, updates use controlled migrations with a mandatory backup. Verify with `pnpm db:verify`.
- **v1/pre-1.0 packages incompatible:** current portability format is **v2**; import rejects `formatVersion: 1` and legacy references (`StaffServiceLegacyLink`, `_ServiceToStaff`). Do not import packages generated before the single model into a 1.0 database.
- **Planned rollback:** `ops:upgrade` does not roll back automatically; on failure it returns `rollback.instructions` with the backup path, the `ops:restore` command and the need to deploy the previous version. App rollback is always first; DB restore is a last resort and must be validated on an isolated database.
- **No DRM:** neither upgrades nor expiry of maintenance/licence block the installation, data access or export. Business export/import is always available (section 6).

### 2. Before upgrading (preflight and backup)

1. **Read release notes:** [CHANGELOG.md](../CHANGELOG.md), this guide and applicable Dashild/upstream security changes (`docs/upstream-feedback.md`). Confirm target version (`package.json`/`dashild.json`) and whether there are new migrations in `prisma/migrations`. **Block A status:** the baseline `20261228120000_bookingcore_1_0_baseline` starts the history; later migrations exist in `prisma/migrations/`; historical H5 migrations (`20261227110000_h5_dashboard_preferences`, `20261227110100_h5_report_permissions`) are consolidated into it. Clean install is the only authorised path; there is no upgrade from `v0.1.0`. `ops:upgrade` remains the procedure for future revisions once 1.0 is fixed.
2. **Read-only preflight:**
   ```sh
   pnpm ops:doctor --ops-env-file /path/to/prod.env
   pnpm ops:upgrade --dry-run --ops-env-file /path/to/prod.env
   pnpm ops:version --ops-env-file /path/to/prod.env
   ```
   Preflight checks Node, critical variables, known placeholders (`cambia_*`, `REPLACE_ME`, `changeme`) and `OPS_HEALTH_TOKEN` (>= 24 characters; short = warning, placeholder = error), `pg_dump`/`pg_restore`, build tool (unless `--skip-build`), PostgreSQL connectivity, `btree_gist`, migration state, owner (warning if missing), template and `BACKUP_DIR` write permissions. On preflight errors no step runs. `--dry-run` returns the plan (`backup`, `migrate`, `build`, `smoke`) without creating a backup or migrating.
3. **Additional explicit backup (recommended even before upgrade):**
   ```sh
   pnpm ops:backup --ops-env-file /path/to/prod.env
   ```
   - Default output in `BACKUP_DIR` (or `--backup-dir`/`--file`); `--stdout` writes the dump to stdout and JSON summary to stderr.
   - Produces `*.sha256`; if `BACKUP_ENCRYPTION_KEY` (>=16) is set it encrypts with AES-256-GCM (`BCBK1`, `.enc`) and deletes the temporary plaintext; for encrypted backups the `.sha256` is computed over the final encrypted file.
   - `listVerified: true` only means `pg_restore --list` could read the file; output always declares `restoreTested: false`. A restore drill on an isolated database is the only real recovery proof.
   - **Neon:** create a backup branch/PITR before migrating and keep it until validated. **VPS:** keep the `backups` volume and copy `.dump[.enc]` + `.sha256` offsite.
4. **Maintenance window** if restoring or for high-risk changes: pause traffic/scheduler/workers and notify. Backups do not include external providers (Resend/SMTP, Netlify/Neon logs); temporary exports expire by TTL.

### 3. Upgrade procedure

#### 3.1 Netlify

1. From an operations machine with production env (no `.env.development.local`), apply expand migrations and mandatory backup **before** deploying new code; Netlify runs the build, so use `--skip-build`:
   ```sh
   pnpm ops:upgrade --skip-build --ops-env-file /path/to/prod.env
   ```
   DB smoke (`db:verify`) runs; optionally `--smoke-url` (site base URL) checks `/`, `/reservar` and `/api/health` with `OPS_HEALTH_TOKEN` (without URL, HTTP smoke is skipped with `smoke_http_skipped` warning).
2. Deploy new code on Netlify (push or `netlify deploy --prod --build`). Netlify build **does not** run migrations. If startup fails, roll back the Netlify deploy to the previous one (`.env` untouched).
3. Verify:
   - `GET /`, `GET /reservar` (and a test login/booking in staging or a controlled window).
   - `GET /api/health` with Bearer `OPS_HEALTH_TOKEN`; `pnpm ops:health --strict`.
   - Netlify function logs, outbox/DLQ and latest scheduler run.
4. Destructive **contract** migrations go in a later release, only after old code is no longer deployed.

#### 3.2 Docker/VPS

1. Build/obtain the new versioned image and **keep the previous tag** for rollback. Do not delete the old image until validated.
2. Run preflight, backup and migrations without build inside the step (image already built):
   ```sh
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --dry-run --skip-build
   docker compose --env-file /etc/booking-core/booking-core.env run --rm app \
     pnpm ops:upgrade --skip-build --smoke-url http://127.0.0.1:3000
   ```
   Backup lands in the `backups` volume (`/backups`) with checksum; copy encrypted copies offsite.
3. Deploy the new image (`docker compose ... up -d app`) and run:
   - `pnpm ops:health --strict` inside the container.
   - Real HTTP smoke: `/`, `/reservar`, `/api/health` with token.
   - Logs (`docker compose logs`), outbox/DLQ, scheduler (`SCHEDULER_MODE=external` with timer active) and confirm no duplicate scheduler.
4. On failure, return to the previous tag (section 4).

### 4. Rollback

#### 4.1 Application first

- **Netlify:** roll back the deploy to the previous version or redeploy the previous tag; `.env` is untouched.
- **VPS/Docker:** start the previous image/tag keeping `.env` and the `backups` volume.
- If only compatible **expand** migrations were applied, rolling back the app is normally enough; do not restore data unnecessarily.

#### 4.2 Database restore (if unavoidable)

Follow `rollback.instructions` returned by a failed `ops:upgrade`. Never restore over production without a maintenance window, paused traffic and scheduler/workers, and explicit confirmation.

1. **Isolated restore and prior validation:**
   ```sh
   pnpm ops:restore --file /path/to/backup.dump --dry-run
   RESTORE_DATABASE_URL="postgresql://user:password@host:5432/booking_core_restore" \
     pnpm ops:restore --file /path/to/backup.dump \
       --create-db --yes --confirm booking_core_restore
   ```
   - Target is always explicit via `RESTORE_DATABASE_URL` or `--target-url`; `DATABASE_URL` is never used implicitly.
   - Requires `--yes` **and** `--confirm <database>` (or `OPS_CONFIRM=<database>`). Rejects system DBs and, if target matches `DATABASE_URL` **or** `DIRECT_URL` (host/port/database), requires `--replace-active` in an authorised window.
   - If `<backup>.sha256` exists it is verified before decrypting/restoring: a mismatched hash or malformed file aborts; if missing, `backup_checksum_missing` is warned. For encrypted backups the checksum is computed over the encrypted file and GCM authenticates the key (wrong key fails).
   - `--dry-run` **does not create the target database** (`--create-db` is not executed), does not connect to PostgreSQL and does not decrypt to disk: it validates file, checksum, encrypted header/GCM, tools and target and returns a plan/warnings (confirmation errors are shown as warnings; invalid URL/reserved DB are errors). Only a real run executes `ensureTargetDatabase`/`CREATE DATABASE` and, when encrypted, decrypts to a temporary file removed on completion.
   - Real flow: `pg_restore --clean --if-exists --single-transaction --no-owner --no-privileges` (B3 resolved: full rollback if any object fails; no parallel restore) → `prisma migrate deploy` if backup predates deployed code → `scripts/privacy-restore.ts --apply` (reapplies anonymisations/redactions, revokes tokens and audits without PII; skippable only exceptionally via `--skip-privacy-reapply`; Block A adapted) → `verifyMigrationData` (`db:verify`, Block A single-model checks). **Version note (fail-closed, Block A):** align `pg_restore` with the server (e.g. `postgresql-client-16` for PostgreSQL 16); `ops:restore` fails closed when major versions differ (`pg_client_server_mismatch`) or cannot be parsed (`pg_version_check_failed`). A `pg_dump` 18 dump with `SET transaction_timeout` against PG16 cannot be restored with `--single-transaction` even though the error is non-fatal without the option. `--dry-run` includes `--single-transaction` in its plan.
   - Strict `pg_restore` tolerance: only the exact `transaction_timeout` error and the narrow `pg_restore: error: [could not execute query: ERROR: ]<object> "..." does not exist, skipping` form are accepted; any other error (or a benign phrase inside a longer error) aborts, even with status 0.
   - Timeouts: `pg_dump`/`pg_restore` probe 5 s, `pg_dump` 30 min (`PG_DUMP_TIMEOUT_MS` is a code constant, not an environment variable), `pg_restore --list` 60 s and the restore `pg_restore` run 30 min internally.
2. **Emergency restore over the active database:** same command with `RESTORE_DATABASE_URL` equal to the active DB, `--replace-active --yes --confirm <db>`, after pausing app/scheduler and confirming. Then reapply privacy/`db:verify`, run smoke and reopen traffic only when green.
3. **Neon:** prefer PITR/branch at the desired point, validate the app in staging against the branch, run `prisma migrate deploy`, `privacy-restore.ts --dry-run`/`--apply` and `db:verify`; switch `DATABASE_URL`/`DIRECT_URL` in an authorised window. Do not delete the backup branch until validated.
4. **Privacy after restore:** a backup older than anonymisations/redactions does not contain the later ledger; keep/reconcile the external ledger and follow [operations-privacy-restore.md](operations-privacy-restore.md). `AuditRedaction` reapplication and revoked-token reconciliation are manual; do not open traffic until residual PII is verified absent.
5. **Metrics:** record date, size, copy/restore/migration durations and result in the inventory (`backups.restoreDrill`); leave `rpoMinutes`/`rtoMinutes` `null` until measured in staging and do not promise figures.

### 5. Preserving customisations and templates

- **Preserved:** `.env`/secrets, PostgreSQL database (data, settings, `MediaAsset`), custom fields, consents, configurable notification templates, catalogue/staff/resources/schedules/policies, business-uploaded files and the `BusinessSettings.templateSlug` selection. Upgrading replaces release code and runs migrations without removing that data.
- **Not preserved if you edited repo files:** if you modified `src/` or a template in the installation, deployment may overwrite it and the upgrade is unsupported in that state. Move customisation to config/DB or coordinate an approved extension.
- **Templates:** a release updates template code and base assets; business custom assets belong in `MediaAsset`/settings, not overwritten in `public/`. Changing templates on an existing installation is not automatic: it requires an explicit operation/migration on `BusinessSettings.templateSlug`, coordinated with the matching seed/migration (see [installation.md](installation.md#6-selección-de-plantilla)).
- **Dashild:** BookingCore never modifies Dashild or forks it; Dashild security changes arrive with its version (`dashild.json`) and must be reviewed in release notes before upgrading. **Upgrading to `0.1.0-rc.1` (release candidate in the `rc` channel, no public contract changes or migrations; includes A6/A7/A9/A10/A12/A13 accessibility fixes and release tooling):** pin the target with `pnpm dashild upgrade --to 0.1.0-rc.1` (`latest` now points to stable `0.1.0`); add/confirm the scaffolder Prisma dependency overrides in `pnpm-workspace.yaml` (`effect: ^3.22.6`, `mysql2: >=3.27.0`; `shadcn` in `^4.24.1`), refresh the lockfile with `pnpm install`, then run `pnpm prisma generate`, `pnpm dashild doctor`, `pnpm audit --audit-level high`, typecheck, tests and build. Stable `0.1.0` was subsequently integrated on 2026-12-29; later upgrades require review and the applicable authorisation.

### Portability: export and import

Portability is available **even without an active licence or maintenance** and excludes secrets, authentication accounts and tokens. Use it for business logical backup, audit, migration to another installation or a copy before a change.

```sh
# Export: --out must be a new or empty directory
pnpm business:export --out /path/to/business-package [--actor <userId>]

# Import: validate without writing
pnpm business:import --in /path/to/business-package --dry-run

# Import into an empty database (confirmation mandatory)
pnpm business:import --in /path/to/business-package --yes
# or with OPS_CONFIRM=1 / true / yes

# Import replacing business data in a populated database (transactional)
pnpm business:import --in /path/to/business-package --replace --yes
```

- **Format (`formatVersion: 2`, Block A):** `manifest.json` (app/template version, timestamp, per-entity checksum, media manifest, excluded entities), `entities/<Entity>.ndjson` (one canonical JSON row per line, ISO UTC dates and `YYYY-MM-DD` for `@db.Date`), `media/<id>.bin` (`MediaAsset` bytes; never base64 in NDJSON). **Import rejects `formatVersion: 1` and legacy references (`StaffServiceLegacyLink`, `_ServiceToStaff`)** and semantically validates single-model invariants before writing. Privacy export (`privacy-export`) is also **v2**.
- **Permissions and limits (the package contains PII):** export creates `0700` directories and `0600` files (respecting umask); it **does not encrypt** the content, so protect the directory/transport with external encryption. Import applies hard `BUSINESS_IMPORT_LIMITS`: manifest <= **5 MiB**, per-entity NDJSON <= **200 MiB**, line <= **2 MiB**, <= **500,000 records/entity**, total media <= **1 GiB**, media per file <= **2 MiB** and <= **10,000 items**. Sizes are checked before reading when the reader exposes `stat` and revalidated in memory; exceeding any limit rejects the package **without writing** (no partial import).
- **Includes:** business settings, catalogue (services, categories, variants, packs, `StaffService`/variants), staff, resources/groups/requirements, schedules/rules/seasons/exceptions/absences/blocks/closures, bookings/items/events/allocations/envelopes/gaps with snapshots, group sessions/enrolments/seats, series, waitlist, customers/primary contacts/consents/preferences/custom fields, notification templates/reminders, etc. per `BUSINESS_EXPORT_ENTITIES`.
- **Excludes:** accounts and security (`User`, `Account`, sessions, tokens, passkeys, recovery codes, `Role*`, `UserPermission`), outbox/internal notifications, rate limits, **`Hold`** (exclusion documented in Block A), idempotency, privacy/audit ledger (`AuditEvent`/`AuditRedaction`/`PrivacyRequest*`/`AnonymizationRecord`), CSV staging/tokens and forbidden fields (tokens, secrets, hashes, `*UserId`/`*ById`). Web accounts (`Customer`/`Staff` without `userId`) are recreated or invited afterwards in the target installation.
- **Security and audit:** export requires an actor with `settings.manage` permission or operational `system` (CLI) and audits `business.exported` with counts/checksums and no PII; import validates manifest, version, checksums, counts, secrets/forbidden fields, references and semantic invariants before writing, runs everything in one transaction and audits `business.imported`. Any error rolls everything back.
- **Limits:** does not carry auth, sessions, audit/privacy ledger, holds or already-sent notifications; does not replace a full installation `pg_dump`; original IDs are kept, but relations to users that do not travel leave `userId` null. There is no public HTTP export route in this task. **Incompatibility:** v1 or pre-1.0 database packages cannot be imported; on a 1.0 installation generate fresh v2 packages.

### 6. Known limits and next steps

- **Docker real validated locally with Docker+PostgreSQL 16 (not staging)**; no real upgrade/rollback rehearsal on Netlify/Neon/VPS production staging; no staging RPO/RTO measured (`BC-OPS-01`/`BC-TEST-01`).
- `ops:upgrade` does not auto-rollback on failure: it returns instructions and never deletes data.
- Old backups without an external ledger cannot reconstruct anonymisations/redactions; `AuditRedaction` reapplication is manual.
- Backup/ledger retention and RPO/RTO await legal validation and staging rehearsal.
- Automated release file checksum manifest for upgrades is tied to H7 release gates (`BC-REL-01`); it is not claimed to exist.
- H5 implemented and verified (`BC-CAL-01`/`BC-DASH-01`/`BC-REP-01`; E2E `h5.spec.ts` 5/5; E2E Norte 48/1 skipped and Centro 17/1 skipped — historical alpha.28 evidence; Norte/Centro builds exit 0; `BC-A11Y-01` with explicit screen-reader/WebKit host limit); block `BC-CIERRE-A` implemented, integration-verified (143/143, `db:verify`/`release:verify`/doctor) and reviewed by Sergio (fit with no P0 blockers or regressions; P1-1 and P2-1…P2-4 corrected with regression tests), with real E2E executed (51 passed, 2 skipped demo, 0 failed) and staging validation pending; blocks `BC-CIERRE-B…E` in progress; independent H7 work started and full H7 pending; Alex meeting pending.
- Dashild `0.1.0` stable integrated (`pnpm dashild upgrade --to 0.1.0`, `latest` channel, tag `v0.1.0` on `812e249`, audited by Álex; functionally identical to RC.3, no public API, schema or migration changes; `dashild doctor` 0/0 and `diagnostics: []` on 6 resources; overrides kept, updated lockfile and clean `pnpm audit --audit-level high`; no local patches). **Closure of the stable Dashild dependency for BookingCore 1.0: completed on 2026-12-29**; other H7/staging/legal/commercial approval gates remain pending. History: `0.1.0-rc.3` integrated (native hydration gate on Dashild forms and generated auth templates, extended to BookingCore's own auth forms).
- Dashild `0.1.0-rc.3` integrated (`pnpm dashild upgrade --to 0.1.0-rc.3`; release candidate published in the `rc` channel, tag `v0.1.0-rc.3` on `17680c2`, audited by Álex; no public contract changes or migrations since RC.2; adds a native hydration gate to `ResourceForm`, `PageForm`, `ActionForm`, `RelationEditor` and generated auth templates, with accessible status and `method="post"`; BookingCore applies the same gate to its own authentication forms and extends i18n `auth.form`; overrides kept, updated lockfile and clean `pnpm audit --audit-level high`; `dashild doctor` 0/0 on 6 resources). History: Dashild `0.1.0-rc.2` integrated (`pnpm dashild upgrade --to 0.1.0-rc.2`; `Project:`/`diagnostics` Prisma 7 override diagnostic, Astro 7 docs toolchain and release tooling).
- Dashild `0.1.0-rc.2` integrated (`pnpm dashild upgrade --to 0.1.0-rc.2`; last planned release candidate before `0.1.0` stable, published in the `rc` channel and audited by Álex; no functional, contract or migration changes since RC.1; adds `Project:`/`diagnostics` Prisma 7 override diagnostics in `dashild doctor` —`diagnostics: []` and 0 warnings with `effect@^3.22.6`/`mysql2@^3.27.0`—, Astro 7 docs toolchain and release tooling; `effect`/`mysql2`/`shadcn` overrides kept, updated lockfile and clean `pnpm audit --audit-level high`; no local patches). History: Dashild `0.1.0-rc.1` integrated (`pnpm dashild upgrade --to 0.1.0-rc.1`; release candidate in the `rc` channel, frozen public contracts and no migrations; includes A6/A7/A9/A10/A12/A13 admin accessibility fixes and RC/stable release tooling; BookingCore synchronises the panel tokens `--border`/`--input`/`--ring`/`--sidebar-*`/`--chart-1..5` and `outline-ring` in `globals.css` with the RC.1 baseline; `dashild doctor` 0/0 on 6 resources; overrides `effect: ^3.22.6`, `mysql2: >=3.27.0` and `shadcn: ^4.24.1`, updated lockfile and clean `pnpm audit --audit-level high`; hardened `ThemeScript`, Prisma 7 fixes in `relationEditor`/`relationMutation` and A1–A5 accessibility). History: `0.1.0-alpha.29` fixed the alpha.28 type regression and the vulnerable `tar` in `create-dashild`, added `dashild skill install` and the official skill in `.claude`/`.opencode`; #25–#28 closed and integrated; `jsonFieldWidgetPreferences`/`WidgetPreferencesSaveResult`/`PageDefinition<TUser>`; `panel-a11y.tsx` removed and `panel-a11y.css` only `:focus-visible`/CalendarKit. Block A evidence after beta.1/step-up: integration 143/143 in one pass with aligned PG16, `db:verify`/`release:verify`/typecheck/lint/doctor green; unit **256/256** and Norte/Centro builds **exit 0**; real E2E executed (51 passed, 2 skipped demo, 0 failed).
- **Clean install/restore on the definitive schema (Block A, 2026-12-28):** single baseline `20261228120000_bookingcore_1_0_baseline` implemented, rewritten `db:verify` run `ok:true`/`issues:[]`/`warnings:[]` on `booking_core_testing`, restore adapted fail-closed with PostgreSQL version alignment, and integration **143/143** in one pass with aligned PG16; clean reinstall authorised (no upgrade from `v0.1.0`); Sergio's final review **fit with no P0 blockers or regressions** (P1-1 and P2-1…P2-4 corrected with regression tests). **Pending:** clean-install/restore/rollback validation on the baseline in staging; restore/Docker validations above are historical (`b98ba35`/`d8d7fa4`, alpha.28, previous schema) and local references, not staging.
- Licences/assets: legal/DJ review, definitive `LICENSE`, formal authorship/assignment confirmation for own assets (Norte images already replaced with own illustrations, no Unsplash stock in repo) pending (`BC-LIC-01`); see [commercial-policy.md](commercial-policy.md).
