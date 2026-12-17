-- Local disposable PostgreSQL 17 only, prior to Prisma setup. No production data.
-- This file is outside the Prisma migrations directory. Run with psql -X -v ON_ERROR_STOP=1.
BEGIN;
DO $local$
BEGIN
    IF current_database() <> 'driftmap_test'
       OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
       OR inet_client_addr() IS DISTINCT FROM '127.0.0.1'::inet
       OR current_setting('server_version_num')::int < 170000
       OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role'))
       OR EXISTS (SELECT FROM pg_namespace WHERE nspname='driftmap_test')
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r')
    THEN RAISE EXCEPTION 'Requires a fresh local test cluster'; END IF;
END
$local$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE dm_app_owner LOGIN BYPASSRLS;
GRANT anon,authenticated,service_role TO dm_app_owner;
CREATE SCHEMA driftmap_test AUTHORIZATION dm_app_owner;
GRANT USAGE ON SCHEMA driftmap_test TO public;
SET ROLE dm_app_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA driftmap_test GRANT TRUNCATE,REFERENCES,TRIGGER,MAINTAIN ON TABLES TO anon,authenticated,service_role;
RESET ROLE;
CREATE ROLE dm_inherited NOLOGIN;
CREATE ROLE dm_public_probe NOLOGIN;
GRANT dm_inherited TO authenticated;
GRANT dm_public_probe TO dm_app_owner;
COMMIT;
