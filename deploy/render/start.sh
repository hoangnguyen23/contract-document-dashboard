#!/usr/bin/env bash
# Runs nginx (on Render's $PORT) and the API (local only) in one container; if either stops, so does the container.
set -euo pipefail

# Render hands over postgresql://user:password@host[:port]/name; the API wants a JDBC address.
if [[ -n "${DATABASE_URL:-}" ]]; then
  rest="${DATABASE_URL#*://}"
  login="${rest%%@*}"
  export CG_DATABASE_USER="${login%%:*}" CG_DATABASE_PASSWORD="${login#*:}" CG_DATABASE_URL="jdbc:postgresql://${rest#*@}"
  # Another DATABASE_SCHEMA is another, empty archive in the same database: the way to start over with fresh demo data.
  if [[ -n "${DATABASE_SCHEMA:-}" ]]; then
    export CG_DATABASE_URL="$CG_DATABASE_URL?currentSchema=$DATABASE_SCHEMA,public" SPRING_FLYWAY_DEFAULT_SCHEMA="$DATABASE_SCHEMA"
  fi
fi

rm -f /tmp/ready
sed "s/listen 10000;/listen ${PORT:-10000};/" /etc/nginx/nginx.conf > /tmp/nginx.conf
nginx -c /tmp/nginx.conf -g 'daemon off;' &

PORT=8081 CG_SERVER_ADDRESS=127.0.0.1 java -XX:AOTCache=/app/app.aot -XX:+UseSerialGC \
  ${JAVA_MEMORY:--Xmx200m -XX:MaxMetaspaceSize=140m -XX:ReservedCodeCacheSize=48m -Xss512k -XX:TieredStopAtLevel=1} \
  -Duser.timezone=UTC -jar /app/app.jar &

# Until the API answers, visitors get a "starting" page that reloads itself (and Render's health check a 503).
until (exec 3<>/dev/tcp/127.0.0.1/8081) 2>/dev/null; do
  sleep 1
  [[ $(jobs -rp | wc -l) -eq 2 ]] || exit 1
done
touch /tmp/ready
wait -n
exit 1
