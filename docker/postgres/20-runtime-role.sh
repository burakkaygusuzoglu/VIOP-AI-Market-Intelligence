#!/bin/sh
# Least-privilege runtime role for the backend (v1.0.0 local hardening).
#
# Two roles per database:
#   owner   ($POSTGRES_USER)  - created by the postgres image; owns the schema,
#                                runs migrations and backups. Never used by the
#                                running backend.
#   runtime ($APP_DB_USER)    - what the backend connects as: read and write rows
#                                only. No DDL, no role or database creation, no
#                                writes to alembic_version.
#
# Idempotent and non-destructive: it creates or updates one role and grants
# privileges; it never drops, truncates or rewrites data. It runs automatically
# on a fresh volume (docker-entrypoint-initdb.d) and is re-run after every
# migration by scripts/viop.ps1, so tables added later are covered too
# (ALTER DEFAULT PRIVILEGES also covers them as soon as they are created).
set -eu
: "${APP_DB_USER:?APP_DB_USER is required}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_user="$APP_DB_USER" -v app_password="$APP_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'app_user')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec
SELECT format(
  'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'app_user', :'app_password') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', current_database(), :'app_user') \gexec
SELECT format('REVOKE CREATE ON SCHEMA public FROM %I', :'app_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'app_user') \gexec
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', :'app_user') \gexec
SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', :'app_user') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', current_user, :'app_user') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', current_user, :'app_user') \gexec
SELECT format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM %I', :'app_user')
 WHERE to_regclass('public.alembic_version') IS NOT NULL \gexec
SQL
echo "runtime role $APP_DB_USER: privileges applied on $POSTGRES_DB"
