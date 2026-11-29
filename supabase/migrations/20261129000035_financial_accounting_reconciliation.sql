-- DronaIQ Phase 3A / 035 — Financial intelligence: double-entry accounting foundation and bank/gateway reconciliation.
--
-- Version note: 029-034 belong to parallel branches already in the repo; 035 is the next free slot.
--
-- Invariants:
--  * Every amount is integer paise (bigint). No float or numeric rupee totals anywhere.
--  * Posted journal entries and lines are immutable at trigger level: no DELETE, no UPDATE of lines, and an entry can only move
--    posted -> reversed from inside reverse_journal_entry(). Corrections are mirrored reversal entries (reverses_entry_id).
--    (A DELETE that arrives as an FK cascade from tenant removal is the one path let through, so a school can still be offboarded.)
--  * A deferred constraint trigger re-checks balance at commit, so even a direct insert cannot leave an unbalanced entry.
--  * Clients are SELECT-only and only for principal / super_admin / accountant. Teachers, parents and students have no policy at all.
--  * Every SECURITY DEFINER function pins search_path = '' and is executable by service_role only.
-- SQLSTATEs: P0404 not found, P0409 wrong state / duplicate, P0416 period locked or closed, 22023 invalid, 42501 not allowed.

-- ---------------------------------------------------------------------------
-- A. Financial years, periods, chart of accounts, rules
-- ---------------------------------------------------------------------------
create table public.financial_years (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  name              text not null,
  starts_on         date not null,
  ends_on           date not null,
  legal_entity_type text not null default 'trust',
  status            text not null default 'open',
  closed_by         uuid,
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint financial_years_dates check (ends_on > starts_on),
  constraint financial_years_entity check (legal_entity_type in ('trust', 'society', 'section8', 'private', 'other')),
  constraint financial_years_status check (status in ('open', 'closing', 'closed')),
  constraint financial_years_name_unique unique (tenant_id, name),
  constraint financial_years_tenant_id_id unique (tenant_id, id),
  constraint financial_years_name_len check (length(btrim(name)) between 1 and 60)
);

create table public.accounting_periods (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  financial_year_id uuid not null,
  period_name       text not null,
  starts_on         date not null,
  ends_on           date not null,
  status            text not null default 'open',
  closed_by         uuid,
  closed_at         timestamptz,
  created_at        timestamptz not null default now(),
  constraint accounting_periods_dates check (ends_on >= starts_on),
  constraint accounting_periods_status check (status in ('open', 'locked', 'closed')),
  constraint accounting_periods_unique unique (tenant_id, financial_year_id, period_name),
  constraint accounting_periods_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id) on delete cascade
);
create index accounting_periods_dates_idx on public.accounting_periods (tenant_id, starts_on, ends_on);

create table public.chart_of_accounts (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  parent_account_id uuid,
  account_code      text not null,
  name              text not null,
  account_type      text not null,
  sub_type          text not null default 'other',
  normal_balance    text not null,
  gst_treatment     text not null default 'not_applicable',
  is_system         boolean not null default false,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint chart_of_accounts_code unique (tenant_id, account_code),
  constraint chart_of_accounts_tenant_id_id unique (tenant_id, id),
  constraint chart_of_accounts_not_own_parent check (parent_account_id is null or parent_account_id <> id),
  constraint chart_of_accounts_type check (account_type in ('asset', 'liability', 'equity', 'income', 'expense')),
  constraint chart_of_accounts_sub_type check (sub_type in ('bank', 'upi_clearing', 'receivable', 'inventory', 'payable', 'statutory', 'unearned_revenue', 'deposit', 'corpus', 'fee_income', 'operating_expense', 'gateway_fee', 'other')),
  constraint chart_of_accounts_normal check (normal_balance in ('debit', 'credit')),
  constraint chart_of_accounts_normal_matches_type check ((account_type in ('asset', 'expense')) = (normal_balance = 'debit')),
  constraint chart_of_accounts_gst check (gst_treatment in ('exempt_education', 'taxable', 'non_gst', 'not_applicable')),
  constraint chart_of_accounts_code_fmt check (account_code ~ '^[A-Za-z0-9._-]{1,20}$'),
  constraint chart_of_accounts_name check (length(btrim(name)) between 1 and 120),
  foreign key (tenant_id, parent_account_id) references public.chart_of_accounts (tenant_id, id) on delete set null (parent_account_id)
);
create index chart_of_accounts_type_idx on public.chart_of_accounts (tenant_id, account_type, is_active);

create table public.accounting_rule_versions (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  event_type           text not null,
  version              integer not null default 1,
  debit_account_code   text not null,
  credit_account_code  text not null,
  secondary_rules_json jsonb not null default '[]'::jsonb,
  is_active            boolean not null default true,
  created_by           uuid,
  created_at           timestamptz not null default now(),
  constraint accounting_rule_versions_event check (event_type in ('fee.demand_raised', 'fee.payment_captured', 'fee.advance_received', 'fee.refund_processed', 'gateway.settlement_received', 'payroll.approved')),
  constraint accounting_rule_versions_version check (version >= 1),
  constraint accounting_rule_versions_secondary check (jsonb_typeof(secondary_rules_json) = 'array'),
  constraint accounting_rule_versions_unique unique (tenant_id, event_type, version),
  constraint accounting_rule_versions_tenant_id_id unique (tenant_id, id)
);

-- ---------------------------------------------------------------------------
-- B. Immutable journal
-- ---------------------------------------------------------------------------
create table public.journal_entries (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  financial_year_id uuid not null,
  period_id         uuid not null,
  entry_no          text not null,
  entry_date        date not null,
  source_type       text not null,
  source_id         uuid,
  idempotency_key   text not null,
  narration         text not null,
  status            text not null default 'posted',
  reverses_entry_id uuid,
  rule_version_id   uuid,
  posted_by         uuid,
  posted_at         timestamptz not null default now(),
  constraint journal_entries_source check (source_type in ('manual', 'fee_demand', 'fee_payment', 'refund', 'gateway_settlement', 'bank_reconciliation', 'opening_balance', 'reversal')),
  constraint journal_entries_status check (status in ('posted', 'reversed')),
  constraint journal_entries_no_unique unique (tenant_id, entry_no),
  constraint journal_entries_idem_unique unique (tenant_id, idempotency_key),
  constraint journal_entries_tenant_id_id unique (tenant_id, id),
  constraint journal_entries_narration check (length(btrim(narration)) between 1 and 500),
  constraint journal_entries_reversal_link check ((source_type = 'reversal') = (reverses_entry_id is not null)),
  constraint journal_entries_not_self_reversal check (reverses_entry_id is null or reverses_entry_id <> id),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id),
  foreign key (tenant_id, period_id)         references public.accounting_periods (tenant_id, id),
  foreign key (tenant_id, reverses_entry_id) references public.journal_entries (tenant_id, id),
  foreign key (tenant_id, rule_version_id)   references public.accounting_rule_versions (tenant_id, id)
);
create index journal_entries_fy_date_idx on public.journal_entries (tenant_id, financial_year_id, entry_date desc);
create index journal_entries_source_idx on public.journal_entries (tenant_id, source_type, source_id);
create unique index journal_entries_one_reversal_key on public.journal_entries (tenant_id, reverses_entry_id) where reverses_entry_id is not null;

