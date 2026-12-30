-- Run once after the "remind" function is deployed. Replace PROJECT_URL.
create extension if not exists pg_cron; create extension if not exists pg_net;
insert into app.settings values ('secret', to_jsonb(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))) on conflict do nothing;
select cron.schedule('daily-report-reminder', '5 * * * *', $$
  select net.http_post(url := 'PROJECT_URL/functions/v1/remind', body := jsonb_build_object('secret', (select value #>> '{}' from app.settings where key = 'secret')), timeout_milliseconds := 60000) $$);
