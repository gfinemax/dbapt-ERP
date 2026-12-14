begin;
do $$
declare
  org uuid:=gen_random_uuid();
  budget uuid:=gen_random_uuid();
  next_budget uuid:=gen_random_uuid();
  supply_budget uuid:=gen_random_uuid();
  doc uuid:=gen_random_uuid();
  resolution text:=gen_random_uuid()::text;
  dec_total jsonb;
  jan_total jsonb;
begin
  if has_function_privilege('authenticated','finance.annual_budget_entries(uuid)','EXECUTE')
    or has_function_privilege('anon','finance.assert_annual_budget_capacity(uuid,uuid,numeric,text,text)','EXECUTE') then
    raise exception 'Budget internals must not be exposed to browser roles';
  end if;
  insert into core.organizations(id,name) values(org,'Annual capacity test');
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,approved_amount,monthly_amount,mapping_status)
  values(budget,org,2026,'Communications',100,10,'CONFIRMED'),
    (next_budget,org,2027,'Communications',100,0,'CONFIRMED'),
    (supply_budget,org,2026,'Supplies',20,0,'CONFIRMED');
  insert into finance.quick_expense_records(organization_id,source_type,payment_method,occurred_at,amount,
    counterparty,usage_description,budget_item,approval_skip_reason,direct_expense_decision,record_status,recorded_by_label)
  values(org,'MANUAL','CASH','2026-12-01 12:00:00+09',40,'Test','December spending','Communications',
    'Test','ALLOWED','RECORDED','Tester');
  insert into approval.documents(id,organization_id,document_no,document_type,title,drafter_label,
    approval_status,budget_year,budget_item,amount)
  values(doc,org,'ANNUAL-DOC','EXPENSE','Pending reservation','Tester','SUBMITTED',2026,'Communications',60);
  begin
    insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,
      payment_status,total_payment_amount,budget_id,budget_month,resolution_data)
    values(resolution,org,'ANNUAL-RESOLUTION','Tester','승인대기','지급전',1,budget,'2026-12-01','{}');
    raise exception 'A pending document did not reserve annual capacity';
  exception when others then
    if sqlerrm not like '연간 승인예산이 1원 부족합니다.%' then raise; end if;
  end;
  insert into approval.budget_reservations(document_id,budget_id,amount) values(doc,budget,60);
  update approval.documents set approval_status='APPROVED' where id=doc;
  insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,
    payment_status,total_payment_amount,budget_id,budget_month,approval_document_id,resolution_data)
  values(resolution,org,'ANNUAL-RESOLUTION','Tester','승인대기','지급전',60,budget,'2026-12-01',doc,'{}');
  select x.value into dec_total from jsonb_array_elements(finance.reimbursement_budget_rows(org,'2026-12-01')) x
  where x.value->>'id'=budget::text;
  if (dec_total->>'annual_used_amount')::numeric is distinct from 40
    or (dec_total->>'annual_pending_amount')::numeric is distinct from 60
    or (dec_total->>'annual_reserved_amount')::numeric is distinct from 0
    or (dec_total->>'quick_amount')::numeric is distinct from 40 then
    raise exception 'The reservation and linked resolution must be counted once while preserving December spending: %',dec_total;
  end if;
  update finance.expense_resolutions set approval_status='반려' where id=resolution;
  update approval.budget_reservations set status='RELEASED',released_amount=amount where document_id=doc;
  perform finance.assert_annual_budget_capacity(org,budget,60);
  insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,
    payment_status,total_payment_amount,actual_expense_date,resolution_data)
  values(gen_random_uuid()::text,org,'ANNUAL-SPLIT','Tester','승인대기','지급전',60,'2026-12-01',
    '{"resolutionType":"BATCH","expenseItems":[{"budgetItem":"Communications","expenseDate":"2026-11-15","totalAmount":40},
      {"budgetItem":"Supplies","expenseDate":"2026-12-01","totalAmount":20}]}');
  if (select sum(amount) from finance.annual_budget_entries(org) where budget_id=supply_budget) is distinct from 20
    or (select sum(amount) from finance.annual_budget_entries(org) where budget_id=budget) is distinct from 80 then
    raise exception 'Split resolution did not reserve each official budget separately';
  end if;
  insert into finance.quick_expense_records(organization_id,source_type,payment_method,occurred_at,amount,
    counterparty,usage_description,budget_item,approval_skip_reason,direct_expense_decision,record_status,recorded_by_label)
  values(org,'MANUAL','CASH','2026-12-31 15:05:00+00',100,'Test','January spending','Communications',
    'Test','ALLOWED','RECORDED','Tester');
  select x.value into jan_total from jsonb_array_elements(finance.reimbursement_budget_rows(org,'2027-01-01')) x
  where x.value->>'id'=next_budget::text;
  if (jan_total->>'annual_used_amount')::numeric is distinct from 100
    or (jan_total->>'quick_amount')::numeric is distinct from 100 then
    raise exception 'January spending used the wrong fiscal year or required a monthly limit: %',jan_total;
  end if;
end $$;
rollback;