create table public.journal_entry_lines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  journal_entry_id uuid not null,
  line_no          smallint not null,
  account_id       uuid not null,
  debit_paise      bigint not null default 0,
  credit_paise     bigint not null default 0,
  dimension_json   jsonb not null default '{}'::jsonb,
  line_memo        text,
  constraint journal_entry_lines_line_no check (line_no >= 1),
  constraint journal_entry_lines_one_side check ((debit_paise > 0 and credit_paise = 0) or (credit_paise > 0 and debit_paise = 0)),
  constraint journal_entry_lines_dimension check (jsonb_typeof(dimension_json) = 'object'),
  constraint journal_entry_lines_line_unique unique (tenant_id, journal_entry_id, line_no),
  foreign key (tenant_id, journal_entry_id) references public.journal_entries (tenant_id, id) on delete cascade,
  foreign key (tenant_id, account_id)       references public.chart_of_accounts (tenant_id, id)
);
create index journal_entry_lines_account_idx on public.journal_entry_lines (tenant_id, account_id, journal_entry_id);

-- Immutability
create function private.fin_journal_immutable()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then raise exception 'the journal cannot be truncated' using errcode = '42501'; end if;
  if tg_op = 'DELETE' then
    -- only an FK cascade (nested trigger depth) is let through, never a direct delete
    if pg_trigger_depth() < 2 then raise exception 'posted journal rows cannot be deleted; post a reversal instead' using errcode = '42501'; end if;
    return old;
  end if;
  if tg_table_name = 'journal_entry_lines' then raise exception 'journal lines cannot be changed; post a reversal instead' using errcode = '42501'; end if;
  if not (old.status = 'posted' and new.status = 'reversed' and coalesce(current_setting('app.journal_reversal', true), '') = 'on'
          and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')) then
    raise exception 'a posted journal entry cannot be changed; post a reversal instead' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.fin_journal_immutable() from public, anon, authenticated;
create trigger journal_entries_immutable before update or delete on public.journal_entries for each row execute function private.fin_journal_immutable();
create trigger journal_lines_immutable before update or delete on public.journal_entry_lines for each row execute function private.fin_journal_immutable();
create trigger journal_entries_no_truncate before truncate on public.journal_entries for each statement execute function private.fin_journal_immutable();
create trigger journal_lines_no_truncate before truncate on public.journal_entry_lines for each statement execute function private.fin_journal_immutable();

-- Balance is re-checked at commit, whatever path inserted the rows.
create function private.fin_entry_balance_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare d bigint; c bigint; n integer;
begin
  select coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0), count(*) into d, c, n
    from public.journal_entry_lines where tenant_id = new.tenant_id and journal_entry_id = new.journal_entry_id;
  if n < 2 or d <> c or d <= 0 then raise exception 'journal entry is not balanced (debits %, credits %)', d, c using errcode = '22023'; end if;
  return null;
end $$;
revoke all on function private.fin_entry_balance_guard() from public, anon, authenticated;
create constraint trigger journal_lines_balance after insert on public.journal_entry_lines deferrable initially deferred
  for each row execute function private.fin_entry_balance_guard();

-- An account's nature cannot change once it has postings.
create function private.fin_account_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.account_type <> old.account_type or new.normal_balance <> old.normal_balance or new.account_code <> old.account_code)
     and exists (select 1 from public.journal_entry_lines l where l.tenant_id = old.tenant_id and l.account_id = old.id) then
    raise exception 'an account with postings cannot change its code or type' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.fin_account_guard() from public, anon, authenticated;
create trigger chart_of_accounts_guard before update on public.chart_of_accounts for each row execute function private.fin_account_guard();

-- ---------------------------------------------------------------------------
-- C. Banks and reconciliation
-- ---------------------------------------------------------------------------
create table public.bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  coa_account_id      uuid not null,
  bank_name           text not null,
  account_label       text not null,
  account_number_last4 text not null,
  ifsc                text,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint bank_accounts_last4 check (account_number_last4 ~ '^[0-9]{4}$'),
  constraint bank_accounts_ifsc check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  constraint bank_accounts_names check (length(btrim(bank_name)) > 0 and length(btrim(account_label)) > 0),
  constraint bank_accounts_tenant_id_id unique (tenant_id, id),
  constraint bank_accounts_label_unique unique (tenant_id, account_label),
  foreign key (tenant_id, coa_account_id) references public.chart_of_accounts (tenant_id, id)
);

create table public.bank_statement_imports (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  bank_account_id uuid not null,
  source_filename text not null,
  file_sha256     text not null,
  total_lines     integer not null default 0,
  matched_lines   integer not null default 0,
  exception_lines integer not null default 0,
  imported_by     uuid not null,
  imported_at     timestamptz not null default now(),
  constraint bank_statement_imports_sha check (file_sha256 ~ '^[0-9a-f]{64}$'),
  constraint bank_statement_imports_counts check (total_lines >= 0 and matched_lines >= 0 and exception_lines >= 0),
  constraint bank_statement_imports_file_unique unique (tenant_id, bank_account_id, file_sha256),
  constraint bank_statement_imports_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, bank_account_id) references public.bank_accounts (tenant_id, id)
);

create table public.bank_statement_lines (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  import_id            uuid not null,
  bank_account_id      uuid not null,
  txn_date             date not null,
  value_date           date,
  reference_no         text,
  description          text not null,
  credit_paise         bigint not null default 0,
  debit_paise          bigint not null default 0,
  running_balance_paise bigint,
  match_status         text not null default 'unmatched',
  exception_reason     text,
  created_at           timestamptz not null default now(),
  constraint bank_statement_lines_amounts check (credit_paise >= 0 and debit_paise >= 0 and ((credit_paise > 0) <> (debit_paise > 0))),
  constraint bank_statement_lines_status check (match_status in ('unmatched', 'matched', 'exception', 'ignored')),
  constraint bank_statement_lines_desc check (length(btrim(description)) > 0),
  constraint bank_statement_lines_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, import_id)       references public.bank_statement_imports (tenant_id, id) on delete cascade,
  foreign key (tenant_id, bank_account_id) references public.bank_accounts (tenant_id, id)
);
create index bank_statement_lines_status_idx on public.bank_statement_lines (tenant_id, bank_account_id, match_status, txn_date desc);

