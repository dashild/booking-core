#!/bin/sh
# Tick seguro del scheduler externo de Booking Core.
#
# - Lee el secreto de LoadCredential ($CREDENTIALS_DIRECTORY/scheduler-secret),
#   nunca de variables de entorno ni de argv.
# - Valida que el secreto use solo caracteres base64/url-safe para impedir
#   inyección en la configuración de curl.
# - Ejecuta curl con `env -i` (entorno mínimo) y le pasa la cabecera
#   Authorization por stdin mediante `--config -`: el secreto no aparece en
#   `ps` ni en logs.
# - APP_PORT tiene valor por defecto 3000 si no se define en el entorno/drop-in.
set -eu

credential="${CREDENTIALS_DIRECTORY:-/run/credentials/booking-core-scheduler.service}/scheduler-secret"
[ -r "$credential" ] || { echo "scheduler secret credential not readable" >&2; exit 1; }

secret=$(cat "$credential")
[ -n "$secret" ] || { echo "scheduler secret credential empty" >&2; exit 1; }
case "$secret" in
  *[!A-Za-z0-9_+/=-]*)
    echo "scheduler secret contains unsupported characters" >&2
    exit 1
    ;;
esac

port="${APP_PORT:-3000}"
printf 'header = "Authorization: Bearer %s"\n' "$secret" | \
  env -i PATH=/usr/bin:/bin /usr/bin/curl \
    --fail --silent --show-error --max-time 30 --connect-timeout 5 \
    --config - -X POST "http://127.0.0.1:${port}/api/scheduler/notifications"
