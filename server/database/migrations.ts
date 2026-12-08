export interface Migration {
  id: number
  name: string
  sql: string
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'initial schema',
    sql: `
create table vendors (
  vendor_id text primary key,
  name text not null,
  country text,
  city text,
  currency text,
  in_sap integer not null default 1,
  contact_email text
);

create table materials (
  material text primary key,
  description text not null,
  kind text not null check (kind in ('item', 'product')),
  material_group text,
  unit text
);

create table bom_lines (
  product text not null,
  position text not null,
  item text not null,
  quantity text not null,
  unit text,
  valid_from text,
  primary key (product, position)
);

create table costed_lines (
  product text not null,
  position text not null,
  item text not null,
  quantity text not null,
  unit_cost text not null,
  line_value text not null,
  currency text not null,
  costing_date text not null,
  source_row integer,
  primary key (product, position)
);

create table price_conditions (
  id integer primary key,
  vendor_id text not null,
  material text not null,
  price text not null,
  currency text not null,
  per text not null,
  valid_from text not null,
  valid_to text not null,
  source_row integer
);
create index price_conditions_material on price_conditions (material);

create table fx_rates (
  currency text not null,
  valid_from text not null,
  rate text not null,
  primary key (currency, valid_from)
);

create table old_bom_products (
  product text primary key,
  description text,
  costing_date text,
  material_cost text not null,
  fx_rates text not null default '{}',
  source_file text not null
);

create table old_bom_lines (
  id integer primary key,
  product text not null,
  item text not null,
  description text,
  quantity text not null,
  unit_cost text not null,
  line_cost text not null,
  source_file text not null,
  source_sheet text not null,
  source_row integer not null
);
create index old_bom_lines_product on old_bom_lines (product);

create table old_bom_prices (
  id integer primary key,
  product text not null,
  item text not null,
  vendor_id text,
  vendor_name text not null,
  currency text not null,
  price text not null,
  per text not null,
  myr_per_unit text not null,
  source_file text not null,
  source_sheet text not null,
  source_row integer not null
);
create index old_bom_prices_product on old_bom_prices (product, item);

create table price_history (
  id integer primary key,
  material text not null,
  match_method text,
  vendor_id text,
  vendor_name text not null,
  effective_date text not null,
  price text not null,
  currency text not null,
  per text not null,
  remark text not null default '',
  pending integer not null default 0,
  source_file text not null,
  source_sheet text not null,
  source_row integer not null
);
create index price_history_material on price_history (material, vendor_id);

create table import_runs (
  id integer primary key,
  started_at text not null,
  finished_at text,
  started_by integer,
  status text not null,
  summary text
);

create table import_issues (
  id integer primary key,
  run_id integer not null references import_runs (id),
  severity text not null,
  code text not null,
  message text not null,
  source_file text,
  source_row integer
);

create table users (
  id integer primary key,
  email text not null unique collate nocase,
  name text not null,
  role text not null check (role in ('supplier', 'item_manager', 'procurement', 'admin')),
  vendor_id text references vendors (vendor_id),
  password_hash text not null,
  active integer not null default 1,
  failed_logins integer not null default 0,
  locked_until text,
  demo integer not null default 0,
  created_at text not null,
  created_by integer
);

create table sessions (
  token_hash text primary key,
  user_id integer not null references users (id),
  created_at text not null,
  expires_at text not null
);

create table submissions (
  id integer primary key,
  vendor_id text not null references vendors (vendor_id),
  material text not null references materials (material),
  price text not null,
  currency text not null,
  per integer not null check (per in (1, 100, 1000)),
  effective_date text not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  previous_price text,
  previous_currency text,
  previous_per text,
  change_pct text,
  flags text not null default '[]',
  submitted_by integer not null references users (id),
  submitted_at text not null,
  decided_by integer references users (id),
  decided_at text,
  decision_note text,
  exported_at text
);
create unique index submissions_no_double on submissions (vendor_id, material, effective_date)
  where status in ('pending', 'approved');
create index submissions_status on submissions (status);

create table audit_log (
  id integer primary key,
  at text not null,
  user_id integer,
  user_email text,
  action text not null,
  entity text,
  entity_id text,
  old_value text,
  new_value text,
  reason text,
  request_id text
);
create trigger audit_log_no_update before update on audit_log
begin
  select raise(abort, 'the audit log cannot be changed');
end;
create trigger audit_log_no_delete before delete on audit_log
begin
  select raise(abort, 'the audit log cannot be deleted');
end;

create table ai_calls (
  id integer primary key,
  at text not null,
  user_id integer,
  product text not null,
  model text,
  prompt_version text not null,
  ai_used integer not null,
  fallback_reason text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd text,
  seconds real not null default 0,
  checker_problems text
);

create table ai_answers (
  id integer primary key,
  product text not null,
  facts_hash text not null,
  created_at text not null,
  created_by integer,
  model text,
  ai_used integer not null,
  answer text not null
);
create index ai_answers_product on ai_answers (product, facts_hash);

create table outbox (
  id integer primary key,
  at text not null,
  to_user_id integer,
  to_role text,
  subject text not null,
  body text not null
);
`,
  },
]