create table public.reconciliation_matches (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  statement_line_id    uuid not null,
  journal_entry_id     uuid,
  gateway_order_id     uuid,
  gross_amount_paise   bigint not null,
  settled_amount_paise bigint not null,
  gateway_fee_paise    bigint not null default 0,
  tax_paise            bigint not null default 0,
  variance_paise       bigint not null default 0,
  match_mode           text not null,
  resolution_note      text,
  matched_by           uuid,
  matched_at           timestamptz not null default now(),
  constraint reconciliation_matches_mode check (match_mode in ('auto_exact', 'auto_gateway_net', 'human_verified')),
  constraint reconciliation_matches_amounts check (gross_amount_paise > 0 and settled_amount_paise >= 0 and gateway_fee_paise >= 0 and tax_paise >= 0),
  constraint reconciliation_matches_adds_up check (gross_amount_paise = settled_amount_paise + gateway_fee_paise + tax_paise + variance_paise),
  -- Anything a machine matched must add up exactly; only a person can accept a variance, and must say why.
  constraint reconciliation_matches_auto_exact check (match_mode = 'human_verified' or variance_paise = 0),
  constraint reconciliation_matches_human_note check (match_mode <> 'human_verified' or length(btrim(coalesce(resolution_note, ''))) >= 3),
  constraint reconciliation_matches_line_unique unique (tenant_id, statement_line_id),
  foreign key (tenant_id, statement_line_id) references public.bank_statement_lines (tenant_id, id) on delete cascade,
  foreign key (tenant_id, journal_entry_id)  references public.journal_entries (tenant_id, id),
  foreign key (tenant_id, gateway_order_id)  references public.payment_gateway_orders (tenant_id, id)
);
create unique index reconciliation_matches_order_key on public.reconciliation_matches (tenant_id, gateway_order_id) where gateway_order_id is not null;

-- ---------------------------------------------------------------------------
-- RLS: finance staff read, nobody writes from a client
-- ---------------------------------------------------------------------------
alter table public.financial_years          enable row level security;
alter table public.financial_years          force  row level security;
alter table public.accounting_periods       enable row level security;
alter table public.accounting_periods       force  row level security;
alter table public.chart_of_accounts        enable row level security;
alter table public.chart_of_accounts        force  row level security;
alter table public.accounting_rule_versions enable row level security;
alter table public.accounting_rule_versions force  row level security;
alter table public.journal_entries          enable row level security;
alter table public.journal_entries          force  row level security;
alter table public.journal_entry_lines      enable row level security;
alter table public.journal_entry_lines      force  row level security;
alter table public.bank_accounts            enable row level security;
alter table public.bank_accounts            force  row level security;
alter table public.bank_statement_imports   enable row level security;
alter table public.bank_statement_imports   force  row level security;
alter table public.bank_statement_lines     enable row level security;
alter table public.bank_statement_lines     force  row level security;
alter table public.reconciliation_matches   enable row level security;
alter table public.reconciliation_matches   force  row level security;

revoke all on public.financial_years, public.accounting_periods, public.chart_of_accounts, public.accounting_rule_versions, public.journal_entries, public.journal_entry_lines,
              public.bank_accounts, public.bank_statement_imports, public.bank_statement_lines, public.reconciliation_matches from public, anon, authenticated;
grant select on public.financial_years, public.accounting_periods, public.chart_of_accounts, public.accounting_rule_versions, public.journal_entries, public.journal_entry_lines,
                public.bank_accounts, public.bank_statement_imports, public.bank_statement_lines, public.reconciliation_matches to authenticated;
grant select, insert, update, delete on public.financial_years, public.accounting_periods, public.chart_of_accounts, public.accounting_rule_versions,
                                         public.bank_accounts, public.bank_statement_imports, public.bank_statement_lines, public.reconciliation_matches to service_role;
grant select, insert on public.journal_entries, public.journal_entry_lines to service_role;

