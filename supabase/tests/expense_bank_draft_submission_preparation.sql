begin;
do $$
declare
  org uuid := gen_random_uuid();
  writer uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  chair uuid := gen_random_uuid();
  budget uuid := gen_random_uuid();
  account uuid := gen_random_uuid();
  bank uuid := gen_random_uuid();
  draft text := gen_random_uuid()::text;
  missing_budget_draft text := gen_random_uuid()::text;
  pending_doc text := gen_random_uuid()::text;
  today date := (now() at time zone 'Asia/Seoul')::date;
  old_line jsonb := '[{"approver":"안동연","order":1,"role":"최종결재","status":"대기"}]';
  old_steps jsonb;
  original jsonb;
  before_result jsonb;
  expected jsonb;
  result jsonb;
  prepared jsonb;
  requested jsonb;
begin
  if has_function_privilege('authenticated','finance.prepare_bank_draft_submissions(uuid,uuid,date,date,jsonb)','execute') then
    raise exception 'The browser role can change workflow setup';
  end if;
  insert into core.organizations(id,name) values(org,'Bank draft preparation fixture');
  insert into auth.users(id) values(writer),(reviewer),(chair);
  insert into finance.reimbursement_members(organization_id,user_id,display_name,permissions,active) values
    (org,writer,'오학동',array['ADMIN'],true),(org,reviewer,'장현제',array['APPROVE'],true),(org,chair,'안동연',array['APPROVE','ADMIN'],true);
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,approved_amount,monthly_amount) values
    (budget,org,2026,'Fixture operating budget',12000,1000);
  insert into finance.bank_accounts(id,organization_id,bank_name,account_name,account_no,account_type,account_purpose,opened_at)
    values(account,org,'Fixture','Fixture',account::text,'운영계좌','Test','2026-01-01');
  insert into finance.bank_transactions(id,organization_id,bank_account_id,transacted_at,description,withdrawal_amount,deposit_amount)
    values(bank,org,account,'2026-10-10 12:00:00+09','Fixture withdrawal',100,0);
  original := jsonb_build_object('id',draft,'author','오학동','approvalStatus','작성중','paymentStatus','지급전',
    'expenseKind','BANK_POST_APPROVAL','totalPaymentAmount',100,'actualExpenseDate','2026-10-10','settlementStatus','정산없음',
    'bankTransactionId',bank,'budgetId',budget,'budgetMonth','2026-10-01','budgetSnapshot',jsonb_build_object('budgetPeriod','2026-10'),
    'approvalRoute','SECRETARY_CHAIR','approvalLine',old_line,'expenseItems','[]'::jsonb,'history','[{"actionType":"CREATED"}]'::jsonb);
  old_steps := jsonb_build_array(jsonb_build_object('order',1,'approver_user_id',chair,'legacy_step',(old_line->0)-'status'));
  insert into finance.expense_resolutions(id,organization_id,resolution_no,author_label,approval_status,payment_status,
    expense_kind,total_payment_amount,actual_expense_date,bank_transaction_id,budget_id,budget_month,resolution_data)
  values(draft,org,'PREPARE-1','오학동','작성중','지급전','BANK_POST_APPROVAL',100,'2026-10-10',bank,budget,'2026-10-01',original),
    (missing_budget_draft,org,'PREPARE-2','오학동','작성중','지급전','BANK_POST_APPROVAL',100,'2026-10-12',null,null,null,original||jsonb_build_object('id',missing_budget_draft)),
    (pending_doc,org,'PREPARE-3','오학동','승인대기','지급전','BANK_POST_APPROVAL',100,'2026-10-15',null,null,null,original||jsonb_build_object('id',pending_doc,'approvalStatus','승인대기'));
  insert into finance.expense_authorization_bindings(resolution_id,organization_id,author_user_id,steps,version)
    select id,org,writer,old_steps,1 from unnest(array[draft,missing_budget_draft,pending_doc]) id;

  begin
    perform finance.prepare_bank_draft_submissions(org,chair,'2026-01-01','2026-10-31');
    raise exception 'Another administrator could prepare drafts on behalf of the author';
  exception when others then if sqlerrm not like '%오학동 관리자 계정%' then raise; end if; end;
  before_result := finance.prepare_bank_draft_submissions(org,writer,'2026-01-01','2026-10-31');
  if jsonb_array_length(before_result->'rows')<>2 or before_result#>>'{rows,0,state}'<>'PREPARE'
    or before_result#>>'{rows,1,state}'<>'BUDGET_REVIEW' then raise exception 'The draft preview classified sources incorrectly'; end if;
  if exists(select 1 from finance.expense_workflow_audit_logs where resolution_id=draft) then
    raise exception 'Preview wrote to the workflow audit log';
  end if;
  expected := jsonb_build_array((before_result->'rows'->0)||jsonb_build_object('referenceDate',today));
  begin
    perform finance.prepare_bank_draft_submissions(org,writer,'2026-01-01','2026-10-31',
      jsonb_set(expected,'{0,version}','0'));
    raise exception 'A stale draft plan changed a document';
  exception when others then if sqlerrm not like '%계정 연결이 변경%' then raise; end if; end;
  result := finance.prepare_bank_draft_submissions(org,writer,'2026-01-01','2026-10-31',expected);
  select resolution_data into prepared from finance.expense_resolutions where id=draft;
  if result->>'prepared'<>'1' or result#>>'{rows,0,state}'<>'READY' or prepared->>'approvalStatus'<>'작성중'
    or prepared->>'author'<>'오학동' or prepared#>>'{approvalPolicy,referenceDate}'<>today::text
    or prepared->>'bankTransactionId'<>bank::text or prepared->>'budgetId'<>budget::text
    or prepared->>'totalPaymentAmount'<>'100' or prepared->'history'->0 is distinct from original->'history'->0
    or not exists(select 1 from finance.expense_authorization_bindings where resolution_id=draft and author_user_id=writer and version=2
      and steps#>>'{0,approver_user_id}'=reviewer::text and steps#>>'{1,approver_user_id}'=chair::text)
    or not exists(select 1 from finance.expense_workflow_audit_logs where resolution_id=draft and actor_id=writer and action='AUTH:SUBMISSION_PREPARE')
    or exists(select 1 from finance.expense_workflow_audit_logs where resolution_id in (missing_budget_draft,pending_doc)) then
    raise exception 'The confirmed plan did not preserve the expense or route it to the expected accounts';
  end if;

  requested := prepared||jsonb_build_object('approvalStatus','승인대기','currentApprover','장현제 회계검토',
    'approvalLine',jsonb_set(prepared->'approvalLine','{0,status}','"결재대기"'),
    'history',prepared->'history'||'[{"actionType":"REQUESTED_APPROVAL"}]'::jsonb);
  result := finance.legacy_expense_command(org,writer,'APPROVAL',draft,prepared,
    jsonb_build_object('command','REQUEST','after',requested,'expected_binding_version',2),'author-request');
  if result->>'approvalStatus'<>'승인대기' or result->>'currentApprover'<>'장현제 회계검토' then
    raise exception 'The author could not submit the prepared draft';
  end if;
end $$;
rollback;
