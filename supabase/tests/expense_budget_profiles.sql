begin;
do $$
declare
  org uuid := gen_random_uuid();
  other_org uuid := gen_random_uuid();
  result jsonb;
  month_start date;
  expected jsonb;
  actual jsonb;
begin
  if has_function_privilege('anon','finance.expense_budget_profiles(uuid,date[])','EXECUTE')
    or has_function_privilege('authenticated','finance.expense_budget_profiles(uuid,date[])','EXECUTE')
    or not has_function_privilege('service_role','finance.expense_budget_profiles(uuid,date[])','EXECUTE') then
    raise exception 'Unexpected reporting permissions';
  end if;

  insert into core.organizations(id,name) values (org,'Reporting fixture'), (other_org,'Other reporting fixture');
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,approved_amount,monthly_amount,mapping_status)
  values (gen_random_uuid(),org,2026,'Communications',120,10,'CONFIRMED'),
         (gen_random_uuid(),org,2027,'Communications',240,20,'CONFIRMED'),
         (gen_random_uuid(),other_org,2026,'Communications',360,30,'CONFIRMED');
  result := finance.expense_budget_profiles(org,array['2026-12-01','2026-12-31','2027-01-01','2028-01-01']::date[]);
  if (select count(*) from jsonb_object_keys(result)) <> 3 or finance.expense_budget_profiles(org,'{}'::date[]) <> '{}'::jsonb then
    raise exception 'Month normalization failed';
  end if;
  foreach month_start in array array['2026-12-01','2027-01-01','2028-01-01']::date[] loop
    expected := finance.reimbursement_budget_rows(org,month_start);
    select coalesce(jsonb_agg(item - 'mapping_status' - 'calculation_basis' order by item->>'budget_item'),'[]'::jsonb)
    into actual from jsonb_array_elements(result->to_char(month_start,'YYYY-MM')) item;
    if actual is distinct from expected or not (result ? to_char(month_start,'YYYY-MM')) then
      raise exception 'Month % differs from the single-month report',month_start;
    end if;
  end loop;
end $$;
rollback;