create policy financial_years_select on public.financial_years for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy accounting_periods_select on public.accounting_periods for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy chart_of_accounts_select on public.chart_of_accounts for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy accounting_rules_select on public.accounting_rule_versions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy journal_entries_select on public.journal_entries for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy journal_lines_select on public.journal_entry_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy bank_accounts_select on public.bank_accounts for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy bank_imports_select on public.bank_statement_imports for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy bank_lines_select on public.bank_statement_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy recon_matches_select on public.reconciliation_matches for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Role of an acting user in a school; a null actor is the system (webhooks, scheduled jobs).
create function private.fin_actor_role(p_tenant_id uuid, p_actor uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case when p_actor is null then 'system'
              else (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' limit 1) end;
$$;
revoke all on function private.fin_actor_role(uuid, uuid) from public, anon, authenticated;

create function private.fin_require_role(p_tenant_id uuid, p_actor uuid, p_roles text[])
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare r text := private.fin_actor_role(p_tenant_id, p_actor);
begin
  if r is null or not (r = any (p_roles) or (r = 'system' and 'system' = any (p_roles))) then raise exception 'not allowed' using errcode = '42501'; end if;
  return r;
end $$;
revoke all on function private.fin_require_role(uuid, uuid, text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RPCs: years, periods, accounts
-- ---------------------------------------------------------------------------
create function public.fin_year_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_start date := (p_data->>'starts_on')::date; v_end date := (p_data->>'ends_on')::date; v_fy public.financial_years%rowtype; m date; v_n integer := 0;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if v_end <= v_start or v_end - v_start > 400 then raise exception 'a financial year must run for up to about a year' using errcode = '22023'; end if;
  if exists (select 1 from public.financial_years y where y.tenant_id = p_tenant_id and daterange(y.starts_on, y.ends_on, '[]') && daterange(v_start, v_end, '[]')) then
    raise exception 'this financial year overlaps an existing one' using errcode = 'P0409';
  end if;
  insert into public.financial_years (tenant_id, name, starts_on, ends_on, legal_entity_type)
  values (p_tenant_id, p_data->>'name', v_start, v_end, coalesce(p_data->>'legal_entity_type', 'trust')) returning * into v_fy;
  m := date_trunc('month', v_start)::date;
  while m <= v_end loop
    insert into public.accounting_periods (tenant_id, financial_year_id, period_name, starts_on, ends_on)
    values (p_tenant_id, v_fy.id, to_char(m, 'YYYY-MM'), greatest(m, v_start), least((m + interval '1 month - 1 day')::date, v_end));
    v_n := v_n + 1; m := (m + interval '1 month')::date;
  end loop;
  perform private.audit(p_tenant_id, 'finance.year_created', 'financial_year', v_fy.id::text, jsonb_build_object('name', v_fy.name, 'periods', v_n), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return to_jsonb(v_fy) || jsonb_build_object('periods', v_n);
end $$;

create function public.fin_years_list(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(y) || jsonb_build_object('periods', coalesce((select jsonb_agg(to_jsonb(p) order by p.starts_on) from public.accounting_periods p where p.tenant_id = y.tenant_id and p.financial_year_id = y.id), '[]'::jsonb)) order by y.starts_on desc), '[]'::jsonb)
    from public.financial_years y where y.tenant_id = p_tenant_id;
$$;

-- Period control is principal-only. open -> locked -> closed; a locked (not closed) period can be reopened.
create function public.fin_period_set_status(p_tenant_id uuid, p_actor uuid, p_period_id uuid, p_action text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.accounting_periods%rowtype; v_new text; v_open integer;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into p from public.accounting_periods where id = p_period_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'period not found' using errcode = 'P0404'; end if;
  v_new := case p_action when 'lock' then 'locked' when 'close' then 'closed' when 'reopen' then 'open' else null end;
  if v_new is null then raise exception 'action must be lock, close or reopen' using errcode = '22023'; end if;
  if p.status = 'closed' then raise exception 'a closed period is final' using errcode = 'P0409'; end if;
  if (p_action = 'lock' and p.status <> 'open') or (p_action = 'reopen' and p.status <> 'locked') or (p_action = 'close' and p.status not in ('open', 'locked')) then
    raise exception 'period is %, cannot %', p.status, p_action using errcode = 'P0409';
  end if;
  update public.accounting_periods set status = v_new, closed_by = case when v_new = 'closed' then p_actor else closed_by end, closed_at = case when v_new = 'closed' then now() else closed_at end where id = p.id;
  if v_new = 'closed' then
    select count(*) into v_open from public.accounting_periods where tenant_id = p_tenant_id and financial_year_id = p.financial_year_id and status <> 'closed';
    if v_open = 0 then update public.financial_years set status = 'closed', closed_by = p_actor, closed_at = now(), updated_at = now() where id = p.financial_year_id and tenant_id = p_tenant_id;
    else update public.financial_years set status = 'closing', updated_at = now() where id = p.financial_year_id and tenant_id = p_tenant_id and status = 'open'; end if;
  end if;
  perform private.audit(p_tenant_id, 'finance.period_' || p_action, 'accounting_period', p.id::text, jsonb_build_object('period', p.period_name), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.accounting_periods x where x.id = p.id);
end $$;

create function public.fin_coa_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_data->>'id', '')::uuid; v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if v_id is not null then
    update public.chart_of_accounts a set name = coalesce(p_data->>'name', a.name), is_active = coalesce((p_data->>'is_active')::boolean, a.is_active),
           gst_treatment = coalesce(p_data->>'gst_treatment', a.gst_treatment), sub_type = coalesce(p_data->>'sub_type', a.sub_type),
           parent_account_id = case when p_data ? 'parent_account_id' then nullif(p_data->>'parent_account_id', '')::uuid else a.parent_account_id end, updated_at = now()
     where a.id = v_id and a.tenant_id = p_tenant_id returning to_jsonb(a.*) into v_row;
    if v_row is null then raise exception 'account not found' using errcode = 'P0404'; end if;
  else
    insert into public.chart_of_accounts (tenant_id, parent_account_id, account_code, name, account_type, sub_type, normal_balance, gst_treatment)
    values (p_tenant_id, nullif(p_data->>'parent_account_id', '')::uuid, p_data->>'account_code', p_data->>'name', p_data->>'account_type', coalesce(p_data->>'sub_type', 'other'),
            p_data->>'normal_balance', coalesce(p_data->>'gst_treatment', 'not_applicable')) returning to_jsonb(chart_of_accounts.*) into v_row;
  end if;
  perform private.audit(p_tenant_id, case when v_id is null then 'finance.account_created' else 'finance.account_updated' end, 'chart_of_account', v_row->>'id', '{}'::jsonb, p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

create function public.fin_coa_seed(p_tenant_id uuid, p_actor uuid, p_accounts jsonb, p_rules jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a jsonb; r jsonb; v_acc integer := 0; v_rules integer := 0; v_n integer;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  for a in select * from jsonb_array_elements(p_accounts) loop
    insert into public.chart_of_accounts (tenant_id, parent_account_id, account_code, name, account_type, sub_type, normal_balance, gst_treatment, is_system)
    values (p_tenant_id, (select id from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = a->>'parent_code'), a->>'account_code', a->>'name', a->>'account_type',
            coalesce(a->>'sub_type', 'other'), a->>'normal_balance', coalesce(a->>'gst_treatment', 'not_applicable'), true)
    on conflict (tenant_id, account_code) do nothing;
    get diagnostics v_n = row_count; v_acc := v_acc + v_n;
  end loop;
  for r in select * from jsonb_array_elements(p_rules) loop
    if not exists (select 1 from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = r->>'debit_account_code')
       or not exists (select 1 from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = r->>'credit_account_code') then
      raise exception 'rule % refers to an unknown account', r->>'event_type' using errcode = '22023';
    end if;
    insert into public.accounting_rule_versions (tenant_id, event_type, version, debit_account_code, credit_account_code, secondary_rules_json, created_by)
    values (p_tenant_id, r->>'event_type', 1, r->>'debit_account_code', r->>'credit_account_code', coalesce(r->'secondary_rules_json', '[]'::jsonb), p_actor)
    on conflict (tenant_id, event_type, version) do nothing;
    get diagnostics v_n = row_count; v_rules := v_rules + v_n;
  end loop;
  perform private.audit(p_tenant_id, 'finance.coa_seeded', 'chart_of_account', p_tenant_id::text, jsonb_build_object('accounts', v_acc, 'rules', v_rules), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('accounts_created', v_acc, 'rules_created', v_rules);
end $$;

create function public.fin_accounts_list(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.account_code) from public.chart_of_accounts a where a.tenant_id = p_tenant_id), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.event_type, r.version desc) from public.accounting_rule_versions r where r.tenant_id = p_tenant_id and r.is_active), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- RPCs: posting and reversal
-- ---------------------------------------------------------------------------
create function public.post_journal_entry(p_tenant_id uuid, p_entry_date date, p_source_type text, p_source_id uuid, p_idempotency_key text, p_narration text,
                                          p_lines jsonb, p_actor_user_id uuid, p_rule_version_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.journal_entries%rowtype; v_period public.accounting_periods%rowtype; v_fy public.financial_years%rowtype; v_entry uuid; v_no text; v_seq integer;
  v_n integer; v_deb bigint; v_cred bigint; v_bad integer; v_label text;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal', 'accountant', 'system']);
  if p_source_type = 'reversal' then raise exception 'reversals are posted only through reverse_journal_entry' using errcode = '22023'; end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) = 0 then raise exception 'idempotency key is required' using errcode = '22023'; end if;
  select * into v_existing from public.journal_entries where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('entry_id', v_existing.id, 'entry_no', v_existing.entry_no, 'replayed', true); end if;
  select * into v_period from public.accounting_periods where tenant_id = p_tenant_id and p_entry_date between starts_on and ends_on;
  if not found then raise exception 'no accounting period covers %', p_entry_date using errcode = 'P0416'; end if;
  if v_period.status <> 'open' then raise exception 'period % is %', v_period.period_name, v_period.status using errcode = 'P0416'; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'lines must be an array' using errcode = '22023'; end if;
  select count(*), coalesce(sum((l->>'debit_paise')::bigint), 0), coalesce(sum((l->>'credit_paise')::bigint), 0),
         count(*) filter (where not exists (select 1 from public.chart_of_accounts a where a.tenant_id = p_tenant_id and a.id = (l->>'account_id')::uuid and a.is_active))
    into v_n, v_deb, v_cred, v_bad from jsonb_array_elements(p_lines) l;
  if v_n < 2 then raise exception 'an entry needs at least two lines' using errcode = '22023'; end if;
  if v_bad > 0 then raise exception 'every account must exist in this school and be active' using errcode = '22023'; end if;
  if v_deb <> v_cred or v_deb <= 0 then raise exception 'entry is not balanced (debits %, credits %)', v_deb, v_cred using errcode = '22023'; end if;
  if p_rule_version_id is not null and not exists (select 1 from public.accounting_rule_versions where tenant_id = p_tenant_id and id = p_rule_version_id) then
    raise exception 'rule version not found' using errcode = 'P0404';
  end if;
  select * into v_fy from public.financial_years where tenant_id = p_tenant_id and id = v_period.financial_year_id;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || v_fy.id::text, 0));
  select count(*) + 1 into v_seq from public.journal_entries where tenant_id = p_tenant_id and financial_year_id = v_fy.id;
  v_label := to_char(v_fy.starts_on, 'YYYY') || '-' || to_char(v_fy.ends_on, 'YY');
  v_no := 'JV/' || v_label || '/' || lpad(v_seq::text, 6, '0');
  insert into public.journal_entries (tenant_id, financial_year_id, period_id, entry_no, entry_date, source_type, source_id, idempotency_key, narration, rule_version_id, posted_by)
  values (p_tenant_id, v_fy.id, v_period.id, v_no, p_entry_date, p_source_type, p_source_id, p_idempotency_key, btrim(p_narration), p_rule_version_id, p_actor_user_id) returning id into v_entry;
  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_no, account_id, debit_paise, credit_paise, dimension_json, line_memo)
  select p_tenant_id, v_entry, row_number() over ()::smallint, (l->>'account_id')::uuid, coalesce((l->>'debit_paise')::bigint, 0), coalesce((l->>'credit_paise')::bigint, 0),
         coalesce(l->'dimension_json', '{}'::jsonb), nullif(l->>'line_memo', '')
    from jsonb_array_elements(p_lines) l;
  perform private.audit(p_tenant_id, 'finance.journal_posted', 'journal_entry', v_entry::text,
    jsonb_build_object('entry_no', v_no, 'source_type', p_source_type, 'total_paise', v_deb), p_actor_user_id, private.fin_actor_role(p_tenant_id, p_actor_user_id));
  return jsonb_build_object('entry_id', v_entry, 'entry_no', v_no, 'replayed', false);
