#!/usr/bin/env bash
# Starts a throwaway local copy of the Supabase services the app uses, and
# loads database/setup.sql the same way the Supabase SQL Editor would.
# Local testing only: every password here is a dummy. Needs Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=little-wishes-test
SECRET=local-testing-only-jwt-secret-not-for-production

docker rm -f lw-db lw-auth lw-rest lw-mail >/dev/null 2>&1 || true
docker network create $NET >/dev/null 2>&1 || true

docker run -d --name lw-db --network $NET -p 127.0.0.1:54322:5432 \
  -e POSTGRES_PASSWORD=postgres -e JWT_SECRET=$SECRET supabase/postgres:17.12.0.012 >/dev/null
docker run -d --name lw-mail --network $NET -p 127.0.0.1:54324:8025 axllent/mailpit >/dev/null

echo "Waiting for the database..."
admin() { docker exec -i -e PGPASSWORD=postgres lw-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
for _ in $(seq 60); do admin -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done
admin -c "alter role authenticator password 'postgres'" -c "alter role supabase_auth_admin password 'postgres'"

docker run -d --name lw-auth --network $NET -p 127.0.0.1:54329:9999 \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 \
  -e GOTRUE_DB_DRIVER=postgres \
  -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:postgres@lw-db:5432/postgres" \
  -e GOTRUE_SITE_URL=http://127.0.0.1:4173 -e GOTRUE_JWT_SECRET=$SECRET -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_EXP=3600 \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_PASSWORD_MIN_LENGTH=8 \
  -e GOTRUE_SMTP_HOST=lw-mail -e GOTRUE_SMTP_PORT=1025 -e GOTRUE_SMTP_ADMIN_EMAIL=test@example.com \
  -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_MAILER_OTP_LENGTH=6 \
  -e GOTRUE_RATE_LIMIT_TOKEN_REFRESH=1000 \
  supabase/gotrue:v2.200.0 >/dev/null
for _ in $(seq 60); do curl -sf http://127.0.0.1:54329/health >/dev/null && break; sleep 1; done

docker exec -i -e PGPASSWORD=postgres lw-db psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -q < database/setup.sql

docker run -d --name lw-rest --network $NET -p 127.0.0.1:54328:3000 \
  -e PGRST_DB_URI="postgres://authenticator:postgres@lw-db:5432/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET postgrest/postgrest:v16.8 >/dev/null
for _ in $(seq 30); do curl -sf http://127.0.0.1:54328/ >/dev/null && break; sleep 1; done
echo "Ready. Now run: node tests/gateway.mjs"
