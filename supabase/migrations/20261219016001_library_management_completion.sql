-- Module 16 completion (remediated). library_books and library_loans stay the canonical catalogue and circulation records.
-- Input: the audited, uncommitted Fusion migration (sha256 8e3b4f83...c68d). Every audit finding is addressed here or in 20261219016002.
-- Part 1 (this file): schema, RLS, helpers, circulation core. Part 2 (…016002): fines, Module 11 collection, digital licences, acquisition, no-dues.
--
-- Lock order used by EVERY function below and in …016002 (this is what prevents deadlocks):
--   1. library_books row (always first)   2. borrower advisory lock   3. library_reservations row   4. library_copies row
--   5. library_loans row                   6. fine disputes / fine collections / acquisition rows
-- A function that starts from a loan or reservation id reads it WITHOUT a lock to learn the book, locks the book, then locks the row and re-checks it.

-- ---------------------------------------------------------------------------
-- Additive keys on the existing procurement tables (Module 17 schema): composite foreign keys need a (tenant_id, id) unique key on the parent.
-- ---------------------------------------------------------------------------
alter table public.purchase_indent_lines add constraint purchase_indent_lines_tenant_id_id unique (tenant_id, id);
alter table public.goods_receipt_lines add constraint goods_receipt_lines_tenant_id_id unique (tenant_id, id);

alter table public.library_books
  add column authors text[] not null default '{}',
  add column edition text,
  add column classification_code text,
  add column description text,
  add column subjects text[] not null default '{}',
  add column publication_year smallint,
  add column minimum_stock_level integer not null default 1,
  add column next_copy_seq integer not null default 0,
  add column replacement_cost_paise bigint;
alter table public.library_books
  add constraint library_books_publication_year_check check (publication_year is null or publication_year between 1000 and 9999),
  add constraint library_books_minimum_stock_check check (minimum_stock_level >= 0),
  add constraint library_books_replacement_cost_check check (replacement_cost_paise is null or replacement_cost_paise between 0 and 10000000);
create index library_books_tenant_isbn_idx on public.library_books (tenant_id, isbn) where isbn is not null;
create index library_books_search_idx on public.library_books (tenant_id, lower(title), lower(coalesce(author, '')), lower(coalesce(publisher, '')));

create table public.library_copies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  book_id uuid not null,
  accession_no text not null,
  barcode text,
  status text not null default 'available' check (status in ('available', 'issued', 'reserved', 'lost', 'damaged', 'missing', 'retired')),
  shelf_location text,
  last_verified_at timestamptz,
  acquisition_receipt_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_copies_tenant_id_id unique (tenant_id, id),
  constraint library_copies_tenant_accession_unique unique (tenant_id, accession_no),
  constraint library_copies_accession_not_blank check (length(btrim(accession_no)) > 0),
  constraint library_copies_barcode_not_blank check (barcode is null or length(btrim(barcode)) > 0),
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete restrict
);
create unique index library_copies_tenant_barcode_unique on public.library_copies (tenant_id, barcode) where barcode is not null;
create index library_copies_book_status_idx on public.library_copies (tenant_id, book_id, status, accession_no);

alter table public.library_loans
  add column idempotency_key text,
  add column renewals_count integer not null default 0,
  add column updated_by uuid,
  add column copy_id uuid,
  add constraint library_loans_tenant_id_id_unique unique (tenant_id, id),
  add constraint library_loans_copy_fk foreign key (tenant_id, copy_id) references public.library_copies(tenant_id, id) on delete restrict;
alter table public.library_loans
  add constraint library_loans_renewals_nonnegative check (renewals_count >= 0),
  add constraint library_loans_idempotency_key_check check (idempotency_key is null or length(btrim(idempotency_key)) > 0);
create unique index library_loans_idempotency_unique on public.library_loans (tenant_id, idempotency_key) where idempotency_key is not null;
create index library_loans_copy_idx on public.library_loans (tenant_id, copy_id) where copy_id is not null;

alter table public.library_reservations
  add column copy_id uuid,
  add column idempotency_key text,
  add column updated_at timestamptz not null default now(),
  add constraint library_reservations_copy_fk foreign key (tenant_id, copy_id) references public.library_copies(tenant_id, id) on delete set null (copy_id),
  add constraint library_reservations_idempotency_check check (idempotency_key is null or length(btrim(idempotency_key)) > 0),
  add constraint library_reservations_tenant_id_id unique (tenant_id, id);
create unique index library_reservations_idempotency_unique on public.library_reservations (tenant_id, idempotency_key) where idempotency_key is not null;
-- one live reservation per borrower and book, enforced by the database and not only by the function
create unique index library_reservations_one_live_student on public.library_reservations (tenant_id, book_id, student_id)
  where student_id is not null and status in ('queued', 'ready_for_pickup');
create unique index library_reservations_one_live_staff on public.library_reservations (tenant_id, book_id, staff_id)
  where staff_id is not null and status in ('queued', 'ready_for_pickup');

create table public.library_borrowing_policies (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  student_max_active_loans integer not null default 3,
  staff_max_active_loans integer not null default 5,
  loan_period_days integer not null default 14,
  renewal_period_days integer not null default 14,
  max_renewals integer not null default 1,
  fine_per_day_paise bigint not null default 500,
  grace_days integer not null default 0,
  max_fine_paise bigint,
  history_retention_years integer not null default 7,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint library_policy_limits_check check (
    student_max_active_loans between 1 and 20 and staff_max_active_loans between 1 and 20
    and loan_period_days between 1 and 365 and renewal_period_days between 1 and 365
    and max_renewals between 0 and 20 and fine_per_day_paise between 0 and 100000
    and grace_days between 0 and 30 and (max_fine_paise is null or max_fine_paise >= 0)
    and history_retention_years between 1 and 30
  ),
  primary key (tenant_id)
);
insert into public.library_borrowing_policies (tenant_id) select id from public.tenants on conflict (tenant_id) do nothing;

-- Adapters for dependencies owned by other modules. Every adapter starts UNAVAILABLE and the code that depends on it fails closed.
create table public.library_adapters (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  adapter_key text not null check (adapter_key in ('guardian_access', 'fee_collection', 'notification', 'storage')),
  status text not null default 'unavailable' check (status in ('unavailable', 'available')),
  contract_version text not null default 'v1' check (contract_version ~ '^v[0-9]{1,2}$'),
  config jsonb not null default '{}' check (jsonb_typeof(config) = 'object'),
  note text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, adapter_key)
);

create table public.library_circulation_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  loan_id uuid not null,
  action text not null,
  actor_id uuid,
  actor_role text,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, loan_id) references public.library_loans(tenant_id, id) on delete cascade,
  constraint library_circulation_history_before_object check (before_json is null or jsonb_typeof(before_json) = 'object'),
  constraint library_circulation_history_after_object check (after_json is null or jsonb_typeof(after_json) = 'object')
);
create index library_circulation_history_loan_idx on public.library_circulation_history (tenant_id, loan_id, created_at desc);

create table public.library_renewal_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  loan_id uuid not null,
  idempotency_key text not null,
  previous_due_on date not null,
  new_due_on date not null,
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, loan_id) references public.library_loans(tenant_id, id) on delete cascade,
  constraint library_renewal_key_not_blank check (length(btrim(idempotency_key)) > 0),
  constraint library_renewal_new_due_check check (new_due_on > previous_due_on),
  constraint library_renewal_key_unique unique (tenant_id, loan_id, idempotency_key)
);
create index library_renewal_requests_loan_idx on public.library_renewal_requests (tenant_id, loan_id, created_at desc);

create table public.library_fine_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  loan_id uuid not null,
  action text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  actor_id uuid,
  reason text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (tenant_id, loan_id) references public.library_loans(tenant_id, id) on delete cascade,
  constraint library_fine_history_metadata_object check (jsonb_typeof(metadata) = 'object')
);
create index library_fine_history_loan_idx on public.library_fine_history (tenant_id, loan_id, created_at desc);

create table public.library_fine_disputes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  loan_id uuid not null,
  disputed_by uuid not null references auth.users(id),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  resolved_by uuid references auth.users(id),
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (tenant_id, loan_id) references public.library_loans(tenant_id, id) on delete cascade,
  constraint library_fine_disputes_reason_not_blank check (length(btrim(reason)) >= 3),
  constraint library_fine_disputes_resolution check ((status = 'pending' and resolved_by is null and resolved_at is null) or (status <> 'pending' and resolved_by is not null and resolved_at is not null and resolved_by <> disputed_by))
);
create unique index library_fine_disputes_one_open_idx on public.library_fine_disputes (tenant_id, loan_id) where status = 'pending';
create index library_fine_disputes_status_idx on public.library_fine_disputes (tenant_id, status, created_at);

-- Module 11 collection hand-off. A row is queued by the library, claimed by the fee module's worker only when that adapter is available,
-- and completed with the fee request that was actually raised. Nothing here invents a fee request.
create table public.library_fine_collections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  loan_id uuid not null,
  student_id uuid not null,
  fee_request_id uuid unique references public.fee_collect_requests(id),
  amount_paise bigint not null check (amount_paise > 0),
  status text not null default 'queued' check (status in ('queued', 'requested', 'paid', 'cancelled')),
  idempotency_key text not null check (length(btrim(idempotency_key)) > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_fine_collections_tenant_id_id unique (tenant_id, id),
  constraint library_fine_collections_key_unique unique (tenant_id, idempotency_key),
  constraint library_fine_collections_paid_needs_fee check (status <> 'paid' or fee_request_id is not null),
  foreign key (tenant_id, loan_id) references public.library_loans(tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students(tenant_id, id)
);
create unique index library_fine_collections_one_active_idx on public.library_fine_collections (tenant_id, loan_id) where status in ('queued', 'requested');

create table public.library_digital_licenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  book_id uuid not null,
  license_reference text not null,
  starts_on date not null,
  ends_on date,
  max_accesses_per_user_day integer not null default 20,
  allowed_borrower_types text[] not null default array['student', 'staff'],
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_digital_licenses_tenant_id_id_unique unique (tenant_id, id),
  constraint library_digital_licenses_tenant_book_ref unique (tenant_id, book_id, license_reference),
  constraint library_digital_licenses_ref_not_blank check (length(btrim(license_reference)) between 1 and 120),
  constraint library_digital_licenses_access_limit check (max_accesses_per_user_day between 1 and 500),
  constraint library_digital_licenses_dates check (ends_on is null or ends_on >= starts_on),
  constraint library_digital_licenses_borrowers check (allowed_borrower_types <@ array['student', 'staff']::text[] and cardinality(allowed_borrower_types) > 0),
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete cascade
);
create index library_digital_licenses_active_idx on public.library_digital_licenses (tenant_id, book_id, active, ends_on);