end $$;

create function public.reverse_journal_entry(p_tenant_id uuid, p_original_entry_id uuid, p_reversal_date date, p_reason text, p_actor_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.journal_entries%rowtype; v_period public.accounting_periods%rowtype; v_fy public.financial_years%rowtype; v_entry uuid; v_no text; v_seq integer;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal']);
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into o from public.journal_entries where id = p_original_entry_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'journal entry not found' using errcode = 'P0404'; end if;
  if o.status <> 'posted' then raise exception 'entry % is already reversed', o.entry_no using errcode = 'P0409'; end if;
  if o.source_type = 'reversal' then raise exception 'a reversal entry cannot itself be reversed; post a new entry' using errcode = 'P0409'; end if;
  select * into v_period from public.accounting_periods where tenant_id = p_tenant_id and p_reversal_date between starts_on and ends_on;
  if not found then raise exception 'no accounting period covers %', p_reversal_date using errcode = 'P0416'; end if;
  if v_period.status <> 'open' then raise exception 'period % is %', v_period.period_name, v_period.status using errcode = 'P0416'; end if;
  select * into v_fy from public.financial_years where tenant_id = p_tenant_id and id = v_period.financial_year_id;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || v_fy.id::text, 0));
  select count(*) + 1 into v_seq from public.journal_entries where tenant_id = p_tenant_id and financial_year_id = v_fy.id;
  v_no := 'JV/' || to_char(v_fy.starts_on, 'YYYY') || '-' || to_char(v_fy.ends_on, 'YY') || '/' || lpad(v_seq::text, 6, '0');
  insert into public.journal_entries (tenant_id, financial_year_id, period_id, entry_no, entry_date, source_type, source_id, idempotency_key, narration, reverses_entry_id, posted_by)
  values (p_tenant_id, v_fy.id, v_period.id, v_no, p_reversal_date, 'reversal', o.id, 'reversal:' || o.id::text, left('Reversal of ' || o.entry_no || ': ' || btrim(p_reason), 500), o.id, p_actor_user_id)
  returning id into v_entry;
  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_no, account_id, debit_paise, credit_paise, dimension_json, line_memo)
  select p_tenant_id, v_entry, l.line_no, l.account_id, l.credit_paise, l.debit_paise, l.dimension_json, l.line_memo
    from public.journal_entry_lines l where l.tenant_id = p_tenant_id and l.journal_entry_id = o.id;
  perform set_config('app.journal_reversal', 'on', true);
  update public.journal_entries set status = 'reversed' where id = o.id and tenant_id = p_tenant_id;
  perform set_config('app.journal_reversal', 'off', true);
  perform private.audit(p_tenant_id, 'finance.journal_reversed', 'journal_entry', o.id::text, jsonb_build_object('original', o.entry_no, 'reversal', v_no, 'reason', left(btrim(p_reason), 200)), p_actor_user_id, private.fin_actor_role(p_tenant_id, p_actor_user_id));
  return jsonb_build_object('entry_id', v_entry, 'entry_no', v_no, 'reverses_entry_id', o.id);
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: reads
-- ---------------------------------------------------------------------------
create function public.fin_journals_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_total bigint;
begin
  select count(*) into v_total from public.journal_entries e where e.tenant_id = p_tenant_id and (not f ? 'financial_year_id' or e.financial_year_id = (f->>'financial_year_id')::uuid)
     and (not f ? 'source_type' or e.source_type = f->>'source_type') and (not f ? 'status' or e.status = f->>'status');
  return jsonb_build_object('total', v_total, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.entry_date desc, x.entry_no desc) from (
    select e.id, e.entry_no, e.entry_date, e.source_type, e.source_id, e.narration, e.status, e.reverses_entry_id, e.posted_by, e.posted_at,
           (select coalesce(sum(l.debit_paise), 0) from public.journal_entry_lines l where l.tenant_id = e.tenant_id and l.journal_entry_id = e.id) as total_paise,
           (select jsonb_agg(jsonb_build_object('line_no', l.line_no, 'account_id', l.account_id, 'account_code', a.account_code, 'account_name', a.name, 'debit_paise', l.debit_paise, 'credit_paise', l.credit_paise, 'dimension_json', l.dimension_json, 'line_memo', l.line_memo) order by l.line_no)
              from public.journal_entry_lines l join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id where l.tenant_id = e.tenant_id and l.journal_entry_id = e.id) as lines
      from public.journal_entries e where e.tenant_id = p_tenant_id and (not f ? 'financial_year_id' or e.financial_year_id = (f->>'financial_year_id')::uuid)
       and (not f ? 'source_type' or e.source_type = f->>'source_type') and (not f ? 'status' or e.status = f->>'status')
     order by e.entry_date desc, e.entry_no desc limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.fin_ledger(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_total bigint;
begin
  select count(*) into v_total from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id
   where l.tenant_id = p_tenant_id and (not f ? 'account_id' or l.account_id = (f->>'account_id')::uuid) and (not f ? 'from' or e.entry_date >= (f->>'from')::date)
     and (not f ? 'to' or e.entry_date <= (f->>'to')::date) and (not f ? 'source_type' or e.source_type = f->>'source_type');
  return jsonb_build_object('total', v_total, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select e.entry_no, e.entry_date, e.source_type, e.narration, e.status as entry_status, a.account_code, a.name as account_name, l.account_id, l.debit_paise, l.credit_paise, l.line_memo
      from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id
      join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
     where l.tenant_id = p_tenant_id and (not f ? 'account_id' or l.account_id = (f->>'account_id')::uuid) and (not f ? 'from' or e.entry_date >= (f->>'from')::date)
       and (not f ? 'to' or e.entry_date <= (f->>'to')::date) and (not f ? 'source_type' or e.source_type = f->>'source_type')
     order by e.entry_date, e.entry_no, l.line_no limit greatest(least(coalesce(p_limit, 100), 1000), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- Everything the statement engines need for a financial year: accounts and every line up to as_of.
create function public.fin_statement_lines(p_tenant_id uuid, p_financial_year_id uuid, p_as_of date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare fy public.financial_years%rowtype;
begin
  select * into fy from public.financial_years where id = p_financial_year_id and tenant_id = p_tenant_id;
  if not found then raise exception 'financial year not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('financial_year', to_jsonb(fy), 'as_of', coalesce(p_as_of, fy.ends_on),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'account_code', a.account_code, 'name', a.name, 'account_type', a.account_type, 'sub_type', a.sub_type, 'normal_balance', a.normal_balance) order by a.account_code)
                            from public.chart_of_accounts a where a.tenant_id = p_tenant_id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('entry_id', l.journal_entry_id, 'entry_date', e.entry_date, 'account_id', l.account_id, 'debit_paise', l.debit_paise, 'credit_paise', l.credit_paise))
                         from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id
                        where l.tenant_id = p_tenant_id and e.financial_year_id = fy.id and e.entry_date <= coalesce(p_as_of, fy.ends_on)), '[]'::jsonb));
end $$;

-- Operational fee data for revenue intelligence. Reads the existing invoice, payment, gateway and refund tables.
create function public.fin_revenue_data(p_tenant_id uuid, p_as_of date, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active limit 1);
begin
  return jsonb_build_object('as_of', p_as_of,
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'student_id', i.student_id, 'class_id', e.class_id, 'class_name', c.name, 'due_date', i.due_date,
            'gross_paise', i.gross_paise, 'discount_paise', i.sibling_discount_paise, 'late_fee_paise', i.late_fee_paise, 'paid_paise', i.paid_paise, 'balance_paise', i.balance_paise, 'status', i.status::text))
          from (select * from public.student_invoices where tenant_id = p_tenant_id and status::text <> 'void' limit 20000) i
          left join public.student_enrollments e on e.tenant_id = i.tenant_id and e.student_id = i.student_id and e.academic_session_id = v_sess
          left join public.classes c on c.tenant_id = e.tenant_id and c.id = e.class_id), '[]'::jsonb),
    'orders', jsonb_build_object(
      'total', (select count(*) from public.payment_gateway_orders o where o.tenant_id = p_tenant_id and o.status <> 'created' and o.created_at::date between p_from and p_to),
      'failed', (select count(*) from public.payment_gateway_orders o where o.tenant_id = p_tenant_id and o.status = 'failed' and o.created_at::date between p_from and p_to)),
    'refunds_processed_paise', coalesce((select sum(r.amount_paise) from public.payment_refunds r where r.tenant_id = p_tenant_id and r.status = 'processed' and r.processed_at::date between p_from and p_to), 0),
    'signals', coalesce((select jsonb_agg(jsonb_build_object('student_id', s.student_id, 'failed_recent', s.failed_recent, 'has_dispute', s.has_dispute, 'unreconciled', s.unreconciled)) from (
        select o.student_id,
               count(*) filter (where o.status = 'failed' and o.created_at::date > p_as_of - 30) as failed_recent,
               exists (select 1 from public.payment_refunds r where r.tenant_id = o.tenant_id and r.student_id = o.student_id and r.status in ('pending_approval', 'approved')) as has_dispute,
               count(*) filter (where o.status = 'captured' and not exists (select 1 from public.reconciliation_matches m where m.tenant_id = o.tenant_id and m.gateway_order_id = o.id)) as unreconciled
          from public.payment_gateway_orders o where o.tenant_id = p_tenant_id group by o.tenant_id, o.student_id) s
        where s.failed_recent > 0 or s.has_dispute or s.unreconciled > 0), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: banks and reconciliation
-- ---------------------------------------------------------------------------
create function public.fin_bank_account_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb; v_type text;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  select account_type into v_type from public.chart_of_accounts where tenant_id = p_tenant_id and id = (p_data->>'coa_account_id')::uuid and is_active;
  if v_type is null then raise exception 'ledger account not found' using errcode = 'P0404'; end if;
  if v_type <> 'asset' then raise exception 'a bank account must be linked to an asset ledger account' using errcode = '22023'; end if;
  insert into public.bank_accounts (tenant_id, coa_account_id, bank_name, account_label, account_number_last4, ifsc)
  values (p_tenant_id, (p_data->>'coa_account_id')::uuid, p_data->>'bank_name', p_data->>'account_label', p_data->>'account_number_last4', nullif(p_data->>'ifsc', '')) returning to_jsonb(bank_accounts.*) into v_row;
  perform private.audit(p_tenant_id, 'finance.bank_account_created', 'bank_account', v_row->>'id', '{}'::jsonb, p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

create function public.fin_bank_accounts_list(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('coa_account_code', a.account_code) order by b.account_label), '[]'::jsonb)
    from public.bank_accounts b join public.chart_of_accounts a on a.tenant_id = b.tenant_id and a.id = b.coa_account_id where b.tenant_id = p_tenant_id;
$$;

create function public.fin_import_statement(p_tenant_id uuid, p_actor uuid, p_bank_account_id uuid, p_filename text, p_sha256 text, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_import uuid; v_n integer;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if not exists (select 1 from public.bank_accounts where tenant_id = p_tenant_id and id = p_bank_account_id and is_active) then raise exception 'bank account not found' using errcode = 'P0404'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 5000 then raise exception 'a statement needs 1 to 5000 lines' using errcode = '22023'; end if;
  begin
    insert into public.bank_statement_imports (tenant_id, bank_account_id, source_filename, file_sha256, total_lines, imported_by)
    values (p_tenant_id, p_bank_account_id, left(btrim(p_filename), 200), p_sha256, jsonb_array_length(p_lines), p_actor) returning id into v_import;
  exception when unique_violation then
    raise exception 'this statement file has already been imported' using errcode = 'P0409';
  end;
  insert into public.bank_statement_lines (tenant_id, import_id, bank_account_id, txn_date, value_date, reference_no, description, credit_paise, debit_paise, running_balance_paise)
  select p_tenant_id, v_import, p_bank_account_id, x.txn_date, x.value_date, nullif(x.reference_no, ''), x.description, coalesce(x.credit_paise, 0), coalesce(x.debit_paise, 0), x.running_balance_paise
    from jsonb_to_recordset(p_lines) as x(txn_date date, value_date date, reference_no text, description text, credit_paise bigint, debit_paise bigint, running_balance_paise bigint);
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant_id, 'finance.statement_imported', 'bank_statement_import', v_import::text, jsonb_build_object('lines', v_n, 'file', left(p_filename, 100)), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('import_id', v_import, 'total_lines', v_n);
end $$;

create function public.fin_recon_context(p_tenant_id uuid, p_bank_account_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare b jsonb;
begin
  select to_jsonb(x) into b from (select ba.id, ba.account_label, ba.coa_account_id, a.account_code as coa_account_code from public.bank_accounts ba
                                    join public.chart_of_accounts a on a.tenant_id = ba.tenant_id and a.id = ba.coa_account_id where ba.tenant_id = p_tenant_id and ba.id = p_bank_account_id and ba.is_active) x;
  if b is null then raise exception 'bank account not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('bank_account', b,
    'lines', coalesce((select jsonb_agg(to_jsonb(l)) from (select id, txn_date, reference_no, description, credit_paise, debit_paise from public.bank_statement_lines
                         where tenant_id = p_tenant_id and bank_account_id = p_bank_account_id and match_status = 'unmatched' order by txn_date, id limit 1000) l), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(o)) from (select g.id, g.provider, g.provider_order_id, g.provider_payment_id, g.amount_paise, g.captured_at,
                                 nullif(g.metadata_json->>'fee_paise', '') as reported_fee_paise, nullif(g.metadata_json->>'tax_paise', '') as reported_tax_paise
                          from public.payment_gateway_orders g where g.tenant_id = p_tenant_id and g.status = 'captured'
                           and not exists (select 1 from public.reconciliation_matches m where m.tenant_id = g.tenant_id and m.gateway_order_id = g.id) order by g.captured_at, g.id limit 2000) o), '[]'::jsonb));
