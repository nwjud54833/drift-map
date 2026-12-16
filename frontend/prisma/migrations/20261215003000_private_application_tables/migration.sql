-- Standalone DriftMap hotfix. Run as the existing table owner through Prisma.
-- Atomic even on a lock timeout. No application data, managed roles or other schemas are changed.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $private$
DECLARE
    app_schema text := current_schema();
    api_roles text := 'PUBLIC';
    api_role record;
    obj text;
    target regclass;
    privileges text := 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER';
BEGIN
    IF current_setting('server_version_num')::int >= 170000 THEN
        privileges := privileges || ',MAINTAIN';
    END IF;

    FOR api_role IN SELECT * FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
        IF api_role.rolsuper OR pg_has_role(api_role.oid, current_user, 'MEMBER')
           OR has_schema_privilege(api_role.oid, app_schema, 'CREATE') THEN
            RAISE EXCEPTION 'Unsafe role membership or schema creator: %', api_role.rolname;
        END IF;
        api_roles := api_roles || ', ' || quote_ident(api_role.rolname);
    END LOOP;

    -- Defaults belong to the actual object creator. Schema REVOKE cannot
    -- subtract a global grant, so refuse unexpected global or inherited grants.
    FOREACH obj IN ARRAY ARRAY['TABLES','SEQUENCES','FUNCTIONS'] LOOP
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON %s FROM %s',
                       app_schema, obj, api_roles);
    END LOOP;
    IF EXISTS (
        SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
        WHERE d.defaclrole = current_user::regrole AND d.defaclobjtype IN ('r','S')
          AND d.defaclnamespace IN (0,app_schema::regnamespace)
          AND (a.grantee = 0 OR EXISTS (
              SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
                AND pg_has_role(r.oid, a.grantee, 'MEMBER')
          ))
    ) THEN
        RAISE EXCEPTION 'Unsafe global or inherited default privileges. Review the creator ACL before retrying.';
    END IF;

    FOREACH obj IN ARRAY ARRAY[
        'User','Account','Session','VerificationToken','UserProfile','EarlyAccessRequest',
        'Workspace','ContractSnapshot','PayloadSample','ContractDiff','ContractChange','_prisma_migrations'
    ] LOOP
        target := to_regclass(format('%I.%I', app_schema, obj));
        -- Prisma shadow databases can omit the migration history relation.
        IF target IS NULL AND obj = '_prisma_migrations' AND app_schema <> 'public' THEN CONTINUE; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = target AND relkind = 'r'
                       AND relowner = current_user::regrole AND NOT relforcerowsecurity) THEN
            RAISE EXCEPTION 'Unexpected table, owner or forced RLS for %', obj;
        END IF;
        EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', app_schema, obj);
        -- Table-level REVOKE also removes the corresponding column grants.
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE %I.%I FROM %s', app_schema, obj, api_roles);
        IF EXISTS (
            SELECT 1 FROM pg_roles api JOIN pg_roles r ON pg_has_role(api.oid,r.oid,'MEMBER')
            WHERE api.rolname IN ('anon','authenticated','service_role')
              AND (has_table_privilege(r.oid,target,privileges)
                   OR has_any_column_privilege(r.oid,target,'SELECT,INSERT,UPDATE,REFERENCES'))
        ) THEN
            RAISE EXCEPTION 'Unexpected inherited or column grants on %', obj;
        END IF;
    END LOOP;
END
$private$;

COMMIT;
