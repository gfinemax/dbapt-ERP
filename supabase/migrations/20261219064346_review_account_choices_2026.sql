-- The accounting-review picker and its save validator share this function.
-- The official budget/detail pairs still come exclusively from the existing gate.
grant select (organization_id,account_id) on finance.operating_subjects_2026 to service_role;

create or replace function finance.review_debit_choices(src finance.expense_resolutions)
returns table(account_id uuid,account_name text,budget_id uuid,budget_name text,detail_id uuid,detail_name text)
language sql stable security invoker set search_path='' as $$
  with direct as materialized (
    select * from finance.expense_review_classification_choices(src)
  ), chart as (
    -- A budget with several account targets needs the approved detail mapping.
    select code,min(account) as title from finance.operating_chart_2026()
    group by code having count(distinct account)=1
  ), mapped as materialized (
    select d.*,s.id as new_id,s.name as new_name
    from direct d
    join approval.budgets b on b.organization_id=src.organization_id and b.id=d.budget_id and b.fiscal_year=2026
    join chart c on c.code=b.budget_code
    join finance.account_subjects s on s.organization_id=src.organization_id and s.name=c.title
      and s.is_active and s.is_primary and s.subject_type='지출' and s.normal_balance='차변'
    join finance.operating_subjects_2026 install on install.organization_id=s.organization_id and install.account_id=s.id
    where (s.id=d.account_id or (d.account_name,c.title) in (
      ('조합장 급여','급여'),('사무직원 급여','급여'),('임대료','지급임차료'),('사무용품비','소모품비'),
      ('복리후생비(식대)','복리후생비'),('여비교통비(주유)','여비교통비'),('여비교통비(주차료)','여비교통비')))
      and not exists(select from finance.account_subject_budget_links l where l.organization_id=s.organization_id
        and l.account_subject_id=s.id and l.budget_id=b.id and l.status='ENDED')
  ), legacy as (
    select * from direct except select account_id,account_name,budget_id,budget_name,detail_id,detail_name from mapped
  ), candidates as (
    select distinct s.id,s.name,d.budget_id,d.budget_name,d.detail_id,d.detail_name
    from legacy d join finance.account_subjects s on s.organization_id=src.organization_id
      and s.is_active and s.subject_type='지출' and s.normal_balance='차변'
      and (s.parent_id is null or s.parent_id=d.account_id)
      and (s.name=d.account_name||'('||d.detail_name||')'
        or (d.account_name='여비교통비' and d.detail_name='여비·교통·주차비' and s.name in ('여비교통비(주유)','여비교통비(주차료)'))
        or (d.account_name='복리후생비' and d.detail_name='식대·간식비' and s.name='복리후생비(식대)'))
    where src.expense_kind='BANK_POST_APPROVAL' and not exists (
      select 1 from finance.account_subject_budget_links l
      join approval.budgets b on b.id=l.budget_id and b.organization_id=src.organization_id
      where l.organization_id=src.organization_id and l.account_subject_id=s.id
        and b.fiscal_year=extract(year from finance.expense_review_budget_month(src))
        and (l.status='ACTIVE' or (l.status='ENDED' and b.id=d.budget_id))
    )
  )
  select new_id,new_name,budget_id,budget_name,detail_id,detail_name from mapped
  union select * from legacy
  union select * from candidates where id in (select id from candidates group by id having count(*)=1)
$$;

revoke all on function finance.review_debit_choices(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.review_debit_choices(finance.expense_resolutions) to service_role;
notify pgrst,'reload schema';
