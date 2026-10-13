-- ============================================================
-- ReHABMe CRM - Migration 015
-- WhatsApp messages to patients: appointment reminders, payment
-- receipts and session/package updates.
--
-- A pg_cron job calls the whatsapp-notify edge function every
-- 5 minutes; the function finds what is due and sends it. Every
-- send (or skip) is logged in whatsapp_messages, which also stops
-- the same thing being sent twice.
-- ============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Template names + on/off switches. A switch holds the time it was
-- turned on (null = off), so turning a feature on never back-sends
-- for payments or sessions recorded before that moment.
alter table clinic_settings add column if not exists whatsapp_template_reminder text not null default 'appointment_reminder';
alter table clinic_settings add column if not exists whatsapp_template_receipt text not null default 'payment_receipt';
alter table clinic_settings add column if not exists whatsapp_template_session text not null default 'session_update';
alter table clinic_settings add column if not exists whatsapp_reminders_since timestamptz;
alter table clinic_settings add column if not exists whatsapp_receipts_since timestamptz;
alter table clinic_settings add column if not exists whatsapp_sessions_since timestamptz;

create table if not exists whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('reminder', 'receipt', 'session', 'test')),
  -- appointment / payment / session id the message is about
  ref_id uuid,
  patient_id uuid references patients(id) on delete set null,
  to_phone text,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_whatsapp_messages_once
  on whatsapp_messages(kind, ref_id) where ref_id is not null;
create index if not exists idx_whatsapp_messages_created on whatsapp_messages(created_at desc);

alter table whatsapp_messages enable row level security;
create policy "Admins can read WhatsApp log"
  on whatsapp_messages for select
  using (public.is_admin());

-- Shared secret between the cron job and the edge function. No RLS
-- policies: only the service role (edge function) and postgres (cron) read it.
create table if not exists app_secrets (
  name text primary key,
  value text not null
);
alter table app_secrets enable row level security;
insert into app_secrets (name, value)
  values ('whatsapp_cron_secret', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;

select cron.unschedule('whatsapp-notify')
  where exists (select 1 from cron.job where jobname = 'whatsapp-notify');
select cron.schedule(
  'whatsapp-notify',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://nrpeftwzamcxiaworvyo.supabase.co/functions/v1/whatsapp-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where name = 'whatsapp_cron_secret')
    ),
    body := '{"action":"run"}'::jsonb
  );
  $$
);