create table public.library_digital_access_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  license_id uuid not null,
  book_id uuid not null,
  user_id uuid not null references auth.users(id),
  borrower_type text not null check (borrower_type in ('student', 'staff')),
  borrower_id uuid not null,
  accessed_at timestamptz not null default now(),
  foreign key (tenant_id, license_id) references public.library_digital_licenses(tenant_id, id) on delete cascade,
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete cascade
);
create index library_digital_access_daily_idx on public.library_digital_access_logs (tenant_id, license_id, user_id, accessed_at desc);

create table public.library_stocktakes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  book_id uuid not null,
  conducted_by uuid not null references auth.users(id),
  observed_count integer not null check (observed_count >= 0),
  missing_count integer not null check (missing_count >= 0),
  recovered_count integer not null check (recovered_count >= 0),
  discrepancies_json jsonb not null default '[]',
  created_at timestamptz not null default now(),
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete restrict,
  constraint library_stocktakes_discrepancies_array check (jsonb_typeof(discrepancies_json) in ('array', 'object'))
);
create index library_stocktakes_book_idx on public.library_stocktakes (tenant_id, book_id, created_at desc);

-- Reported by the stock backfill and by library_reconcile_stock_v1: nothing is changed or dropped without a row here.
create table public.library_stock_discrepancies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  book_id uuid not null,
  kind text not null check (kind in ('accession_conflict', 'legacy_copies_created', 'count_changed', 'loan_without_copy', 'copy_state_inconsistent')),
  subject_key text not null,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  status text not null default 'open' check (status in ('open', 'acknowledged')),
  acknowledged_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint library_stock_discrepancies_unique unique (tenant_id, book_id, kind, subject_key),
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete cascade
);
create index library_stock_discrepancies_status_idx on public.library_stock_discrepancies (tenant_id, status, created_at);

-- Events that could not be emitted at once. Lending never fails because the notification module is down.
create table public.library_event_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  idempotency_key text not null,
  status text not null default 'pending' check (status in ('pending', 'sent')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint library_event_outbox_key unique (tenant_id, idempotency_key)
);
create index library_event_outbox_pending_idx on public.library_event_outbox (tenant_id, created_at) where status = 'pending';

create table public.library_acquisition_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  procurement_indent_id uuid not null,
  requested_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending', 'partially_received', 'received')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_acquisition_requests_tenant_id_id unique (tenant_id, id),
  constraint library_acquisition_indent_unique unique (tenant_id, procurement_indent_id),
  foreign key (tenant_id, procurement_indent_id) references public.purchase_indents(tenant_id, id) on delete restrict
);
create table public.library_acquisition_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  book_id uuid not null,
  purchase_indent_line_id uuid not null,
  item_code text not null check (length(btrim(item_code)) > 0),
  requested_copies integer not null check (requested_copies > 0),
  received_copies integer not null default 0 check (received_copies >= 0 and received_copies <= requested_copies),
  constraint library_acquisition_items_tenant_id_id unique (tenant_id, id),
  constraint library_acquisition_item_line_unique unique (tenant_id, purchase_indent_line_id),
  constraint library_acquisition_item_book_unique unique (tenant_id, request_id, book_id),
  foreign key (tenant_id, request_id) references public.library_acquisition_requests(tenant_id, id) on delete cascade,
  foreign key (tenant_id, book_id) references public.library_books(tenant_id, id) on delete restrict,
  foreign key (tenant_id, purchase_indent_line_id) references public.purchase_indent_lines(tenant_id, id) on delete restrict
);
create table public.library_acquisition_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  acquisition_item_id uuid not null,
  goods_receipt_line_id uuid not null,
  accepted_copies integer not null check (accepted_copies >= 0),
  received_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint library_acquisition_receipts_tenant_id_id unique (tenant_id, id),
  constraint library_acquisition_receipt_line_unique unique (tenant_id, goods_receipt_line_id),
  foreign key (tenant_id, acquisition_item_id) references public.library_acquisition_items(tenant_id, id) on delete cascade,
  foreign key (tenant_id, goods_receipt_line_id) references public.goods_receipt_lines(tenant_id, id) on delete restrict
);
alter table public.library_copies add constraint library_copies_receipt_fk
  foreign key (tenant_id, acquisition_receipt_id) references public.library_acquisition_receipts(tenant_id, id) on delete set null (acquisition_receipt_id);

-- ---------------------------------------------------------------------------
-- Row level security, privileges. Every write goes through a SECURITY DEFINER function; authenticated users only read, and only what they may see.
-- ---------------------------------------------------------------------------
alter table public.library_copies enable row level security;
alter table public.library_copies force row level security;
revoke all on public.library_copies from public, anon, authenticated, service_role;
grant select on public.library_copies to service_role;
alter table public.library_borrowing_policies enable row level security;
alter table public.library_borrowing_policies force row level security;
revoke all on public.library_borrowing_policies from public, anon, authenticated, service_role;
grant select on public.library_borrowing_policies to service_role;
alter table public.library_adapters enable row level security;
alter table public.library_adapters force row level security;
revoke all on public.library_adapters from public, anon, authenticated, service_role;
grant select on public.library_adapters to service_role;
alter table public.library_circulation_history enable row level security;
alter table public.library_circulation_history force row level security;
revoke all on public.library_circulation_history from public, anon, authenticated, service_role;
grant select on public.library_circulation_history to service_role;
alter table public.library_renewal_requests enable row level security;
alter table public.library_renewal_requests force row level security;
revoke all on public.library_renewal_requests from public, anon, authenticated, service_role;
grant select on public.library_renewal_requests to service_role;
alter table public.library_fine_history enable row level security;
alter table public.library_fine_history force row level security;
revoke all on public.library_fine_history from public, anon, authenticated, service_role;
grant select on public.library_fine_history to service_role;
alter table public.library_fine_disputes enable row level security;
alter table public.library_fine_disputes force row level security;
revoke all on public.library_fine_disputes from public, anon, authenticated, service_role;
grant select on public.library_fine_disputes to service_role;
alter table public.library_fine_collections enable row level security;
alter table public.library_fine_collections force row level security;
revoke all on public.library_fine_collections from public, anon, authenticated, service_role;
grant select on public.library_fine_collections to service_role;
alter table public.library_digital_licenses enable row level security;
alter table public.library_digital_licenses force row level security;
revoke all on public.library_digital_licenses from public, anon, authenticated, service_role;
grant select on public.library_digital_licenses to service_role;
alter table public.library_digital_access_logs enable row level security;
alter table public.library_digital_access_logs force row level security;
revoke all on public.library_digital_access_logs from public, anon, authenticated, service_role;
grant select on public.library_digital_access_logs to service_role;
alter table public.library_stocktakes enable row level security;
alter table public.library_stocktakes force row level security;
revoke all on public.library_stocktakes from public, anon, authenticated, service_role;
grant select on public.library_stocktakes to service_role;
alter table public.library_stock_discrepancies enable row level security;
alter table public.library_stock_discrepancies force row level security;
revoke all on public.library_stock_discrepancies from public, anon, authenticated, service_role;
grant select on public.library_stock_discrepancies to service_role;
alter table public.library_event_outbox enable row level security;
alter table public.library_event_outbox force row level security;
revoke all on public.library_event_outbox from public, anon, authenticated, service_role;
grant select on public.library_event_outbox to service_role;
alter table public.library_acquisition_requests enable row level security;
alter table public.library_acquisition_requests force row level security;
revoke all on public.library_acquisition_requests from public, anon, authenticated, service_role;
grant select on public.library_acquisition_requests to service_role;
alter table public.library_acquisition_items enable row level security;
alter table public.library_acquisition_items force row level security;
revoke all on public.library_acquisition_items from public, anon, authenticated, service_role;
grant select on public.library_acquisition_items to service_role;
alter table public.library_acquisition_receipts enable row level security;
alter table public.library_acquisition_receipts force row level security;
revoke all on public.library_acquisition_receipts from public, anon, authenticated, service_role;
grant select on public.library_acquisition_receipts to service_role;
-- Only the owner-run functions write these tables. The service role keeps its existing write grants on the original three tables.
grant select on public.library_copies, public.library_borrowing_policies, public.library_circulation_history, public.library_renewal_requests, public.library_fine_history,
  public.library_fine_disputes, public.library_fine_collections, public.library_digital_licenses, public.library_digital_access_logs, public.library_stocktakes,
  public.library_stock_discrepancies, public.library_acquisition_requests, public.library_acquisition_items, public.library_acquisition_receipts to authenticated;
-- A loan is a financial and audit record: it is removed only by library_loan_purge_v1 after the retention period.
revoke delete on public.library_loans from service_role;