end $$;

-- Writes what the deterministic matcher decided. Auto matches must add up exactly, and a failed settlement journal turns that line into an exception.
create function public.fin_recon_commit(p_tenant_id uuid, p_actor uuid, p_bank_account_id uuid, p_matches jsonb, p_exceptions jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m jsonb; x jsonb; v_line public.bank_statement_lines%rowtype; v_order public.payment_gateway_orders%rowtype; v_match uuid; v_j jsonb; v_ok integer := 0; v_exc integer := 0;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  for m in select * from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) loop
    begin
      select * into v_line from public.bank_statement_lines where id = (m->>'line_id')::uuid and tenant_id = p_tenant_id and bank_account_id = p_bank_account_id and match_status = 'unmatched' for update;
      if not found then raise exception 'line is not open for matching'; end if;
      select * into v_order from public.payment_gateway_orders where id = (m->>'order_id')::uuid and tenant_id = p_tenant_id and status = 'captured';
      if not found then raise exception 'order is not a captured payment of this school'; end if;
      if v_order.amount_paise <> (m->>'gross_paise')::bigint or v_line.credit_paise <> (m->>'settled_paise')::bigint
         or v_order.amount_paise <> v_line.credit_paise + (m->>'fee_paise')::bigint + (m->>'tax_paise')::bigint then
        raise exception 'amounts do not add up';
      end if;
      insert into public.reconciliation_matches (tenant_id, statement_line_id, gateway_order_id, gross_amount_paise, settled_amount_paise, gateway_fee_paise, tax_paise, variance_paise, match_mode, matched_by)
      values (p_tenant_id, v_line.id, v_order.id, v_order.amount_paise, v_line.credit_paise, (m->>'fee_paise')::bigint, (m->>'tax_paise')::bigint, 0, m->>'mode', p_actor) returning id into v_match;
      if m ? 'journal' and jsonb_typeof(m->'journal') = 'object' then
        v_j := public.post_journal_entry(p_tenant_id, (m->'journal'->>'entry_date')::date, 'gateway_settlement', v_line.id, m->'journal'->>'idempotency_key', m->'journal'->>'narration',
                                         m->'journal'->'lines', p_actor, nullif(m->'journal'->>'rule_version_id', '')::uuid);
        update public.reconciliation_matches set journal_entry_id = (v_j->>'entry_id')::uuid where id = v_match;
      end if;
      update public.bank_statement_lines set match_status = 'matched', exception_reason = null where id = v_line.id;
      v_ok := v_ok + 1;
    exception when others then
      update public.bank_statement_lines set match_status = 'exception', exception_reason = left('auto-match rolled back: ' || sqlerrm, 300)
       where id = (m->>'line_id')::uuid and tenant_id = p_tenant_id and match_status = 'unmatched';
      v_exc := v_exc + 1;
    end;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_exceptions, '[]'::jsonb)) loop
    update public.bank_statement_lines set match_status = 'exception', exception_reason = left(x->>'reason', 300)
     where id = (x->>'line_id')::uuid and tenant_id = p_tenant_id and bank_account_id = p_bank_account_id and match_status = 'unmatched';
    v_exc := v_exc + 1;
  end loop;
  update public.bank_statement_imports i set
    matched_lines = (select count(*) from public.bank_statement_lines l where l.tenant_id = i.tenant_id and l.import_id = i.id and l.match_status = 'matched'),
    exception_lines = (select count(*) from public.bank_statement_lines l where l.tenant_id = i.tenant_id and l.import_id = i.id and l.match_status = 'exception')
   where i.tenant_id = p_tenant_id and i.bank_account_id = p_bank_account_id;
  perform private.audit(p_tenant_id, 'finance.reconciliation_run', 'bank_account', p_bank_account_id::text, jsonb_build_object('matched', v_ok, 'exceptions', v_exc), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('matched', v_ok, 'exceptions', v_exc);
end $$;

create function public.fin_recon_resolve(p_tenant_id uuid, p_actor uuid, p_line_id uuid, p_action text, p_order_id uuid, p_fee_paise bigint, p_tax_paise bigint, p_note text, p_journal jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare l public.bank_statement_lines%rowtype; o public.payment_gateway_orders%rowtype; v_var bigint; v_match uuid; v_j jsonb; v_fee bigint := coalesce(p_fee_paise, 0); v_tax bigint := coalesce(p_tax_paise, 0);
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if p_note is null or length(btrim(p_note)) < 3 then raise exception 'a resolution note is required' using errcode = '22023'; end if;
  select * into l from public.bank_statement_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'statement line not found' using errcode = 'P0404'; end if;
  if l.match_status not in ('unmatched', 'exception') then raise exception 'line is already %', l.match_status using errcode = 'P0409'; end if;
  if p_action = 'match' then
    if l.credit_paise <= 0 then raise exception 'only a credit line can be matched to a payment' using errcode = '22023'; end if;
    select * into o from public.payment_gateway_orders where id = p_order_id and tenant_id = p_tenant_id and status = 'captured';
    if not found then raise exception 'captured payment not found' using errcode = 'P0404'; end if;
    if exists (select 1 from public.reconciliation_matches where tenant_id = p_tenant_id and gateway_order_id = o.id) then raise exception 'that payment is already reconciled' using errcode = 'P0409'; end if;
    v_var := o.amount_paise - l.credit_paise - v_fee - v_tax;
    insert into public.reconciliation_matches (tenant_id, statement_line_id, gateway_order_id, gross_amount_paise, settled_amount_paise, gateway_fee_paise, tax_paise, variance_paise, match_mode, resolution_note, matched_by)
    values (p_tenant_id, l.id, o.id, o.amount_paise, l.credit_paise, v_fee, v_tax, v_var, 'human_verified', btrim(p_note), p_actor) returning id into v_match;
    if p_journal is not null and jsonb_typeof(p_journal) = 'object' then
      v_j := public.post_journal_entry(p_tenant_id, (p_journal->>'entry_date')::date, 'gateway_settlement', l.id, p_journal->>'idempotency_key', p_journal->>'narration', p_journal->'lines', p_actor, nullif(p_journal->>'rule_version_id', '')::uuid);
      update public.reconciliation_matches set journal_entry_id = (v_j->>'entry_id')::uuid where id = v_match;
    end if;
    update public.bank_statement_lines set match_status = 'matched', exception_reason = null where id = l.id;
  elsif p_action = 'exception' then
    update public.bank_statement_lines set match_status = 'exception', exception_reason = left(btrim(p_note), 300) where id = l.id;
  elsif p_action = 'ignore' then
    update public.bank_statement_lines set match_status = 'ignored', exception_reason = left(btrim(p_note), 300) where id = l.id;
  else
    raise exception 'action must be match, exception or ignore' using errcode = '22023';
  end if;
  update public.bank_statement_imports i set
    matched_lines = (select count(*) from public.bank_statement_lines x where x.tenant_id = i.tenant_id and x.import_id = i.id and x.match_status = 'matched'),
    exception_lines = (select count(*) from public.bank_statement_lines x where x.tenant_id = i.tenant_id and x.import_id = i.id and x.match_status = 'exception')
   where i.tenant_id = p_tenant_id and i.id = l.import_id;
  perform private.audit(p_tenant_id, 'finance.reconciliation_resolved', 'bank_statement_line', l.id::text,
    jsonb_build_object('action', p_action, 'variance_paise', v_var, 'note', left(btrim(p_note), 200)), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.bank_statement_lines x where x.id = l.id) || jsonb_build_object('variance_paise', v_var);
end $$;

create function public.fin_recon_lines_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select l.id, l.bank_account_id, l.txn_date, l.reference_no, l.description, l.credit_paise, l.debit_paise, l.match_status, l.exception_reason,
           m.gateway_order_id, m.gross_amount_paise, m.gateway_fee_paise, m.tax_paise, m.variance_paise, m.match_mode
      from public.bank_statement_lines l left join public.reconciliation_matches m on m.tenant_id = l.tenant_id and m.statement_line_id = l.id
     where l.tenant_id = p_tenant_id and (not f ? 'bank_account_id' or l.bank_account_id = (f->>'bank_account_id')::uuid) and (not f ? 'match_status' or l.match_status = f->>'match_status')
     order by l.txn_date desc, l.id limit greatest(least(coalesce(p_limit, 100), 500), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.fin_year_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_years_list(uuid) from public, anon, authenticated;
revoke all on function public.fin_period_set_status(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.fin_coa_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_coa_seed(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fin_accounts_list(uuid) from public, anon, authenticated;
revoke all on function public.post_journal_entry(uuid, date, text, uuid, text, text, jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reverse_journal_entry(uuid, uuid, date, text, uuid) from public, anon, authenticated;
revoke all on function public.fin_journals_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fin_ledger(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fin_statement_lines(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.fin_revenue_data(uuid, date, date, date) from public, anon, authenticated;
revoke all on function public.fin_bank_account_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_bank_accounts_list(uuid) from public, anon, authenticated;
revoke all on function public.fin_import_statement(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.fin_recon_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_recon_commit(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fin_recon_resolve(uuid, uuid, uuid, text, uuid, bigint, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.fin_recon_lines_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.fin_year_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_years_list(uuid) to service_role;
grant execute on function public.fin_period_set_status(uuid, uuid, uuid, text) to service_role;
grant execute on function public.fin_coa_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_coa_seed(uuid, uuid, jsonb, jsonb) to service_role;
grant execute on function public.fin_accounts_list(uuid) to service_role;
grant execute on function public.post_journal_entry(uuid, date, text, uuid, text, text, jsonb, uuid, uuid) to service_role;
grant execute on function public.reverse_journal_entry(uuid, uuid, date, text, uuid) to service_role;
grant execute on function public.fin_journals_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.fin_ledger(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.fin_statement_lines(uuid, uuid, date) to service_role;
grant execute on function public.fin_revenue_data(uuid, date, date, date) to service_role;
grant execute on function public.fin_bank_account_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_bank_accounts_list(uuid) to service_role;
grant execute on function public.fin_import_statement(uuid, uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.fin_recon_context(uuid, uuid) to service_role;
grant execute on function public.fin_recon_commit(uuid, uuid, uuid, jsonb, jsonb) to service_role;
grant execute on function public.fin_recon_resolve(uuid, uuid, uuid, text, uuid, bigint, bigint, text, jsonb) to service_role;
grant execute on function public.fin_recon_lines_list(uuid, jsonb, integer, integer) to service_role;
