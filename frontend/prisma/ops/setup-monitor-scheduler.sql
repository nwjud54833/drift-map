-- DriftMap Phase 6: OPT-IN Supabase scheduler wiring (DO NOT run automatically).
-- Requires manual secret setup in Supabase Vault before scheduling.
-- Production must keep DRIFTMAP_MONITORS_ENABLED="off" until approved.

-- 1. Enable required extensions (available on Supabase Free plan).
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Store the matching DRIFTMAP_MONITOR_CRON_SECRET in Supabase Vault (replace placeholder manually):
--    SELECT vault.create_secret('<32+ byte random secret>', 'driftmap_monitor_cron_secret');
--    SELECT vault.create_secret('https://driftmap.in/api/internal/monitor-tick', 'driftmap_monitor_tick_url');

-- 3. Schedule 5-minute dispatcher tick (async pg_net POST; bounded worker runs <= 45s on Vercel).
-- SELECT cron.schedule(
--   'driftmap-monitor-tick',
--   '*/5 * * * *',
--   $$
--   SELECT net.http_post(
--     url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'driftmap_monitor_tick_url' LIMIT 1),
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'driftmap_monitor_cron_secret' LIMIT 1)
--     ),
--     body := '{}'::jsonb,
--     timeout_milliseconds := 55000
--   );
--   $$
-- );

-- 4. Weekly hygiene job: prune cron.job_run_details older than 7 days so Free-tier 500 MB DB stays clean.
-- SELECT cron.schedule(
--   'driftmap-cron-log-prune',
--   '0 3 * * 0',
--   $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';$$
-- );

-- Emergency stop commands:
-- SELECT cron.unschedule('driftmap-monitor-tick');
-- UPDATE "MonitorSystemState" SET paused = true, reason = 'Emergency pause' WHERE id = 'default';
