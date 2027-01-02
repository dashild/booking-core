#!/bin/sh
# Container entrypoint: apply migrations, optionally bootstrap the first
# owner, then hand over to CMD.
#
# Owner bootstrap (fail-closed):
# - Ninguna variable OWNER_* definida -> se omite (caso habitual tras el
#   primer arranque; las variables deben retirarse del entorno al crear).
# - Las tres definidas (OWNER_NAME, OWNER_EMAIL, OWNER_PASSWORD) -> se
#   ejecuta create-owner una sola vez; "ya existe propietario" (exit 3,
#   centinela definido en scripts/create-owner.ts) se tolera en reinicios.
# - Definición parcial o cualquier otro fallo -> aborta el arranque.
# La salida de create-owner nunca se reimprime: solo líneas fijas según el
# código de salida, para no volcar posibles secretos a los logs del contenedor.
set -e

./node_modules/.bin/prisma migrate deploy

if [ -n "$OWNER_NAME$OWNER_EMAIL$OWNER_PASSWORD" ]; then
  if [ -z "$OWNER_NAME" ] || [ -z "$OWNER_EMAIL" ] || [ -z "$OWNER_PASSWORD" ]; then
    echo "ERROR: OWNER_NAME, OWNER_EMAIL y OWNER_PASSWORD deben definirse juntos (o ninguno); arranque abortado." >&2
    exit 1
  fi
  set +e
  ./node_modules/.bin/tsx scripts/create-owner.ts >/dev/null 2>&1
  code=$?
  set -e
  case "$code" in
    0)
      echo "Propietario creado."
      ;;
    3)
      echo "Ya existe un propietario; bootstrap de owner omitido."
      ;;
    *)
      echo "ERROR: no se pudo crear el propietario (exit $code); arranque abortado. Reproduce con pnpm ops:bootstrap para diagnóstico." >&2
      exit "$code"
      ;;
  esac
fi

exec "$@"