create policy library_copies_select_office on public.library_copies for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_borrowing_policies_select_member on public.library_borrowing_policies for select to authenticated using (private.is_tenant_member(tenant_id));
create policy library_circulation_history_select_office on public.library_circulation_history for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_renewal_requests_select_related on public.library_renewal_requests for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_renewal_requests.tenant_id and l.id = library_renewal_requests.loan_id
    and ((l.student_id is not null and private.is_guardian_of(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
create policy library_fine_history_select_related on public.library_fine_history for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_history.tenant_id and l.id = library_fine_history.loan_id
    and ((l.student_id is not null and private.is_guardian_of(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
create policy library_fine_disputes_select_related on public.library_fine_disputes for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_disputes.tenant_id and l.id = library_fine_disputes.loan_id
    and ((l.student_id is not null and private.is_guardian_of(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
create policy library_fine_collections_select_related on public.library_fine_collections for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_collections.tenant_id and l.id = library_fine_collections.loan_id
    and l.student_id is not null and (private.is_guardian_of(l.tenant_id, l.student_id)
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
create policy library_digital_licenses_select_office on public.library_digital_licenses for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_digital_access_logs_select_related on public.library_digital_access_logs for select to authenticated
  using (user_id = (select auth.uid()) or private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy library_stocktakes_select_office on public.library_stocktakes for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_stock_discrepancies_select_office on public.library_stock_discrepancies for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy library_acquisition_requests_select_office on public.library_acquisition_requests for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_acquisition_items_select_office on public.library_acquisition_items for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));
create policy library_acquisition_receipts_select_office on public.library_acquisition_receipts for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant']));

-- ---------------------------------------------------------------------------
-- Helpers (private)
-- ---------------------------------------------------------------------------
create function private.library_require_actor(p_tenant_id uuid, p_actor_id uuid, p_roles text[]) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is null or (p_roles is not null and not (v_role = any(p_roles))) then
    raise exception 'active authorized library membership required' using errcode = '42501';
  end if;
  return v_role;
end $$;
revoke all on function private.library_require_actor(uuid, uuid, text[]) from public, anon, authenticated;

create function private.library_adapter_up(p_tenant_id uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.status = 'available' from public.library_adapters a where a.tenant_id = p_tenant_id and a.adapter_key = p_key), false)
$$;
revoke all on function private.library_adapter_up(uuid, text) from public, anon, authenticated;

-- Guardian access to a child's library actions. Fails closed:
--  1. the caller must be an active parent member with a guardian record linked to the child, AND
--  2. the Module 4 contract (guardian-access.v1, public.authorize_guardian_access) must be enabled for this school AND present AND return allowed.
-- Without Module 4 the answer is always false, so an unverified, disputed, suspended or court-restricted guardian can never act.
create function private.library_guardian_ok(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_cfg jsonb; v_cat text; v_res jsonb;
begin
  if p_student_id is null then return false; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' and m.role::text = 'parent') then return false; end if;
  if not exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                  where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor_id) then return false; end if;
  if not private.library_adapter_up(p_tenant_id, 'guardian_access') then return false; end if;
  if pg_catalog.to_regprocedure('public.authorize_guardian_access(uuid,uuid,uuid,text,text)') is null then return false; end if;
  select config into v_cfg from public.library_adapters where tenant_id = p_tenant_id and adapter_key = 'guardian_access';
  v_cat := coalesce(v_cfg ->> 'category', 'homework');
  begin
    execute 'select public.authorize_guardian_access($1,$2,$3,$4,$5)' into v_res using p_tenant_id, p_actor_id, p_student_id, v_cat, 'library self-service';
  exception when others then return false;
  end;
  return coalesce((v_res ->> 'allowed')::boolean, false);
end $$;
revoke all on function private.library_guardian_ok(uuid, uuid, uuid) from public, anon, authenticated;

create function private.library_assert_borrower(p_tenant_id uuid, p_actor_id uuid, p_borrower_type text, p_student_id uuid, p_staff_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if v_role in ('super_admin','principal','admin_staff','accountant') then return; end if;
  if p_borrower_type = 'student' and p_student_id is not null then
    if v_role = 'student' and exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = p_actor_id) then return; end if;
    if v_role = 'parent' and private.library_guardian_ok(p_tenant_id, p_actor_id, p_student_id) then return; end if;
  elsif p_borrower_type = 'staff' and p_staff_id is not null and v_role = 'teacher'
    and exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = p_staff_id and s.user_id = p_actor_id) then return;
  end if;
  raise exception 'library action is outside the caller''s borrower scope' using errcode = '42501';
end $$;
revoke all on function private.library_assert_borrower(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;

-- Never fails the caller: an event that cannot be emitted is parked in the outbox and retried by library_outbox_dispatch_v1.
create function private.library_emit_v1(p_tenant_id uuid, p_event_type text, p_payload jsonb, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.to_regprocedure('public.emit_domain_event(uuid,text,jsonb,text)') is null then raise exception 'adapter unavailable'; end if;
  execute 'select public.emit_domain_event($1,$2,$3,$4)' using p_tenant_id, p_event_type, coalesce(p_payload, '{}'::jsonb), p_key;
exception when others then
  insert into public.library_event_outbox (tenant_id, event_type, payload, idempotency_key, attempts, last_error)
  values (p_tenant_id, p_event_type, coalesce(p_payload, '{}'::jsonb), p_key, 1, left(sqlerrm, 200))
  on conflict (tenant_id, idempotency_key) do nothing;
end $$;
revoke all on function private.library_emit_v1(uuid, text, jsonb, text) from public, anon, authenticated;

create function private.library_audit(p_tenant_id uuid, p_actor_id uuid, p_role text, p_action text, p_type text, p_id text, p_meta jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, p_role, p_action, p_type, p_id, coalesce(p_meta, '{}'::jsonb))
$$;
revoke all on function private.library_audit(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- Strict integer from a JSON patch: a wrong type is a 22023 validation error, not an unmapped cast failure.
create function private.library_patch_int(p_patch jsonb, p_key text, p_min bigint, p_max bigint) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p_patch -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]{1,15}$' then raise exception '% must be a whole number', p_key using errcode = '22023'; end if;
  if (v #>> '{}')::bigint < p_min or (v #>> '{}')::bigint > p_max then raise exception '% is out of range', p_key using errcode = '22023'; end if;
  return (v #>> '{}')::bigint;
end $$;
revoke all on function private.library_patch_int(jsonb, text, bigint, bigint) from public, anon, authenticated;

create function private.library_patch_text_array(p_patch jsonb, p_key text) returns text[]
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_patch -> p_key) <> 'array' then raise exception '% must be a list of text values', p_key using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_patch -> p_key) e where jsonb_typeof(e) <> 'string') then raise exception '% must be a list of text values', p_key using errcode = '22023'; end if;
  return array(select jsonb_array_elements_text(p_patch -> p_key));
end $$;
revoke all on function private.library_patch_text_array(jsonb, text) from public, anon, authenticated;

-- Next free accession number for a book. The counter only grows (retired copies keep their numbers), and the loop skips any number already used in the school.
-- The caller holds the book row lock.
create function private.library_next_accession(p_tenant_id uuid, p_book_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_seq integer; v_acc text;
begin
  loop
    update public.library_books set next_copy_seq = next_copy_seq + 1 where tenant_id = p_tenant_id and id = p_book_id returning next_copy_seq into v_seq;
    if v_seq is null then raise exception 'book not found' using errcode = 'P0404'; end if;
    v_acc := 'LIB-' || left(p_book_id::text, 8) || '-' || lpad(v_seq::text, 5, '0');
    exit when not exists (select 1 from public.library_copies where tenant_id = p_tenant_id and accession_no = v_acc);
  end loop;
  return v_acc;
end $$;
revoke all on function private.library_next_accession(uuid, uuid) from public, anon, authenticated;

create function private.library_recount(p_tenant_id uuid, p_book_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.library_books b set
    total_copies = (select count(*)::integer from public.library_copies c where c.tenant_id = b.tenant_id and c.book_id = b.id and c.status <> 'retired'),
    available_copies = (select count(*)::integer from public.library_copies c where c.tenant_id = b.tenant_id and c.book_id = b.id and c.status = 'available'),
    updated_at = now()
  where b.tenant_id = p_tenant_id and b.id = p_book_id
$$;
revoke all on function private.library_recount(uuid, uuid) from public, anon, authenticated;

-- A book inserted through any path gets its physical copies. Copies that are not available are recorded as missing and reported.
create function private.library_seed_copies_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i integer;
begin
  for i in 1..new.total_copies loop
    insert into public.library_copies (tenant_id, book_id, accession_no, status, shelf_location)
    values (new.tenant_id, new.id, private.library_next_accession(new.tenant_id, new.id), case when i <= new.available_copies then 'available' else 'missing' end, new.shelf_location);
  end loop;
  return null;
end $$;
revoke all on function private.library_seed_copies_trigger() from public, anon, authenticated;
create trigger library_book_seed_copies after insert on public.library_books for each row execute function private.library_seed_copies_trigger();

create function private.library_circulation_history_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_action text; v_actor uuid; v_role text;
begin
  if tg_op = 'INSERT' then v_action := 'loan.issued';
  elsif old.due_on is distinct from new.due_on then v_action := 'loan.renewed';
  elsif old.status is distinct from new.status then v_action := 'loan.' || new.status;
  elsif old.fine_status is distinct from new.fine_status then v_action := 'loan.fine_' || new.fine_status;
  else v_action := 'loan.updated'; end if;
  v_actor := coalesce(new.updated_by, new.returned_to, new.fine_waived_by, new.issued_by);
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = new.tenant_id and m.user_id = v_actor limit 1;
  insert into public.library_circulation_history (tenant_id, loan_id, action, actor_id, actor_role, before_json, after_json)
  values (new.tenant_id, new.id, v_action, v_actor, v_role, case when tg_op = 'INSERT' then null else to_jsonb(old) end, to_jsonb(new));
  return null;
end $$;
revoke all on function private.library_circulation_history_trigger() from public, anon, authenticated;
create trigger library_loan_history after insert or update on public.library_loans for each row execute function private.library_circulation_history_trigger();

-- Append-only: rows can never be updated. A loan-linked history row can be deleted only because its loan is already gone (cascade from
-- library_loan_purge_v1); any direct delete of a history row is refused.
create function private.library_loan_history_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.library_loans l where l.tenant_id = old.tenant_id and l.id = old.loan_id) then return old; end if;
  raise exception 'Library history records are append-only' using errcode = '42501';
end $$;
revoke all on function private.library_loan_history_guard() from public, anon, authenticated;
create function private.library_append_only_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Library audit records are append-only' using errcode = '42501';
end $$;
revoke all on function private.library_append_only_guard() from public, anon, authenticated;
create trigger library_circulation_history_append_only before update or delete on public.library_circulation_history for each row execute function private.library_loan_history_guard();
create trigger library_fine_history_append_only before update or delete on public.library_fine_history for each row execute function private.library_loan_history_guard();
create trigger library_renewal_requests_append_only before update or delete on public.library_renewal_requests for each row execute function private.library_loan_history_guard();
create trigger library_stocktakes_append_only before update or delete on public.library_stocktakes for each row execute function private.library_append_only_guard();
create trigger library_acquisition_receipts_append_only before update or delete on public.library_acquisition_receipts for each row execute function private.library_append_only_guard();
create trigger library_digital_access_logs_append_only before update or delete on public.library_digital_access_logs for each row execute function private.library_append_only_guard();

-- ---------------------------------------------------------------------------
-- Stock reconciliation: used by the backfill below and re-runnable on demand. Idempotent; reports every change and never drops a copy silently.
-- ---------------------------------------------------------------------------
create function private.library_reconcile_stock(p_tenant_id uuid, p_book_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.library_books%rowtype; r record; v_before_total integer; v_before_avail integer; v_made integer := 0; v_conf integer := 0; v_missing integer := 0;
  v_target integer; v_have integer; v_have_avail integer; v_need_avail integer; v_i integer; v_open integer; v_changed boolean := false; v_owner uuid;
begin
  select * into b from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  v_before_total := b.total_copies; v_before_avail := b.available_copies;
  -- 1. one copy per accession number that history shows for this book
  for r in select distinct on (accession_no) accession_no, status, id from public.library_loans where tenant_id = p_tenant_id and book_id = p_book_id
            order by accession_no, issued_on desc, created_at desc, id desc loop
    -- one accession number can only belong to one book: the book with the open loan wins, otherwise the one with the latest loan, then the lowest id.
    -- The rule does not depend on which book is reconciled first, so the result is the same on every run and every order.
    select l2.book_id into v_owner from public.library_loans l2 where l2.tenant_id = p_tenant_id and l2.accession_no = r.accession_no
     order by (l2.status = 'issued') desc, l2.issued_on desc, l2.created_at desc, l2.book_id limit 1;
    if v_owner <> p_book_id or exists (select 1 from public.library_copies c where c.tenant_id = p_tenant_id and c.accession_no = r.accession_no and c.book_id <> p_book_id) then
      v_conf := v_conf + 1;
      insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
      values (p_tenant_id, p_book_id, 'accession_conflict', r.accession_no, jsonb_build_object('accession_no', r.accession_no, 'note', 'accession number belongs to another book; no copy was created'))
      on conflict do nothing;
    elsif not exists (select 1 from public.library_copies c where c.tenant_id = p_tenant_id and c.accession_no = r.accession_no) then
      insert into public.library_copies (tenant_id, book_id, accession_no, status, shelf_location)
      values (p_tenant_id, p_book_id, r.accession_no, case r.status when 'issued' then 'issued' when 'lost' then 'lost' when 'damaged' then 'damaged' else 'available' end, b.shelf_location);
      v_made := v_made + 1;
    end if;
  end loop;
  -- 2. link open loans to their copy; flag any open loan whose copy is missing or in the wrong state
  update public.library_loans l set copy_id = c.id from public.library_copies c
   where l.tenant_id = p_tenant_id and l.book_id = p_book_id and l.copy_id is null and c.tenant_id = l.tenant_id and c.book_id = l.book_id and c.accession_no = l.accession_no;
  for r in select l.id, l.accession_no, c.status as copy_status from public.library_loans l left join public.library_copies c on c.tenant_id = l.tenant_id and c.id = l.copy_id
            where l.tenant_id = p_tenant_id and l.book_id = p_book_id and l.status = 'issued' loop
    if r.copy_status is null then
      insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details) values (p_tenant_id, p_book_id, 'loan_without_copy', r.id::text, jsonb_build_object('loan_id', r.id, 'accession_no', r.accession_no)) on conflict do nothing;
    elsif r.copy_status <> 'issued' then
      update public.library_copies set status = 'issued', updated_at = now() where tenant_id = p_tenant_id and accession_no = r.accession_no and book_id = p_book_id and status in ('available','reserved');
      insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details) values (p_tenant_id, p_book_id, 'copy_state_inconsistent', r.id::text, jsonb_build_object('loan_id', r.id, 'copy_status', r.copy_status)) on conflict do nothing;
    end if;
  end loop;
  -- 3. never fewer copies than the recorded total
  select count(*)::integer into v_have from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and status <> 'retired';
  v_target := greatest(b.total_copies, 0);
  if v_have < v_target then
    -- surplus copies are lendable only up to the availability the school had recorded; the rest are recorded as missing and reported
    select count(*)::integer into v_have_avail from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and status = 'available';
    v_need_avail := least(v_target - v_have, greatest(b.available_copies - v_have_avail, 0));
    for v_i in 1..(v_target - v_have) loop
      insert into public.library_copies (tenant_id, book_id, accession_no, status, shelf_location)
      values (p_tenant_id, p_book_id, 'LEGACY-' || left(p_book_id::text, 8) || '-' || lpad(private.library_next_accession_seq(p_tenant_id, p_book_id)::text, 5, '0'), case when v_i <= v_need_avail then 'available' else 'missing' end, b.shelf_location);
      v_made := v_made + 1;
    end loop;
    insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
    values (p_tenant_id, p_book_id, 'legacy_copies_created', (v_target - v_have)::text || ':' || v_have::text, jsonb_build_object('created', v_target - v_have, 'recorded_total', v_target)) on conflict do nothing;
  end if;
  -- 4. counts always come from the copies; a change is reported with before and after
  perform private.library_recount(p_tenant_id, p_book_id);
  select * into b from public.library_books where tenant_id = p_tenant_id and id = p_book_id;
  if b.total_copies <> v_before_total or b.available_copies <> v_before_avail then
    v_changed := true;
    insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
    values (p_tenant_id, p_book_id, 'count_changed', v_before_total::text || '/' || v_before_avail::text || '>' || b.total_copies::text || '/' || b.available_copies::text,
      jsonb_build_object('total_before', v_before_total, 'available_before', v_before_avail, 'total_after', b.total_copies, 'available_after', b.available_copies)) on conflict do nothing;
  end if;
  select count(*)::integer into v_open from public.library_stock_discrepancies where tenant_id = p_tenant_id and book_id = p_book_id and status = 'open';
  return jsonb_build_object('book_id', p_book_id, 'copies_created', v_made, 'accession_conflicts', v_conf, 'counts_changed', v_changed, 'open_discrepancies', v_open);
end $$;
revoke all on function private.library_reconcile_stock(uuid, uuid) from public, anon, authenticated;

-- LEGACY accession numbers use their own suffix space so they cannot collide with LIB- numbers.
create function private.library_next_accession_seq(p_tenant_id uuid, p_book_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_seq integer;
begin
  loop
    update public.library_books set next_copy_seq = next_copy_seq + 1 where tenant_id = p_tenant_id and id = p_book_id returning next_copy_seq into v_seq;
    exit when not exists (select 1 from public.library_copies where tenant_id = p_tenant_id and accession_no = 'LEGACY-' || left(p_book_id::text, 8) || '-' || lpad(v_seq::text, 5, '0'));
  end loop;
  return v_seq;
end $$;
revoke all on function private.library_next_accession_seq(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Catalogue, policy, copies, stocktake
-- ---------------------------------------------------------------------------
create function public.library_search_v1(p_tenant_id uuid, p_actor_id uuid, p_query text default null, p_category text default null, p_limit integer default 50, p_offset integer default 0)
returns setof public.library_books language plpgsql stable security definer set search_path = '' as $$
declare v_query text := nullif(btrim(p_query), '');
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, null);
  return query
    select b.* from public.library_books b
    where b.tenant_id = p_tenant_id and (p_category is null or b.category = p_category)
      and (v_query is null
        or to_tsvector('simple', coalesce(b.title, '') || ' ' || coalesce(b.author, '') || ' ' || coalesce(b.publisher, '') || ' ' || coalesce(b.edition, '') || ' ' ||
             coalesce(b.classification_code, '') || ' ' || array_to_string(b.authors, ' ') || ' ' || array_to_string(b.subjects, ' ')) @@ plainto_tsquery('simple', v_query)
        or b.isbn ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%'
        or b.title ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%'
        or b.author ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%')
    order by b.title, b.id
    limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0);
end $$;
revoke all on function public.library_search_v1(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.library_search_v1(uuid, uuid, text, text, integer, integer) to service_role;

create function public.library_policy_get_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, null);
  insert into public.library_borrowing_policies (tenant_id) values (p_tenant_id) on conflict (tenant_id) do nothing;
  return (select to_jsonb(p) from public.library_borrowing_policies p where p.tenant_id = p_tenant_id);
end $$;
revoke all on function public.library_policy_get_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_policy_get_v1(uuid, uuid) to service_role;

create function public.library_policy_update_v1(p_tenant_id uuid, p_actor_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_row public.library_borrowing_policies%rowtype; v_key text; v_max bigint;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'policy changes are required' using errcode = '22023'; end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key <> all (array['student_max_active_loans','staff_max_active_loans','loan_period_days','renewal_period_days','max_renewals','fine_per_day_paise','grace_days','max_fine_paise','history_retention_years']) then
      raise exception 'unknown policy setting %', v_key using errcode = '22023';
    end if;
  end loop;
  insert into public.library_borrowing_policies (tenant_id) values (p_tenant_id) on conflict (tenant_id) do nothing;
  v_max := private.library_patch_int(p_patch, 'max_fine_paise', 0, 100000000);
  update public.library_borrowing_policies set
    student_max_active_loans = coalesce(private.library_patch_int(p_patch, 'student_max_active_loans', 1, 20), student_max_active_loans),
    staff_max_active_loans = coalesce(private.library_patch_int(p_patch, 'staff_max_active_loans', 1, 20), staff_max_active_loans),
    loan_period_days = coalesce(private.library_patch_int(p_patch, 'loan_period_days', 1, 365), loan_period_days),
    renewal_period_days = coalesce(private.library_patch_int(p_patch, 'renewal_period_days', 1, 365), renewal_period_days),
    max_renewals = coalesce(private.library_patch_int(p_patch, 'max_renewals', 0, 20), max_renewals),
    fine_per_day_paise = coalesce(private.library_patch_int(p_patch, 'fine_per_day_paise', 0, 100000), fine_per_day_paise),
    grace_days = coalesce(private.library_patch_int(p_patch, 'grace_days', 0, 30), grace_days),
    history_retention_years = coalesce(private.library_patch_int(p_patch, 'history_retention_years', 1, 30), history_retention_years),
    max_fine_paise = case when p_patch ? 'max_fine_paise' then v_max else max_fine_paise end,
    updated_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id returning * into v_row;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.policy.updated', 'library_borrowing_policies', p_tenant_id::text, p_patch);
  return to_jsonb(v_row);
end $$;
revoke all on function public.library_policy_update_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_policy_update_v1(uuid, uuid, jsonb) to service_role;

create function public.library_adapter_set_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_status text, p_contract_version text, p_config jsonb, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_key not in ('guardian_access','fee_collection','notification','storage') or p_status not in ('unavailable','available')
     or p_contract_version !~ '^v[0-9]{1,2}$' or jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid adapter setting' using errcode = '22023';
  end if;
  if p_key = 'guardian_access' and coalesce(p_config ->> 'category', 'homework') <> all (array['attendance','results','report_cards','fees','health','timetable','homework','communications','transport','emergency','pickup']) then
    raise exception 'unknown guardian access category' using errcode = '22023';
  end if;
  insert into public.library_adapters (tenant_id, adapter_key, status, contract_version, config, note, updated_by)
  values (p_tenant_id, p_key, p_status, p_contract_version, coalesce(p_config, '{}'::jsonb), left(p_note, 300), p_actor_id)
  on conflict (tenant_id, adapter_key) do update set status = excluded.status, contract_version = excluded.contract_version, config = excluded.config, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.adapter.set', 'library_adapters', p_key, jsonb_build_object('status', p_status, 'contract_version', p_contract_version));
  return jsonb_build_object('adapter', p_key, 'status', p_status);
end $$;
revoke all on function public.library_adapter_set_v1(uuid, uuid, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.library_adapter_set_v1(uuid, uuid, text, text, text, jsonb, text) to service_role;

create function public.library_book_update_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_total integer; v_delta integer; v_i integer; v_key text; v_n integer; v_year bigint; v_min bigint; v_shelf text; v_repl bigint;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'book changes are required' using errcode = '22023'; end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key = 'available_copies' then raise exception 'available copies are managed by copy and stocktake workflows' using errcode = '22023'; end if;
    if v_key <> all (array['isbn','accession_prefix','title','author','authors','publisher','edition','classification_code','description','subjects','publication_year','replacement_cost_paise','category','language','shelf_location','minimum_stock_level','is_reference_only','digital_storage_key','total_copies']) then
      raise exception 'unknown book field %', v_key using errcode = '22023';
    end if;
  end loop;
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  v_total := coalesce(private.library_patch_int(p_patch, 'total_copies', 0, 100000), v_book.total_copies);
  v_year := private.library_patch_int(p_patch, 'publication_year', 1000, 9999);
  v_min := private.library_patch_int(p_patch, 'minimum_stock_level', 0, 100000);
  v_repl := private.library_patch_int(p_patch, 'replacement_cost_paise', 0, 10000000);
  v_shelf := case when p_patch ? 'shelf_location' then nullif(btrim(p_patch ->> 'shelf_location'), '') else v_book.shelf_location end;
  v_delta := v_total - v_book.total_copies;
  if v_delta < 0 then
    select count(*) into v_n from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and status = 'available';
    if v_n < -v_delta then raise exception 'issued, reserved or missing copies cannot be removed from stock' using errcode = 'P0409'; end if;
    update public.library_copies set status = 'retired', updated_at = now()
     where id in (select id from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and status = 'available' order by accession_no desc limit -v_delta);
  elsif v_delta > 0 then
    for v_i in 1..v_delta loop
      insert into public.library_copies (tenant_id, book_id, accession_no, status, shelf_location)
      values (p_tenant_id, p_book_id, private.library_next_accession(p_tenant_id, p_book_id), 'available', v_shelf);
    end loop;
  end if;
  update public.library_books set
    isbn = case when p_patch ? 'isbn' then nullif(btrim(p_patch ->> 'isbn'), '') else isbn end,
    accession_prefix = case when p_patch ? 'accession_prefix' then nullif(btrim(p_patch ->> 'accession_prefix'), '') else accession_prefix end,
    title = coalesce(p_patch ->> 'title', title), author = coalesce(p_patch ->> 'author', author),
    authors = case when p_patch ? 'authors' then private.library_patch_text_array(p_patch, 'authors') else authors end,
    publisher = case when p_patch ? 'publisher' then nullif(btrim(p_patch ->> 'publisher'), '') else publisher end,
    edition = case when p_patch ? 'edition' then nullif(btrim(p_patch ->> 'edition'), '') else edition end,
    classification_code = case when p_patch ? 'classification_code' then nullif(btrim(p_patch ->> 'classification_code'), '') else classification_code end,
    description = case when p_patch ? 'description' then nullif(btrim(p_patch ->> 'description'), '') else description end,
    subjects = case when p_patch ? 'subjects' then private.library_patch_text_array(p_patch, 'subjects') else subjects end,
    publication_year = case when p_patch ? 'publication_year' then v_year::smallint else publication_year end,
    category = coalesce(p_patch ->> 'category', category), language = coalesce(p_patch ->> 'language', language), shelf_location = v_shelf,
    minimum_stock_level = coalesce(v_min::integer, minimum_stock_level),
    replacement_cost_paise = case when p_patch ? 'replacement_cost_paise' then v_repl else replacement_cost_paise end,
    is_reference_only = case when p_patch ? 'is_reference_only' then (p_patch ->> 'is_reference_only')::boolean else is_reference_only end,
    digital_storage_key = case when p_patch ? 'digital_storage_key' then nullif(p_patch ->> 'digital_storage_key', '') else digital_storage_key end,
    updated_at = now()
  where tenant_id = p_tenant_id and id = p_book_id;
  perform private.library_recount(p_tenant_id, p_book_id);
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.book.updated', 'library_books', p_book_id::text, jsonb_build_object('total_copies', v_book.total_copies, 'fields', (select jsonb_agg(k) from jsonb_object_keys(p_patch) k)));
  return to_jsonb(v_book);
end $$;
revoke all on function public.library_book_update_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_book_update_v1(uuid, uuid, uuid, jsonb) to service_role;

create function public.library_copy_add_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_accession_no text, p_barcode text default null, p_shelf_location text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_copy public.library_copies%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  if nullif(btrim(p_accession_no), '') is null then raise exception 'accession number is required' using errcode = '22023'; end if;
  insert into public.library_copies (tenant_id, book_id, accession_no, barcode, shelf_location)
  values (p_tenant_id, p_book_id, btrim(p_accession_no), nullif(btrim(p_barcode), ''), coalesce(nullif(btrim(p_shelf_location), ''), v_book.shelf_location)) returning * into v_copy;
  perform private.library_recount(p_tenant_id, p_book_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.copy.added', 'library_copies', v_copy.id::text, jsonb_build_object('book_id', p_book_id, 'accession_no', v_copy.accession_no));
  perform private.library_promote_waitlist_v1(p_tenant_id, p_book_id);
  return to_jsonb(v_copy);
end $$;
revoke all on function public.library_copy_add_v1(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.library_copy_add_v1(uuid, uuid, uuid, text, text, text) to service_role;

create function public.library_copy_set_status_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_copy_id uuid, p_status text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_copy public.library_copies%rowtype; v_old text;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_status not in ('available','lost','damaged','missing','retired') or nullif(btrim(p_reason), '') is null then raise exception 'valid status and reason are required' using errcode = '22023'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  select * into v_copy from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and id = p_copy_id for update;
  if not found then raise exception 'copy not found' using errcode = 'P0404'; end if;
  if v_copy.status in ('issued','reserved') then raise exception 'issued or reserved copies require circulation actions' using errcode = 'P0409'; end if;
  v_old := v_copy.status;
  update public.library_copies set status = p_status, updated_at = now() where tenant_id = p_tenant_id and id = p_copy_id returning * into v_copy;
  perform private.library_recount(p_tenant_id, p_book_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.copy.status_changed', 'library_copies', p_copy_id::text, jsonb_build_object('from', v_old, 'to', p_status, 'reason', left(btrim(p_reason), 400)));
  if p_status = 'available' then perform private.library_promote_waitlist_v1(p_tenant_id, p_book_id); end if;
  return to_jsonb(v_copy);
end $$;
revoke all on function public.library_copy_set_status_v1(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.library_copy_set_status_v1(uuid, uuid, uuid, uuid, text, text) to service_role;

create function public.library_stocktake_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_observed_accessions text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_missing text[]; v_recovered text[]; v_unknown integer; v_run public.library_stocktakes%rowtype; v_obs text[] := coalesce(p_observed_accessions, '{}'::text[]);
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if cardinality(v_obs) <> (select count(distinct x) from unnest(v_obs) x) then raise exception 'observed accession numbers must be unique' using errcode = '22023'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  select count(*) into v_unknown from unnest(v_obs) x where not exists (select 1 from public.library_copies c where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.accession_no = x);
  if v_unknown > 0 then raise exception 'stocktake contains an unknown accession number' using errcode = 'P0404'; end if;
  select coalesce(array_agg(c.accession_no order by c.accession_no), '{}') into v_missing from public.library_copies c
   where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.status = 'available' and not (c.accession_no = any(v_obs));
  select coalesce(array_agg(c.accession_no order by c.accession_no), '{}') into v_recovered from public.library_copies c
   where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.status in ('missing','lost','damaged') and c.accession_no = any(v_obs);
  update public.library_copies c set status = 'missing', updated_at = now() where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.status = 'available' and not (c.accession_no = any(v_obs));
  update public.library_copies c set status = 'available', last_verified_at = now(), updated_at = now() where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.accession_no = any(v_obs) and c.status in ('missing','lost','damaged');
  update public.library_copies c set last_verified_at = now(), updated_at = now() where c.tenant_id = p_tenant_id and c.book_id = p_book_id and c.accession_no = any(v_obs);
  perform private.library_recount(p_tenant_id, p_book_id);
  insert into public.library_stocktakes (tenant_id, book_id, conducted_by, observed_count, missing_count, recovered_count, discrepancies_json)
  values (p_tenant_id, p_book_id, p_actor_id, cardinality(v_obs), cardinality(v_missing), cardinality(v_recovered), jsonb_build_object('missing', to_jsonb(v_missing), 'recovered', to_jsonb(v_recovered))) returning * into v_run;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.stocktake.completed', 'library_stocktakes', v_run.id::text, jsonb_build_object('book_id', p_book_id, 'missing_count', cardinality(v_missing), 'recovered_count', cardinality(v_recovered)));
  if cardinality(v_missing) > 0 or cardinality(v_recovered) > 0 then
    perform private.library_emit_v1(p_tenant_id, 'library.stocktake.discrepancy', jsonb_build_object('book_id', p_book_id, 'stocktake_id', v_run.id), 'library-stocktake:' || v_run.id::text);
  end if;
  perform private.library_promote_waitlist_v1(p_tenant_id, p_book_id);
  return to_jsonb(v_run);
end $$;
revoke all on function public.library_stocktake_v1(uuid, uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.library_stocktake_v1(uuid, uuid, uuid, text[]) to service_role;

create function public.library_reconcile_stock_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; r record; v_out jsonb := '[]'::jsonb;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  for r in select id from public.library_books where tenant_id = p_tenant_id and (p_book_id is null or id = p_book_id) order by id loop
    v_out := v_out || jsonb_build_array(private.library_reconcile_stock(p_tenant_id, r.id));
  end loop;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.stock.reconciled', 'library_books', coalesce(p_book_id::text, 'all'), jsonb_build_object('books', jsonb_array_length(v_out)));
  return jsonb_build_object('books', v_out);
end $$;
revoke all on function public.library_reconcile_stock_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_reconcile_stock_v1(uuid, uuid, uuid) to service_role;

create function public.library_discrepancy_ack_v1(p_tenant_id uuid, p_actor_id uuid, p_discrepancy_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  update public.library_stock_discrepancies set status = 'acknowledged', acknowledged_by = p_actor_id where tenant_id = p_tenant_id and id = p_discrepancy_id and status = 'open';
  if not found and not exists (select 1 from public.library_stock_discrepancies where tenant_id = p_tenant_id and id = p_discrepancy_id) then raise exception 'discrepancy not found' using errcode = 'P0404'; end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.discrepancy.acknowledged', 'library_stock_discrepancies', p_discrepancy_id::text, '{}'::jsonb);
  return jsonb_build_object('id', p_discrepancy_id, 'status', 'acknowledged');
end $$;
revoke all on function public.library_discrepancy_ack_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_discrepancy_ack_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Reservations: waitlist promotion (caller or this function holds the book lock)
-- ---------------------------------------------------------------------------
create function private.library_promote_waitlist_v1(p_tenant_id uuid, p_book_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_res public.library_reservations%rowtype; v_copy public.library_copies%rowtype; v_count integer := 0;
begin
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if not found then return 0; end if;
  loop
    select * into v_res from public.library_reservations
     where tenant_id = p_tenant_id and book_id = p_book_id and status = 'queued' and (expires_on is null or expires_on >= current_date)
     order by reserved_at, id for update skip locked limit 1;
    if not found then exit; end if;
    select * into v_copy from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and status = 'available' order by accession_no for update skip locked limit 1;
    if not found then exit; end if;
    update public.library_copies set status = 'reserved', updated_at = now() where tenant_id = p_tenant_id and id = v_copy.id;
    update public.library_reservations set status = 'ready_for_pickup', copy_id = v_copy.id, expires_on = coalesce(expires_on, current_date + 3), updated_at = now() where tenant_id = p_tenant_id and id = v_res.id;
    perform private.library_recount(p_tenant_id, p_book_id);
    perform private.library_emit_v1(p_tenant_id, 'library.reservation.ready', jsonb_build_object('reservation_id', v_res.id, 'book_id', p_book_id), 'library-reservation-ready:' || v_res.id::text);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function private.library_promote_waitlist_v1(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Issue
-- ---------------------------------------------------------------------------
create function public.library_issue_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_borrower_type text, p_student_id uuid, p_staff_id uuid, p_accession_no text,
  p_due_on date, p_idempotency_key text, p_reservation_id uuid default null, p_max_active_loans integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role text; v_policy public.library_borrowing_policies%rowtype; v_book public.library_books%rowtype; v_copy public.library_copies%rowtype;
  v_res public.library_reservations%rowtype; v_loan public.library_loans%rowtype; v_replay public.library_loans%rowtype; v_active integer; v_limit integer; v_borrower uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_borrower_type not in ('student','staff') or (p_borrower_type = 'student' and (p_student_id is null or p_staff_id is not null))
     or (p_borrower_type = 'staff' and (p_staff_id is null or p_student_id is not null)) then raise exception 'borrower reference mismatch' using errcode = '22023'; end if;
  if nullif(btrim(p_idempotency_key), '') is null then raise exception 'idempotency key is required' using errcode = '22023'; end if;
  if p_max_active_loans is not null and p_max_active_loans not between 1 and 20 then raise exception 'invalid loan limit' using errcode = '22023'; end if;
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;                       -- lock 1: book
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  select * into v_replay from public.library_loans where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_replay.book_id <> p_book_id or v_replay.borrower_type <> p_borrower_type or v_replay.student_id is distinct from p_student_id or v_replay.staff_id is distinct from p_staff_id
       or v_replay.due_on <> p_due_on or (p_accession_no is not null and v_replay.accession_no <> p_accession_no) then
      raise exception 'idempotency key was already used for a different loan' using errcode = 'P0409';
    end if;
    return to_jsonb(v_replay) || jsonb_build_object('replayed', true);
  end if;
  if v_book.is_reference_only then raise exception 'reference-only books cannot be issued' using errcode = 'P0409'; end if;
  insert into public.library_borrowing_policies (tenant_id) values (p_tenant_id) on conflict (tenant_id) do nothing;
  select * into v_policy from public.library_borrowing_policies where tenant_id = p_tenant_id;
  v_borrower := coalesce(p_student_id, p_staff_id);
  perform pg_advisory_xact_lock(hashtextextended('library-borrower:' || p_tenant_id::text || ':' || v_borrower::text, 0));              -- lock 2: borrower
  if p_borrower_type = 'student' then
    if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
    if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id and status::text = 'active') then raise exception 'only active students can borrow' using errcode = 'P0409'; end if;
    v_limit := v_policy.student_max_active_loans;
    select count(*) into v_active from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and status = 'issued';
  else
    if not exists (select 1 from public.staff_profiles where tenant_id = p_tenant_id and id = p_staff_id) then raise exception 'staff member not found' using errcode = 'P0404'; end if;
    v_limit := v_policy.staff_max_active_loans;
    select count(*) into v_active from public.library_loans where tenant_id = p_tenant_id and staff_id = p_staff_id and status = 'issued';
  end if;
  v_limit := coalesce(p_max_active_loans, v_limit);
  if v_active >= v_limit then raise exception 'borrower has reached the active-loan limit' using errcode = 'P0409'; end if;
  if p_due_on is null or p_due_on < current_date or p_due_on > current_date + v_policy.loan_period_days then raise exception 'due date is outside the allowed loan period' using errcode = '22023'; end if;
  if p_reservation_id is not null then
    select * into v_res from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id and book_id = p_book_id and status = 'ready_for_pickup' for update;   -- lock 3
    if not found or v_res.borrower_type <> p_borrower_type or v_res.student_id is distinct from p_student_id or v_res.staff_id is distinct from p_staff_id or v_res.copy_id is null then
      raise exception 'ready reservation not found for borrower' using errcode = 'P0404';
    end if;
    select * into v_copy from public.library_copies where tenant_id = p_tenant_id and id = v_res.copy_id and book_id = p_book_id and status = 'reserved' for update;                -- lock 4
    if not found then raise exception 'requested copy is unavailable' using errcode = 'P0409'; end if;
  else
    if nullif(btrim(p_accession_no), '') is null then raise exception 'accession number is required' using errcode = '22023'; end if;
    select * into v_copy from public.library_copies where tenant_id = p_tenant_id and book_id = p_book_id and accession_no = p_accession_no and status = 'available' for update;
    if not found then raise exception 'requested copy is unavailable' using errcode = 'P0409'; end if;
  end if;
  begin
    insert into public.library_loans (tenant_id, book_id, borrower_type, student_id, staff_id, accession_no, copy_id, issued_on, due_on, status, issued_by, idempotency_key, updated_by)
    values (p_tenant_id, p_book_id, p_borrower_type, p_student_id, p_staff_id, v_copy.accession_no, v_copy.id, current_date, p_due_on, 'issued', p_actor_id, p_idempotency_key, p_actor_id) returning * into v_loan;  -- lock 5
  exception when unique_violation then
    select * into v_replay from public.library_loans where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
    if found and v_replay.book_id = p_book_id and v_replay.accession_no = v_copy.accession_no and v_replay.due_on = p_due_on then return to_jsonb(v_replay) || jsonb_build_object('replayed', true); end if;
    raise exception 'copy is already checked out or the idempotency key conflicts' using errcode = 'P0409';
  end;
  update public.library_copies set status = 'issued', updated_at = now() where tenant_id = p_tenant_id and id = v_copy.id;
  if p_reservation_id is not null then update public.library_reservations set status = 'fulfilled', copy_id = null, updated_at = now() where tenant_id = p_tenant_id and id = p_reservation_id; end if;
  perform private.library_recount(p_tenant_id, p_book_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.book.issued', 'library_loans', v_loan.id::text, jsonb_build_object('book_id', p_book_id, 'borrower_type', p_borrower_type, 'accession_no', v_copy.accession_no));
  perform private.library_emit_v1(p_tenant_id, 'library.loan.issued', jsonb_build_object('loan_id', v_loan.id, 'book_id', p_book_id), 'library-loan-issued:' || v_loan.id::text);
  return to_jsonb(v_loan) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_issue_v1(uuid, uuid, uuid, text, uuid, uuid, text, date, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.library_issue_v1(uuid, uuid, uuid, text, uuid, uuid, text, date, text, uuid, integer) to service_role;

-- Legacy signature kept: p_max_active_loans is honoured, and a caller that retries gets a new key only because the legacy API never sent one.
create or replace function public.issue_library_book(p_tenant_id uuid, p_book_id uuid, p_borrower_type text, p_student_id uuid, p_staff_id uuid, p_accession_no text, p_due_on date, p_max_active_loans integer, p_issued_by uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.library_issue_v1(p_tenant_id, p_issued_by, p_book_id, p_borrower_type, p_student_id, p_staff_id, p_accession_no, p_due_on, gen_random_uuid()::text, null, p_max_active_loans);
end $$;
revoke all on function public.issue_library_book(uuid, uuid, text, uuid, uuid, text, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.issue_library_book(uuid, uuid, text, uuid, uuid, text, date, integer, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Return
-- ---------------------------------------------------------------------------
create function public.library_return_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_return_status text, p_return_date date default null,
  p_fine_per_day_paise bigint default null, p_grace_days integer default null, p_max_fine_paise bigint default null, p_override_max_fine boolean default false, p_replacement_charge_paise bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role text; v_policy public.library_borrowing_policies%rowtype; v_loan public.library_loans%rowtype; v_book_id uuid; v_copy public.library_copies%rowtype;
  v_ret date; v_days integer; v_fine bigint; v_rate bigint; v_grace integer; v_cap bigint; v_late bigint; v_repl bigint := 0; v_book_cost bigint;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_return_status not in ('returned','lost','damaged') then raise exception 'invalid return status' using errcode = '22023'; end if;
  if p_fine_per_day_paise is not null and p_fine_per_day_paise not between 0 and 100000 then raise exception 'invalid fine rate' using errcode = '22023'; end if;
  if p_grace_days is not null and p_grace_days not between 0 and 30 then raise exception 'invalid grace days' using errcode = '22023'; end if;
  if p_max_fine_paise is not null and p_max_fine_paise < 0 then raise exception 'invalid fine cap' using errcode = '22023'; end if;
  if p_replacement_charge_paise is not null and p_replacement_charge_paise not between 0 and 10000000 then raise exception 'invalid replacement charge' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;                    -- read without a lock to learn the book
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;                              -- lock 1: book
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;                   -- lock 5: loan
  if v_loan.status <> 'issued' then
    if v_loan.status = p_return_status and (p_return_date is null or v_loan.returned_on = p_return_date) then
      return jsonb_build_object('loan_id', v_loan.id, 'status', v_loan.status, 'returned_on', v_loan.returned_on, 'fine_paise', v_loan.fine_paise, 'fine_status', v_loan.fine_status, 'replayed', true);
    end if;
    raise exception 'loan is already closed' using errcode = 'P0409';
  end if;
  v_ret := coalesce(p_return_date, current_date);
  if v_ret < v_loan.issued_on or v_ret > current_date then raise exception 'return date must be between the issue date and today' using errcode = '22023'; end if;
  select * into v_copy from public.library_copies where tenant_id = p_tenant_id and book_id = v_loan.book_id
     and ((v_loan.copy_id is not null and id = v_loan.copy_id) or (v_loan.copy_id is null and accession_no = v_loan.accession_no)) for update;
  insert into public.library_borrowing_policies (tenant_id) values (p_tenant_id) on conflict (tenant_id) do nothing;
  select * into v_policy from public.library_borrowing_policies where tenant_id = p_tenant_id;
  v_rate := coalesce(p_fine_per_day_paise, v_policy.fine_per_day_paise); v_grace := coalesce(p_grace_days, v_policy.grace_days);
  v_cap := case when p_override_max_fine then p_max_fine_paise else coalesce(p_max_fine_paise, v_policy.max_fine_paise) end;
  v_days := greatest(0, (v_ret - v_loan.due_on) - v_grace);
  v_fine := v_days::bigint * v_rate;
  if v_cap is not null then v_fine := least(v_fine, v_cap); end if;
  v_late := v_fine;
  -- a lost book is charged its replacement cost unless the office assesses a different amount; a damaged one only when the office assesses a charge
  if p_return_status = 'lost' then
    select replacement_cost_paise into v_book_cost from public.library_books where tenant_id = p_tenant_id and id = v_loan.book_id;
    v_repl := coalesce(p_replacement_charge_paise, v_book_cost, 0);
  elsif p_return_status = 'damaged' then v_repl := coalesce(p_replacement_charge_paise, 0);
  end if;
  v_fine := v_late + v_repl;
  update public.library_loans set status = p_return_status, returned_on = v_ret, fine_paise = v_fine, fine_status = case when v_fine > 0 then 'pending' else 'none' end,
    returned_to = p_actor_id, updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = p_loan_id returning * into v_loan;
  if v_copy.id is null then
    insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
    values (p_tenant_id, v_loan.book_id, 'loan_without_copy', p_loan_id::text, jsonb_build_object('loan_id', p_loan_id, 'accession_no', v_loan.accession_no, 'found_at', 'return')) on conflict do nothing;
  else
    update public.library_copies set status = case p_return_status when 'returned' then 'available' else p_return_status end, updated_at = now() where tenant_id = p_tenant_id and id = v_copy.id;
  end if;
  perform private.library_recount(p_tenant_id, v_loan.book_id);
  if v_late > 0 then
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata)
    values (p_tenant_id, p_loan_id, 'fine.assessed', v_late, p_actor_id, jsonb_build_object('due_on', v_loan.due_on, 'returned_on', v_ret, 'grace_days', v_grace, 'rate_paise', v_rate));
  end if;
  if v_repl > 0 then
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata)
    values (p_tenant_id, p_loan_id, 'fine.replacement', v_repl, p_actor_id, jsonb_build_object('return_status', p_return_status));
  end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.book.returned', 'library_loans', p_loan_id::text, jsonb_build_object('return_status', p_return_status, 'fine_paise', v_fine, 'fine_status', v_loan.fine_status));
  perform private.library_emit_v1(p_tenant_id, 'library.loan.returned', jsonb_build_object('loan_id', p_loan_id, 'book_id', v_loan.book_id, 'return_status', p_return_status), 'library-loan-returned:' || p_loan_id::text);
  if p_return_status = 'returned' then perform private.library_promote_waitlist_v1(p_tenant_id, v_loan.book_id); end if;
  return jsonb_build_object('loan_id', p_loan_id, 'status', p_return_status, 'returned_on', v_ret, 'fine_paise', v_fine, 'late_fine_paise', v_late, 'replacement_paise', v_repl, 'fine_status', v_loan.fine_status, 'replayed', false);
end $$;
revoke all on function public.library_return_v1(uuid, uuid, uuid, text, date, bigint, integer, bigint, boolean, bigint) from public, anon, authenticated;
grant execute on function public.library_return_v1(uuid, uuid, uuid, text, date, bigint, integer, bigint, boolean, bigint) to service_role;

-- Legacy signature kept: the caller's fine rate, grace days and cap are honoured exactly as before (a null cap means no cap).
create or replace function public.return_library_book(p_tenant_id uuid, p_loan_id uuid, p_return_status text, p_return_date date, p_fine_per_day_paise bigint, p_grace_days integer, p_max_fine_paise bigint, p_returned_to uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.library_return_v1(p_tenant_id, p_returned_to, p_loan_id, p_return_status, p_return_date, p_fine_per_day_paise, p_grace_days, p_max_fine_paise, true);
end $$;
revoke all on function public.return_library_book(uuid, uuid, text, date, bigint, integer, bigint, uuid) from public, anon, authenticated;
grant execute on function public.return_library_book(uuid, uuid, text, date, bigint, integer, bigint, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Renew
-- ---------------------------------------------------------------------------
create function public.library_renew_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_policy public.library_borrowing_policies%rowtype; v_loan public.library_loans%rowtype; v_book_id uuid; v_previous date; v_next date; v_existing public.library_renewal_requests%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if nullif(btrim(p_idempotency_key), '') is null then raise exception 'idempotency key is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;                              -- lock 1: book
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;                   -- lock 5: loan
  if v_role not in ('super_admin','principal','admin_staff','accountant') then
    perform private.library_assert_borrower(p_tenant_id, p_actor_id, v_loan.borrower_type, v_loan.student_id, v_loan.staff_id);
  end if;
  select * into v_existing from public.library_renewal_requests where tenant_id = p_tenant_id and loan_id = p_loan_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('loan_id', p_loan_id, 'due_on', v_existing.new_due_on, 'replayed', true); end if;
  if v_loan.status <> 'issued' or v_loan.due_on < current_date then raise exception 'only current, not-overdue loans may be renewed' using errcode = 'P0409'; end if;
  insert into public.library_borrowing_policies (tenant_id) values (p_tenant_id) on conflict (tenant_id) do nothing;
  select * into v_policy from public.library_borrowing_policies where tenant_id = p_tenant_id;
  if v_loan.renewals_count >= v_policy.max_renewals then raise exception 'renewal limit reached' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_reservations r where r.tenant_id = p_tenant_id and r.book_id = v_loan.book_id and r.status in ('queued','ready_for_pickup')
      and (r.borrower_type <> v_loan.borrower_type or r.student_id is distinct from v_loan.student_id or r.staff_id is distinct from v_loan.staff_id)) then
    raise exception 'another borrower is waiting for this book' using errcode = 'P0409';
  end if;
  v_previous := v_loan.due_on; v_next := v_loan.due_on + v_policy.renewal_period_days;
  update public.library_loans set due_on = v_next, renewals_count = renewals_count + 1, updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = p_loan_id;
  insert into public.library_renewal_requests (tenant_id, loan_id, idempotency_key, previous_due_on, new_due_on, requested_by) values (p_tenant_id, p_loan_id, p_idempotency_key, v_previous, v_next, p_actor_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.loan.renewed', 'library_loans', p_loan_id::text, jsonb_build_object('previous_due_on', v_previous, 'new_due_on', v_next));
  perform private.library_emit_v1(p_tenant_id, 'library.loan.renewed', jsonb_build_object('loan_id', p_loan_id), 'library-loan-renewed:' || p_loan_id::text || ':' || p_idempotency_key);
  return jsonb_build_object('loan_id', p_loan_id, 'due_on', v_next, 'replayed', false);
end $$;
revoke all on function public.library_renew_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_renew_v1(uuid, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Reservations
-- ---------------------------------------------------------------------------
create function public.library_reservation_create_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_borrower_type text, p_student_id uuid, p_staff_id uuid, p_expires_on date, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_res public.library_reservations%rowtype; v_existing public.library_reservations%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if p_borrower_type not in ('student','staff') or (p_borrower_type = 'student' and (p_student_id is null or p_staff_id is not null))
     or (p_borrower_type = 'staff' and (p_staff_id is null or p_student_id is not null)) or nullif(btrim(p_idempotency_key), '') is null then
    raise exception 'invalid reservation request' using errcode = '22023';
  end if;
  if v_role not in ('super_admin','principal','admin_staff','accountant') then perform private.library_assert_borrower(p_tenant_id, p_actor_id, p_borrower_type, p_student_id, p_staff_id); end if;
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;                  -- lock 1: book
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  if v_book.is_reference_only then raise exception 'reference-only books cannot be reserved' using errcode = 'P0409'; end if;
  if p_borrower_type = 'student' and not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id and status::text = 'active') then raise exception 'only active students can reserve' using errcode = 'P0409'; end if;
  if p_borrower_type = 'staff' and not exists (select 1 from public.staff_profiles where tenant_id = p_tenant_id and id = p_staff_id) then raise exception 'staff member not found' using errcode = 'P0404'; end if;
  select * into v_existing from public.library_reservations where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.book_id <> p_book_id or v_existing.borrower_type <> p_borrower_type or v_existing.student_id is distinct from p_student_id or v_existing.staff_id is distinct from p_staff_id then
      raise exception 'idempotency key was already used for a different reservation' using errcode = 'P0409';
    end if;
    return to_jsonb(v_existing) || jsonb_build_object('replayed', true);
  end if;
  select * into v_existing from public.library_reservations where tenant_id = p_tenant_id and book_id = p_book_id and borrower_type = p_borrower_type
     and student_id is not distinct from p_student_id and staff_id is not distinct from p_staff_id and status in ('queued','ready_for_pickup') order by reserved_at limit 1;
  if found then return to_jsonb(v_existing) || jsonb_build_object('replayed', true); end if;
  if exists (select 1 from public.library_loans l where l.tenant_id = p_tenant_id and l.book_id = p_book_id and l.status = 'issued'
             and l.student_id is not distinct from p_student_id and l.staff_id is not distinct from p_staff_id) then
    raise exception 'the borrower already has this book on loan' using errcode = 'P0409';
  end if;
  if p_expires_on is not null and p_expires_on < current_date then raise exception 'reservation expiry must not be in the past' using errcode = '22023'; end if;
  insert into public.library_reservations (tenant_id, book_id, borrower_type, student_id, staff_id, status, expires_on, idempotency_key)
  values (p_tenant_id, p_book_id, p_borrower_type, p_student_id, p_staff_id, 'queued', p_expires_on, p_idempotency_key) returning * into v_res;
  perform private.library_promote_waitlist_v1(p_tenant_id, p_book_id);          -- first come, first served: a free copy goes to the longest-waiting reservation, not necessarily this one
  select * into v_res from public.library_reservations where tenant_id = p_tenant_id and id = v_res.id;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.reservation.created', 'library_reservations', v_res.id::text, jsonb_build_object('book_id', p_book_id, 'status', v_res.status));
  if v_res.status = 'queued' then
    perform private.library_emit_v1(p_tenant_id, 'library.reservation.queued', jsonb_build_object('reservation_id', v_res.id, 'book_id', p_book_id), 'library-reservation-queued:' || v_res.id::text);
  end if;
  return to_jsonb(v_res) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_reservation_create_v1(uuid, uuid, uuid, text, uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.library_reservation_create_v1(uuid, uuid, uuid, text, uuid, uuid, date, text) to service_role;

create function public.library_reservation_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_reservation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_res public.library_reservations%rowtype; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  select book_id into v_book_id from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id;
  if not found then raise exception 'reservation not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;                              -- lock 1: book (same order as issue)
  select * into v_res from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id for update;     -- lock 3: reservation
  if v_role not in ('super_admin','principal','admin_staff','accountant') then perform private.library_assert_borrower(p_tenant_id, p_actor_id, v_res.borrower_type, v_res.student_id, v_res.staff_id); end if;
  if v_res.status = 'cancelled' then return to_jsonb(v_res) || jsonb_build_object('replayed', true); end if;
  if v_res.status not in ('queued','ready_for_pickup') then raise exception 'reservation cannot be cancelled' using errcode = 'P0409'; end if;
  if v_res.copy_id is not null then update public.library_copies set status = 'available', updated_at = now() where tenant_id = p_tenant_id and id = v_res.copy_id and status = 'reserved'; end if;
  update public.library_reservations set status = 'cancelled', copy_id = null, updated_at = now() where tenant_id = p_tenant_id and id = p_reservation_id returning * into v_res;
  perform private.library_recount(p_tenant_id, v_book_id);
  perform private.library_promote_waitlist_v1(p_tenant_id, v_book_id);
  perform private.library_emit_v1(p_tenant_id, 'library.reservation.cancelled', jsonb_build_object('reservation_id', p_reservation_id, 'book_id', v_book_id), 'library-reservation-cancelled:' || p_reservation_id::text);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.reservation.cancelled', 'library_reservations', p_reservation_id::text, '{}'::jsonb);
  return to_jsonb(v_res) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_reservation_cancel_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_reservation_cancel_v1(uuid, uuid, uuid) to service_role;

create function public.library_expire_reservations_v1(p_tenant_id uuid, p_as_of date default current_date) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_res public.library_reservations%rowtype; v_count integer := 0;
begin
  for r in select id, book_id from public.library_reservations where tenant_id = p_tenant_id and expires_on < p_as_of and status in ('queued','ready_for_pickup') order by book_id, expires_on, id loop
    perform 1 from public.library_books where tenant_id = p_tenant_id and id = r.book_id for update;                           -- lock 1: book, then the row
    select * into v_res from public.library_reservations where tenant_id = p_tenant_id and id = r.id and expires_on < p_as_of and status in ('queued','ready_for_pickup') for update skip locked;
    if not found then continue; end if;
    if v_res.copy_id is not null then update public.library_copies set status = 'available', updated_at = now() where tenant_id = p_tenant_id and id = v_res.copy_id and status = 'reserved'; end if;
    update public.library_reservations set status = 'expired', copy_id = null, updated_at = now() where tenant_id = p_tenant_id and id = v_res.id;
    perform private.library_recount(p_tenant_id, v_res.book_id);
    perform private.library_promote_waitlist_v1(p_tenant_id, v_res.book_id);
    perform private.library_emit_v1(p_tenant_id, 'library.reservation.expired', jsonb_build_object('reservation_id', v_res.id, 'book_id', v_res.book_id), 'library-reservation-expired:' || v_res.id::text);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.library_expire_reservations_v1(uuid, date) from public, anon, authenticated;
grant execute on function public.library_expire_reservations_v1(uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- What this caller may act for (used by the service for read filters): themselves, or a child through the verified guardian contract.
-- ---------------------------------------------------------------------------
create function public.library_my_borrowers_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_students uuid[] := '{}'; v_staff uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if v_role = 'student' then
    select coalesce(array_agg(s.id), '{}') into v_students from public.students s where s.tenant_id = p_tenant_id and s.user_id = p_actor_id;
  elsif v_role = 'parent' then
    select coalesce(array_agg(distinct sg.student_id), '{}') into v_students from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
     where sg.tenant_id = p_tenant_id and g.user_id = p_actor_id and private.library_guardian_ok(p_tenant_id, p_actor_id, sg.student_id);
  else
    select id into v_staff from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_actor_id;
  end if;
  return jsonb_build_object('role', v_role, 'student_ids', to_jsonb(v_students), 'staff_id', v_staff);
end $$;
revoke all on function public.library_my_borrowers_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_my_borrowers_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Retention purge (the only way a loan is ever deleted), and the event outbox worker
-- ---------------------------------------------------------------------------
create function public.library_loan_purge_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_years integer; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  select history_retention_years into v_years from public.library_borrowing_policies where tenant_id = p_tenant_id;
  v_years := coalesce(v_years, 7);
  if v_loan.status = 'issued' or v_loan.fine_status = 'pending' or exists (select 1 from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued','requested'))
     or v_loan.returned_on is null or v_loan.returned_on > current_date - (v_years * 365) then
    raise exception 'only closed, settled loans past the retention period can be purged' using errcode = 'P0409';
  end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.loan.purged', 'library_loans', p_loan_id::text, jsonb_build_object('reason', left(btrim(p_reason), 300), 'returned_on', v_loan.returned_on));
  delete from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  return jsonb_build_object('loan_id', p_loan_id, 'purged', true);
end $$;
revoke all on function public.library_loan_purge_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_loan_purge_v1(uuid, uuid, uuid, text) to service_role;

create function public.library_outbox_dispatch_v1(p_tenant_id uuid, p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.library_event_outbox%rowtype; v_sent integer := 0; v_failed integer := 0;
begin
  if pg_catalog.to_regprocedure('public.emit_domain_event(uuid,text,jsonb,text)') is null then return jsonb_build_object('adapter', 'unavailable', 'sent', 0, 'failed', 0); end if;
  for r in select * from public.library_event_outbox where tenant_id = p_tenant_id and status = 'pending' order by created_at limit greatest(least(coalesce(p_limit, 50), 500), 1) for update skip locked loop
    begin
      execute 'select public.emit_domain_event($1,$2,$3,$4)' using r.tenant_id, r.event_type, r.payload, r.idempotency_key;
      update public.library_event_outbox set status = 'sent', sent_at = now(), attempts = attempts + 1 where id = r.id; v_sent := v_sent + 1;
    exception when others then
      update public.library_event_outbox set attempts = attempts + 1, last_error = left(sqlerrm, 200) where id = r.id; v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('adapter', 'available', 'sent', v_sent, 'failed', v_failed);
end $$;
revoke all on function public.library_outbox_dispatch_v1(uuid, integer) from public, anon, authenticated;
grant execute on function public.library_outbox_dispatch_v1(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- One-time stock backfill for books that existed before this migration. Idempotent: every change is reported in library_stock_discrepancies,
-- accession conflicts are recorded instead of dropped, and re-running (here or via library_reconcile_stock_v1) changes nothing further.
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select tenant_id, id from public.library_books b where not exists (select 1 from public.library_copies c where c.tenant_id = b.tenant_id and c.book_id = b.id) order by tenant_id, id loop
    perform private.library_reconcile_stock(r.tenant_id, r.id);
  end loop;
end $$;
