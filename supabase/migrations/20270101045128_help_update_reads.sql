-- Reads are scoped to the authenticated actor by the help server actions.
create table finance.help_update_reads (
  organization_id uuid not null references core.organizations(id),
  actor_id uuid not null,
  update_key text not null check (length(update_key) between 1 and 128),
  read_at timestamptz not null default now(),
  primary key (organization_id, actor_id, update_key)
);
alter table finance.help_update_reads enable row level security;
revoke all on finance.help_update_reads from public, anon, authenticated, service_role;
grant select, insert on finance.help_update_reads to service_role;
notify pgrst, 'reload schema';
