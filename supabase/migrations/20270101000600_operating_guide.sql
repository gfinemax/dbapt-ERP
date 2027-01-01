-- Guidance only. No write path to budgets, account links or posted expenses.
create table finance.operating_guide_revisions (
  organization_id uuid not null references core.organizations(id),
  budget_id uuid not null,
  revision integer not null check (revision > 0),
  purpose text not null check (length(btrim(purpose)) between 1 and 600),
  examples text not null check (length(btrim(examples)) between 1 and 600),
  caution text not null check (length(btrim(caution)) between 1 and 600),
  proof text not null check (length(btrim(proof)) between 1 and 600),
  sample text not null check (length(btrim(sample)) between 1 and 600),
  reason text not null check (length(btrim(reason)) between 1 and 200),
  author_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, budget_id, revision)
);
alter table finance.operating_guide_revisions enable row level security;
revoke all on finance.operating_guide_revisions from public, anon, authenticated, service_role;
grant select, insert on finance.operating_guide_revisions to service_role;
notify pgrst, 'reload schema';
