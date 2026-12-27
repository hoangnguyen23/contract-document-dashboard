#!/usr/bin/env bash
# Build time only: records the AOT cache /app/app.aot by starting the API against an empty local database.
set -euo pipefail
service postgresql start
su postgres -c "psql -qc \"create role train superuser login password 'train'\" -c 'create database train owner train'"
cd /app
CG_DATABASE_URL=jdbc:postgresql://127.0.0.1:5432/train CG_DATABASE_USER=train CG_DATABASE_PASSWORD=train \
SPRING_PROFILES_ACTIVE=demo CG_DEMO_PASSWORD=only-for-the-build CG_STORAGE_ROOT=/tmp/train CG_SCANNER_ENABLED=false \
  java -XX:AOTCacheOutput=/app/app.aot -XX:+UseSerialGC -Duser.timezone=UTC -Dspring.context.exit=onRefresh -jar app.jar
service postgresql stop
ls -l /app/app.aot
