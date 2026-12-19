-- A system-created deposit subject needs durable provenance. Existing manual
-- links still require both user ids. Only the migration role can record a
-- system source, and its organization, account and subject must match exactly.
create table finance.bank_credit_link_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations,
  bank_account_id uuid not null unique references finance.bank_accounts,
  account_subject_id uuid not null unique references finance.account_subjects,
  withdrawal_id uuid not null references finance.bank_transactions,
  resolution_id text not null,
  installed_by text not null default session_user,
  installed_at timestamptz not null default now(),
  unique (id,organization_id,bank_account_id,account_subject_id)
);
create index bank_credit_link_sources_withdrawal on finance.bank_credit_link_sources(withdrawal_id);
alter table finance.bank_credit_link_sources enable row level security;
revoke all on finance.bank_credit_link_sources from public,anon,authenticated,service_role;

alter table finance.bank_account_subject_links
  add column system_source_id uuid,
  alter column created_by drop not null,
  alter column updated_by drop not null,
  add constraint bank_credit_origin check (
    (system_source_id is null and created_by is not null and updated_by is not null)
    or (system_source_id is not null and created_by is null and updated_by is null)
  ),
  add constraint bank_credit_source_fk
    foreign key (system_source_id,organization_id,bank_account_id,account_subject_id)
    references finance.bank_credit_link_sources(id,organization_id,bank_account_id,account_subject_id);
create index bank_credit_source_idx on finance.bank_account_subject_links(system_source_id)
  where system_source_id is not null;
