begin;
do $$
declare
  org uuid := gen_random_uuid();
  writer uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  chair uuid := gen_random_uuid();
  budget uuid := gen_random_uuid();
  reserve uuid := gen_random_uuid();
  subject_id uuid := gen_random_uuid();
  detail uuid := gen_random_uuid();
  bank_account uuid := gen_random_uuid();
  first_draft text := gen_random_uuid()::text;
  second_draft text := gen_random_uuid()::text;
  pending_draft text := gen_random_uuid()::text;
  month_start date := date '2026-10-01';
  month_end date := date '2026-10-31';
  expense_date date := date '2026-10-20';
  item record;
  bank_id uuid;
  document jsonb;
  allocation jsonb;
  preview jsonb;
  shortage jsonb;
  adjustment jsonb;
  expected jsonb;
  request_body jsonb;
begin
  if has_function_privilege('authenticated','finance.prepare_bank_draft_budget_workflow(uuid,uuid,date,date,jsonb,text)','EXECUTE')
    or has_function_privilege('anon','finance.create_bank_draft_budget_adjustment(uuid,uuid,date,date,uuid,date,uuid,numeric,text,text)','EXECUTE') then
    raise exception 'A browser role can call the budget preparation commands';
  end if;
  insert into core.organizations(id,name) values(org,'Bank draft budget preparation fixture');
  insert into auth.users(id) values(writer),(reviewer),(chair);
  insert into finance.reimbursement_members(organization_id,user_id,display_name,permissions,active) values
    (org,writer,'오학동',array['ADMIN'],true),(org,reviewer,'장현제',array['APPROVE'],true),(org,chair,'안동연',array['ADMIN','APPROVE'],true);
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,approved_amount,monthly_amount,mapping_status)
    values(budget,org,2026,'제세공과금>통신비',1200000,100000,'CONFIRMED'),
      (reserve,org,2026,'예비비',3600000,0,'POLICY_REVIEW');
  insert into finance.expense_detail_items(id,budget_id,code,group_name,name,status) values
    (detail,budget,'PUBLIC-COMM','공공요금','통신비','CONFIRMED');
  insert into finance.account_subjects(id,organization_id,code,name,subject_type,normal_balance)
    values(subject_id,org,'TEST-COMM','통신비','지출','차변');
  insert into finance.account_subject_budget_links(organization_id,account_subject_id,budget_id,confirmed_by)
    values(org,subject_id,budget,chair);
  insert into finance.bank_accounts(id,organization_id,bank_name,account_name,account_no,account_type,account_purpose,opened_at)
    values(bank_account,org,'Fixture','Fixture',bank_account::text,'운영계좌','Test','2026-01-01');

  insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,payment_status,expense_kind,
    total_payment_amount,actual_expense_date,budget_id,budget_month,expense_detail_id,resolution_data)
    values(pending_draft,org,'PENDING-TELECOM','작성자','승인대기','지급전','BANK_POST_APPROVAL',183900,expense_date,budget,month_start,detail,
      '{"resolutionType":"BATCH","approvalStatus":"승인대기","paymentStatus":"지급전","budgetItem":"제세공과금>통신비"}');
  for item in select * from (values (first_draft,'PREP-1',30000),(second_draft,'PREP-2',2370)) as v(id,number,amount) loop
    bank_id:=gen_random_uuid();
    insert into finance.bank_transactions(id,organization_id,bank_account_id,transacted_at,description,withdrawal_amount,deposit_amount)
      values(bank_id,org,bank_account,'2026-10-20 12:00:00+09','Fixture withdrawal',item.amount,0);
    allocation:=jsonb_build_object('id',gen_random_uuid()::text,'accountTitle','통신비','budgetItem','예산 미편성 > 통신비','amount',item.amount::text);
    document:=jsonb_build_object('id',item.id,'author','오학동','approvalStatus','작성중','paymentStatus','지급전',
      'expenseKind','BANK_POST_APPROVAL','resolutionType','SINGLE','totalPaymentAmount',item.amount,
      'bankTransactionId',bank_id,'actualExpenseDate',expense_date,'operationExpenseDetail','통신비',
      'accountAllocations',jsonb_build_array(allocation),'approvalLine',
      '[{"approver":"안동연","order":1,"role":"최종결재","status":"결재대기"}]'::jsonb,
      'history','[{"actionType":"CREATED"}]'::jsonb);
    insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,payment_status,expense_kind,
      total_payment_amount,actual_expense_date,bank_transaction_id,resolution_data)
      values(item.id,org,item.number,'오학동','작성중','지급전','BANK_POST_APPROVAL',item.amount,expense_date,bank_id,document);
    insert into finance.expense_account_allocations(id,resolution_id,account_title,budget_item,amount,allocation_data)
      values(allocation->>'id',item.id,'통신비','예산 미편성 > 통신비',item.amount,allocation);
    insert into finance.expense_authorization_bindings(resolution_id,organization_id,author_user_id,steps,version)
      values(item.id,org,writer,'[]',1);
  end loop;

  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end);
  if preview#>>'{rows,0,state}' is distinct from 'PREPARE'
    or (preview#>>'{rows,0,budget,remaining}')::numeric is distinct from 983730
    or jsonb_array_length(preview->'shortages')<>0 then
    raise exception 'Monthly baseline blocked a proposal with annual capacity: %',preview;
  end if;
  -- Simulate an earlier approved allocation with a small annual ceiling.
  update approval.budgets set approved_amount=100000 where id=budget;
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end);
  shortage:=preview#>'{shortages,0}';
  if preview#>>'{rows,0,state}' is distinct from 'BUDGET_SHORTAGE' or preview#>>'{rows,1,state}' is distinct from 'BUDGET_SHORTAGE'
    or (shortage->>'amount')::numeric is distinct from 116270 or (shortage->>'annualShortage')::numeric is distinct from 116270
    or shortage#>>'{sources,0,id}' is distinct from reserve::text then
    raise exception 'Unexpected grouped balance: %',preview;
  end if;
  if exists(select 1 from finance.expense_workflow_audit_logs where resolution_id in (first_draft,second_draft)) then
    raise exception 'Preview wrote audit history';
  end if;
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,null,null,array[first_draft]);
  if preview#>>'{rows,0,state}' is distinct from 'BUDGET_EXCLUDED'
    or preview#>>'{rows,1,state}' is distinct from 'BUDGET_SHORTAGE'
    or (preview#>>'{shortages,0,amount}')::numeric is distinct from 86270
    or (preview#>>'{shortages,0,reflected,0,amount}')::numeric is distinct from 183900 then
    raise exception 'The exclusion did not preserve reflected commitments or remove only the selected proposal: %',preview;
  end if;
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,null,null,array[first_draft,second_draft,pending_draft]);
  if (preview#>>'{shortages,0,amount}')::numeric is distinct from 83900
    or (preview#>>'{shortages,0,draftCount}')::integer is distinct from 0
    or exists(select 1 from finance.expense_workflow_audit_logs where resolution_id in (first_draft,second_draft)) then
    raise exception 'Removing all proposals hid the existing deficit or wrote audit history: %',preview;
  end if;
  begin
    perform finance.create_bank_draft_budget_adjustment(org,writer,month_start,month_end,budget,month_start,reserve,116270,
      'Old amount','Fixture budget authority',array[first_draft]);
    raise exception 'An adjustment accepted the pre-exclusion shortage';
  exception when others then if sqlerrm not like '%부족액 또는 차감 가능 잔액%' then raise; end if; end;
  adjustment:=finance.create_bank_draft_budget_adjustment(org,writer,month_start,month_end,budget,month_start,reserve,86270,
    'Selected communications deficit','Fixture budget authority',array[first_draft]);
  if adjustment->>'status' is distinct from 'DRAFT' or (adjustment->>'amount')::numeric is distinct from 86270 then
    raise exception 'The adjustment could not use the reviewed amount';
  end if;
  perform approval.budget_governance_command(org,writer,'CANCEL_ADJUSTMENT',jsonb_build_object('id',adjustment->>'id'));
  adjustment:=finance.create_bank_draft_budget_adjustment(org,writer,month_start,month_end,budget,month_start,reserve,116270,
    'Communications deficit','Fixture budget authority');
  if adjustment->>'status' is distinct from 'DRAFT'
    or approval.budget_adjustment_net(budget,month_start)<>0 then raise exception 'Draft changed the official budget'; end if;
  begin
    perform finance.create_bank_draft_budget_adjustment(org,writer,month_start,month_end,budget,month_start,reserve,116270,
      'Duplicate','Fixture budget authority');
    raise exception 'Duplicate active adjustment was created';
  exception when others then if sqlerrm not like '%진행 중인 예산변경%' then raise; end if; end;
  perform approval.budget_governance_command(org,writer,'SUBMIT_ADJUSTMENT',jsonb_build_object('id',adjustment->>'id'));
  perform approval.budget_governance_command(org,chair,'APPROVE_ADJUSTMENT',jsonb_build_object('id',adjustment->>'id'));
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end);
  if preview#>>'{rows,0,state}' is distinct from 'PREPARE' or preview#>>'{rows,1,state}' is distinct from 'PREPARE'
    or jsonb_array_length(preview->'shortages')<>0 then raise exception 'Approved adjustment did not remove the shortage: %',preview; end if;
  select jsonb_agg(r||jsonb_build_object('referenceDate',preview->>'date','budgetId',r#>>'{budget,id}',
    'budgetMonth',r#>>'{budget,month}','detailId',r#>>'{budget,detailId}')) into expected
    from jsonb_array_elements(preview->'rows') r;
  begin
    perform finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,expected,null,array[first_draft]);
    raise exception 'An excluded draft could be prepared';
  exception when others then if sqlerrm not like '%변경됐어%' then raise; end if; end;
  begin
    perform finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,jsonb_set(expected,'{1,version}','0'));
    raise exception 'A stale selection was written';
  exception when others then if sqlerrm not like '%변경됐어%' then raise; end if; end;
  if exists(select 1 from finance.expense_resolutions where id in (first_draft,second_draft) and budget_id is not null) then
    raise exception 'The first draft was written when the second was stale';
  end if;
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,expected);
  if preview->>'prepared' is distinct from '2' or preview#>>'{rows,0,state}' is distinct from 'READY'
    or preview#>>'{rows,1,state}' is distinct from 'READY' or (preview#>>'{rows,0,budget,remaining}')::numeric is distinct from 0
    or (select count(*) from finance.expense_resolutions where id in (first_draft,second_draft) and approval_status='작성중'
      and payment_status='지급전' and budget_id=budget and expense_detail_id=detail and voucher_no is null)<>2
    or (select count(*) from finance.expense_workflow_audit_logs where resolution_id in (first_draft,second_draft)
      and action='AUTH:BUDGET_PREPARE')<>2 then
    raise exception 'Preparation changed workflow state or counted the linked drafts twice: %',preview;
  end if;
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,month_start,month_end,null,null,array[first_draft]);
  if preview#>>'{rows,0,state}' is distinct from 'READY'
    or preview#>>'{rows,0,reviewDetail,canExclude}' is distinct from 'false' then
    raise exception 'A linked draft could be excluded from the reflected budget';
  end if;

  for item in select id,resolution_data from finance.expense_resolutions where id in (first_draft,second_draft)
    order by resolution_no loop
    request_body:=jsonb_build_object('command','REQUEST','expected_binding_version',3,'after',
      item.resolution_data||jsonb_build_object('approvalStatus','승인대기','currentApprover','장현제 회계검토',
        'approvalLine',jsonb_set(item.resolution_data->'approvalLine','{0,status}','"결재대기"'),
        'history',item.resolution_data->'history'||'[{"actionType":"REQUESTED_APPROVAL"}]'::jsonb));
    if item.id=first_draft then
      if finance.legacy_expense_command(org,writer,'APPROVAL',item.id,item.resolution_data,request_body,'first-request')
        ->>'approvalStatus' is distinct from '승인대기' then raise exception 'Exact budget balance was rejected'; end if;

      -- Simulate a new commitment appearing after the other draft was prepared.
      insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,payment_status,
        total_payment_amount,actual_expense_date,budget_id,budget_month,expense_detail_id,resolution_data)
        values(gen_random_uuid()::text,org,'LATE-TELECOM','작성자','승인대기','지급전',1,expense_date,budget,month_start,detail,
          '{"resolutionType":"BATCH","approvalStatus":"승인대기","paymentStatus":"지급전","budgetItem":"제세공과금>통신비"}');
    else
      begin
        perform finance.legacy_expense_command(org,writer,'APPROVAL',item.id,item.resolution_data,request_body,'blocked-request');
        raise exception 'A new commitment did not block an over-budget request';
      exception when others then if sqlerrm not like '%연간 승인예산이%부족합니다%' then raise; end if; end;
    end if;
  end loop;
  if (select approval_status from finance.expense_resolutions where id=second_draft) is distinct from '작성중' then
    raise exception 'The request survived its failed balance check';
  end if;
end $$;
rollback;
