-- Independent of the spending plan. Keep the previous master and every document
-- association so the account used at signing remains reproducible.
create table finance.operating_subjects_2026 (
  organization_id uuid not null references finance.operating_decision_2026,
  account_id uuid not null references finance.account_subjects,
  original jsonb,
  applied jsonb not null,
  installed_at timestamptz not null default now(),
  installed_by text not null default session_user,
  primary key (organization_id,account_id)
);
create table finance.operating_document_accounts_2026 (
  organization_id uuid not null,
  resolution_id text not null,
  account_id uuid not null,
  original_title text not null,
  stamp text not null,
  installed_at timestamptz not null default now(),
  primary key (organization_id,resolution_id),
  foreign key (organization_id,account_id) references finance.operating_subjects_2026
);
alter table finance.operating_subjects_2026 enable row level security;
alter table finance.operating_document_accounts_2026 enable row level security;
revoke all on finance.operating_subjects_2026, finance.operating_document_accounts_2026 from public,anon,authenticated,service_role;
grant select on finance.operating_document_accounts_2026 to service_role;

-- Check only the signed sources at read time. The full eligibility review runs
-- at installation, never once per row on the interactive list.
create function finance.operating_account_stamp_2026(r finance.expense_resolutions)
returns text language sql stable security invoker set search_path='' set timezone='UTC' as $$
  select md5(jsonb_build_array(r.updated_at,r.budget_id,r.expense_detail_id,r.approval_status,
    r.payment_status,r.total_payment_amount,r.resolution_data,
    (select jsonb_agg(jsonb_build_array(b.id,b.classified_at,b.confirmed_account_subject_id,
        b.classification_status,b.withdrawal_amount) order by b.id)
     from finance.bank_transactions b where b.organization_id=r.organization_id and b.deleted_at is null
       and b.id in (select finance.vat_bank_ids(r))),
    (select jsonb_agg(jsonb_build_array(v.id,v.updated_at,v.approval_status,l.id,l.account_subject_id,
        l.debit_amount,l.credit_amount) order by v.id,l.id)
     from finance.vouchers v left join finance.voucher_lines l on l.voucher_id=v.id
     where v.organization_id=r.organization_id and v.expense_resolution_id=r.id and v.deleted_at is null)
  )::text)
$$;
revoke all on function finance.operating_account_stamp_2026(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.operating_account_stamp_2026(finance.expense_resolutions) to service_role;

-- PostgREST computed field. A subsequent correction, approval, or change to a
-- linked withdrawal or voucher invalidates this snapshot, never the original.
create function finance.operating_account_2026(finance.expense_resolutions)
returns text language sql stable security invoker set search_path='' set timezone='UTC' as $$
  select s.name from finance.operating_document_accounts_2026 a
  join finance.account_subjects s on s.organization_id=a.organization_id and s.id=a.account_id
  where a.organization_id=$1.organization_id and a.resolution_id=$1.id
    and $1.deleted_at is null and s.is_active and s.subject_type='지출' and s.normal_balance='차변'
    and a.stamp=finance.operating_account_stamp_2026($1)
$$;
revoke all on function finance.operating_account_2026(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.operating_account_2026(finance.expense_resolutions) to service_role;
notify pgrst,'reload schema';
