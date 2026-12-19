begin;
do $$
declare
  org uuid := gen_random_uuid();
  writer uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  final_approver uuid := gen_random_uuid();
  account uuid := gen_random_uuid();
  budget uuid := gen_random_uuid();
  small_budget uuid := gen_random_uuid();
  detail uuid := gen_random_uuid();
  small_detail uuid := gen_random_uuid();
  rid text := gen_random_uuid()::text;
  item_id text := gen_random_uuid()::text;
  steps jsonb;
  original jsonb;
  amendment jsonb;
  result jsonb;
  acct uuid:=gen_random_uuid();
  tx1 uuid:=gen_random_uuid();
  tx2 uuid:=gen_random_uuid();
  item2 text:=gen_random_uuid()::text;
  opts jsonb;
  snap jsonb;
  r finance.expense_resolutions;
begin
  if has_function_privilege('authenticated','finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)','EXECUTE') then
    raise exception 'The amendment RPC is available to a browser role';
  end if;
  insert into core.organizations(id,name) values(org,'Review amendment fixture');
  insert into auth.users(id) values(writer),(reviewer),(final_approver);
  insert into finance.reimbursement_members(organization_id,user_id,display_name,permissions,active) values
    (org,writer,'Writer',array['APPROVE'],true),(org,reviewer,'Reviewer',array['APPROVE'],true),
    (org,final_approver,'Final',array['ADMIN'],true);
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,approved_amount,monthly_amount) values
    (budget,org,2026,'Operations',12000,50),(small_budget,org,2026,'Insufficient',60,50);
  insert into finance.expense_detail_items(id,budget_id,code,group_name,name) values
    (detail,budget,'TEST','Operations','Supplies'),(small_detail,small_budget,'SMALL','Operations','Supplies');
  insert into finance.account_subjects(id,organization_id,code,name,subject_type,normal_balance) values(account,org,'TEST','Supplies','지출','차변');
  insert into finance.account_subject_budget_links(organization_id,account_subject_id,budget_id,confirmed_by) values
    (org,account,budget,final_approver),(org,account,small_budget,final_approver);
  steps := '[{"approver":"Reviewer","order":1,"role":"회계검토","status":"결재대기"},
    {"approver":"Final","order":2,"role":"최종결재","status":"대기"}]';
  insert into finance.bank_accounts(id,organization_id,bank_name,account_name,account_no,account_type,usage_status,opened_at)
    values(acct,org,'Bank','Account',org::text,'운영계좌','사용','2026-01-01');
  insert into finance.bank_transactions(id,organization_id,bank_account_id,transacted_at,description,withdrawal_amount,deposit_amount,classification_status)
    values(tx1,org,acct,'2026-08-03','first',65,0,'UNREVIEWED'),(tx2,org,acct,'2026-08-07','second',35,0,'RECOMMENDED');
  original:=jsonb_build_object('id',rid,'author','Writer','approvalStatus','승인대기','paymentStatus','지급전',
    'totalPaymentAmount',100,'settlementStatus','정산없음','resolutionType','BATCH','subject','Original',
    'currentApprover','Reviewer 회계검토','approvalLine',steps,'representativeAccountTitle','Communication',
    'history','[{"actionType":"REQUESTED_APPROVAL"}]'::jsonb,
    'bankTransactions',jsonb_build_array(
      jsonb_build_object('id',tx1,'itemId',item_id,'transactionDate','2026-08-03','amount',65),
      jsonb_build_object('id',tx2,'itemId',item2,'transactionDate','2026-08-07','amount',35)),
    'expenseItems',jsonb_build_array(
      jsonb_build_object('id',item_id,'bankTransactionId',tx1,'expenseDate','2026-08-03','totalAmount',65,
        'vendorName','Post','itemTitle','2026-08-03 Post Communication','accountTitle','Communication','budgetItem','Operations'),
      jsonb_build_object('id',item2,'bankTransactionId',tx2,'expenseDate','2026-08-07','totalAmount',35,
        'vendorName','Post','itemTitle','Manual','accountTitle','Communication','budgetItem','Operations')));
  insert into finance.expense_resolutions(id,organization_id,resolution_no,subject,author_label,current_approver_label,
    approval_status,payment_status,total_payment_amount,actual_expense_date,budget_month,expense_kind,resolution_data)
    values(rid,org,'MULTI-TEST','Original','Writer','Reviewer 회계검토','승인대기','지급전',100,'2026-08-07','2026-08-01','BANK_POST_APPROVAL',original);
  insert into finance.expense_resolution_items(id,resolution_id,item_kind,item_no,item_data,total_amount) values
    (item_id,rid,'BATCH',1,original->'expenseItems'->0,65),(item2,rid,'BATCH',2,original->'expenseItems'->1,35);
  insert into finance.expense_authorization_bindings(resolution_id,organization_id,author_user_id,steps,version) values
    (rid,org,writer,jsonb_build_array(jsonb_build_object('order',1,'approver_user_id',reviewer,'legacy_step',(steps->0)-'status'),
      jsonb_build_object('order',2,'approver_user_id',final_approver,'legacy_step',(steps->1)-'status')),2);


  if finance.expense_accounting_review_options(org,reviewer,rid)->>'blockedReason' is null then
    raise exception 'non-admin access'; end if;
  update finance.reimbursement_members set permissions=array['ADMIN','APPROVE'] where organization_id=org and user_id=reviewer;
  opts:=finance.expense_accounting_review_options(org,reviewer,rid);
  snap:=opts->'banks';
  if jsonb_array_length(snap) is distinct from 2 or snap#>>'{0,id}'<>tx1::text or snap#>>'{1,id}'<>tx2::text
    or opts ? 'bank' then raise exception 'bad multi context %',opts; end if;
  select * into strict r from finance.expense_resolutions where id=rid;
  r.resolution_data:=jsonb_set(jsonb_set(original,'{bankTransactions,0,amount}','35'),'{bankTransactions,1,amount}','65');
  if finance.review_bank_context(r)->>'blockedReason' is null then raise exception 'invalid link accepted'; end if;
  r.resolution_data:=jsonb_set(original,'{expenseItems,1,bankTransactionId}',to_jsonb(tx1));
  if finance.review_bank_context(r)->>'blockedReason' is null then raise exception 'duplicate accepted'; end if;
  amendment:=jsonb_build_object('classification',jsonb_build_object('accountId',account,'budgetId',budget,'detailId',detail),'banks',snap);
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment #- '{banks,1}','partial');
    raise exception 'partial snapshot accepted';
  exception when others then if sqlerrm not like '%통장거래가 변경%' then raise; end if; end;
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',jsonb_set(amendment,'{banks,1,status}','"CONFIRMED"'),'stale');
    raise exception 'stale snapshot accepted';
  exception when others then if sqlerrm not like '%통장거래가 변경%' then raise; end if; end;
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment||jsonb_build_object('classification',
      jsonb_build_object('accountId',account,'budgetId',small_budget,'detailId',small_detail)),'over');
    raise exception 'budget failure expected';
  exception when others then if sqlerrm not like '%연간 승인예산이%부족합니다%' then raise; end if; end;
  if exists(select from finance.bank_transactions where organization_id=org and confirmed_account_subject_id is not null)
    or exists(select from finance.bank_transaction_classification_audit_logs where organization_id=org)
    or (select resolution_data from finance.expense_resolutions where id=rid) is distinct from original
    then raise exception 'partial write'; end if;

  begin
    update finance.bank_transactions set classification_status='DEFERRED' where id=tx2;
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment,'deferred');
    raise exception 'deferred withdrawal accepted';
  exception when others then if sqlerrm not like '%분류 상태%' then raise; end if; end;
  begin
    update finance.bank_transactions set classified_at=now() where id=tx2;
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment,'drift');
    raise exception 'changed withdrawal accepted';
  exception when others then if sqlerrm not like '%통장거래가 변경%' then raise; end if; end;
  result:=finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment,'ok');
  if finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',amendment,'ok') is distinct from result
    or result->'approvalLine' is distinct from steps or result->>'approvalStatus' is distinct from '승인대기'
    or result->'bankTransactions' is distinct from original->'bankTransactions'
    or result#>>'{expenseItems,0,itemTitle}' is distinct from '2026-08-03 Post Supplies'
    or result#>>'{expenseItems,1,itemTitle}' is distinct from 'Manual'
    or (select count(*) from finance.bank_transactions where organization_id=org and confirmed_account_subject_id=account
      and classification_status='CONFIRMED')<>2
    or (select count(*) from finance.bank_transaction_classification_audit_logs where organization_id=org)<>2
    or (select count(*) from finance.expense_resolution_items where resolution_id=rid and item_data->>'accountTitle'='Supplies')<>2
    or (select version from finance.expense_authorization_bindings where resolution_id=rid)<>3
    then raise exception 'failed multi correction'; end if;
end $$;
rollback;
