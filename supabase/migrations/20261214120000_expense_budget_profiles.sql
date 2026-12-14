-- Read-only multi-month reporting. Write validations keep using the existing single-month function.
create function finance.expense_budget_profiles(p_org uuid, p_months date[])
returns jsonb language sql stable security invoker set search_path='' as $$
 with months as (
   select distinct date_trunc('month', requested::timestamp)::date as month_start
   from unnest(p_months) requested where requested is not null
 ), entries as materialized(select * from finance.budget_effective_entries(p_org)),
 annual as materialized (
  select a.budget_id,coalesce(sum(a.amount) filter(where a.state='USED'),0) as used,
    coalesce(sum(a.amount) filter(where a.state='RESERVED'),0) as reserved,
    coalesce(sum(a.amount) filter(where a.state='PENDING'),0) as pending
  from finance.annual_budget_entries(p_org) a group by a.budget_id
 ),
 review as materialized(select x from jsonb_array_elements(finance.budget_review_queue(p_org)) x where (x->>'needs_review')::boolean)
 select coalesce(jsonb_object_agg(to_char(m.month_start,'YYYY-MM'), monthly.budgets), '{}'::jsonb)
 from months m cross join lateral (
  with unresolved as (
  select b.id,count(*) as n,
   count(*) filter(where r.x->>'suggested_month' is null and jsonb_array_length(coalesce(r.x->'lines','[]'))=0) as unknown_month
  from approval.budgets b cross join review r
  where b.organization_id=p_org and b.fiscal_year=extract(year from m.month_start)
   and (r.x->>'source_kind'<>'MANUAL' or r.x->>'source_id'=b.id::text)
   and (
    (r.x->>'suggested_budget'=b.budget_item and r.x->>'suggested_month'=m.month_start::text)
    or exists(select 1 from jsonb_array_elements(coalesce(r.x->'lines','[]')) l where l->>'budget_id'=b.id::text and l->>'month'=m.month_start::text)
    or (jsonb_array_length(coalesce(r.x->'lines','[]'))=0
     and (nullif(r.x->>'suggested_budget','') is null or r.x->>'suggested_budget'=b.budget_item)
     and (r.x->>'suggested_month' is null or r.x->>'suggested_month'=m.month_start::text))
   ) group by b.id
 ), rows as (
 select b.id,b.budget_item,b.mapping_status,b.calculation_basis,
 b.monthly_amount+approval.budget_adjustment_net(b.id,m.month_start) as monthly_amount,
 b.approved_amount+approval.budget_adjustment_net(b.id,null) as approved_amount,
 b.monthly_amount as base_monthly_amount,b.approved_amount as base_approved_amount,
 approval.budget_adjustment_net(b.id,m.month_start) as monthly_adjustment_amount,
 approval.budget_adjustment_net(b.id,null) as annual_adjustment_amount,
 b.executed_amount as annual_recorded_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='QUICK'),0) as quick_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='PERSONAL'),0) as personal_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='RESOLUTION'),0) as resolution_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='MANUAL'),0) as manual_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.paid_at is null and e.source_kind<>'MANUAL'),0) as unpaid_amount,
 coalesce(sum(e.amount) filter(where e.state='RESERVED'),0) as reserved_amount,
 coalesce(sum(e.amount) filter(where e.state='PENDING'),0) as pending_amount,
 coalesce((select n from unresolved u where u.id=b.id),0) as unresolved_count,
 coalesce((select unknown_month from unresolved u where u.id=b.id),0) as unresolved_unknown_month_count,
 coalesce((select a.used from annual a where a.budget_id=b.id),0) as annual_used_amount,
 coalesce((select a.reserved from annual a where a.budget_id=b.id),0) as annual_reserved_amount,
 coalesce((select a.pending from annual a where a.budget_id=b.id),0) as annual_pending_amount
 from approval.budgets b left join entries e on e.budget_id=b.id and e.month=m.month_start
 where b.organization_id=p_org and b.fiscal_year=extract(year from m.month_start)
 group by b.id)
 select coalesce(jsonb_agg(to_jsonb(rows) order by budget_item),'[]') as budgets from rows
 ) monthly;
$$;

revoke execute on function finance.expense_budget_profiles(uuid,date[]) from public, anon, authenticated;
grant execute on function finance.expense_budget_profiles(uuid,date[]) to service_role;
notify pgrst, 'reload schema';
