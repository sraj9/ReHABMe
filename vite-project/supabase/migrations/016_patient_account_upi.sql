-- ============================================================
-- ReHABMe CRM - Migration 016
-- Patient account: one running balance per patient.
--   balance = opening_balance + payments − issued invoices − session fees
--   (positive = advance held, negative = amount due)
-- Walk-in sessions now carry a fee (per-patient rate, clinic default
-- otherwise). Payments get receipt numbers. The clinic UPI ID drives
-- the payment QR code.
-- ============================================================

-- Per-patient session fee (null = clinic default)
alter table patients add column if not exists session_fee numeric(10,2) check (session_fee >= 0);

-- Fee charged for a walk-in session; package sessions stay 0 (prepaid)
alter table patient_sessions add column if not exists fee numeric(10,2) not null default 0 check (fee >= 0);

-- Opening balance. Before this migration, walk-in visits were paid with
-- "daily payments" but the sessions had no fee, so those payments would now
-- read as advance. Start each patient with a charge that cancels them out,
-- so nobody shows a phantom advance. Runs once, when the column is added.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'patients' and column_name = 'opening_balance'
  ) then
    alter table patients add column opening_balance numeric(10,2) not null default 0;
    update patients pt
      set opening_balance = -s.total
      from (
        select patient_id, sum(amount) as total
        from payments
        where invoice_id is null and not voided
        group by patient_id
      ) s
      where s.patient_id = pt.id;
  end if;
end $$;

-- Receipt numbers: RC-00001, RC-00002, … (existing payments numbered by age)
create sequence if not exists payment_receipt_seq;
alter table payments add column if not exists receipt_number text;
with ordered as (
  select id, row_number() over (order by created_at, id) as rn
  from payments
  where receipt_number is null
)
update payments p
  set receipt_number = 'RC-' || lpad(o.rn::text, 5, '0')
  from ordered o
  where p.id = o.id;
select setval('payment_receipt_seq', greatest(count(*), 1), count(*) > 0) from payments;
alter table payments
  alter column receipt_number set default 'RC-' || lpad(nextval('payment_receipt_seq')::text, 5, '0');
create unique index if not exists idx_payments_receipt_number on payments(receipt_number);

-- Billing settings every staff member needs (clinic_settings is admin-only
-- because it holds the WhatsApp token)
create table if not exists billing_settings (
  id integer primary key default 1 check (id = 1),
  default_session_fee numeric(10,2) not null default 0 check (default_session_fee >= 0),
  upi_id text,
  upi_payee_name text,
  updated_at timestamptz not null default now()
);
insert into billing_settings (id) values (1) on conflict (id) do nothing;

alter table billing_settings enable row level security;

create policy "Authenticated users can view billing settings"
  on billing_settings for select
  using (auth.role() = 'authenticated');

create policy "Admins can update billing settings"
  on billing_settings for update
  using (public.is_admin());

create trigger update_billing_settings_updated_at
  before update on billing_settings
  for each row execute function update_updated_at();
