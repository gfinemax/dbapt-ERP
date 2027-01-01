-- Server actions validate the current organization and administrator role.
create table finance.help_revisions (
  organization_id uuid not null references core.organizations(id),
  topic uuid not null,
  revision integer not null check (revision > 0),
  category text not null check (category in ('faq','policy')),
  title text not null check (length(btrim(title)) between 1 and 100),
  body text not null check (length(btrim(body)) between 1 and 3000),
  published boolean not null,
  reason text not null check (length(btrim(reason)) between 1 and 200),
  author_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  primary key (organization_id,topic,revision)
);
create table finance.help_feedback (
  organization_id uuid not null references core.organizations(id),
  actor_id uuid not null,
  kind text not null check (kind in ('vote','suggestion')),
  subject text not null check (length(btrim(subject)) between 1 and 80),
  helpful boolean,
  check ((kind='vote') = (helpful is not null)),
  primary key (organization_id,actor_id,kind,subject)
);
alter table finance.help_revisions enable row level security;
alter table finance.help_feedback enable row level security;
revoke all on finance.help_revisions, finance.help_feedback from public, anon, authenticated, service_role;
grant select, insert on finance.help_revisions to service_role;
grant select, insert, update on finance.help_feedback to service_role;
notify pgrst, 'reload schema';
