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
  approval jsonb;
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
  original := jsonb_build_object('id',rid,'author','Writer','approvalStatus','승인대기','paymentStatus','지급전',
    'totalPaymentAmount',100,'settlementStatus','정산없음','resolutionType','SINGLE','subject','Original',
    'currentApprover','Reviewer 회계검토','approvalLine',steps,'expenseItems','[]'::jsonb,
    'evidenceMaterials','["Bank statement"]'::jsonb,'evidenceKind','BANK_TRANSFER','evidenceStatus','ALTERNATIVE',
    'singleItems',jsonb_build_array(jsonb_build_object('id',item_id,'itemName','Paper','totalAmount',100)),
    'history','[{"actionType":"REQUESTED_APPROVAL"}]'::jsonb);
  insert into finance.expense_resolutions(id,organization_id,resolution_no,subject,author_label,current_approver_label,
    approval_status,payment_status,total_payment_amount,actual_expense_date,budget_month,resolution_data,evidence_kind,evidence_status)
    values(rid,org,'REVIEW-TEST','Original','Writer','Reviewer 회계검토','승인대기','지급전',100,'2026-10-15','2026-10-01',original,'BANK_TRANSFER','ALTERNATIVE');
  insert into finance.expense_resolution_items(id,resolution_id,item_kind,item_no,item_data,total_amount)
    values(item_id,rid,'SINGLE',1,original->'singleItems'->0,100);
  insert into finance.expense_authorization_bindings(resolution_id,organization_id,author_user_id,steps,version) values
    (rid,org,writer,jsonb_build_array(jsonb_build_object('order',1,'approver_user_id',reviewer,'legacy_step',(steps->0)-'status'),
      jsonb_build_object('order',2,'approver_user_id',final_approver,'legacy_step',(steps->1)-'status')),2);

  begin
    perform finance.amend_expense_accounting_review(org,final_approver,rid,2,'Test','{"subject":"Forbidden"}','wrong-actor');
    raise exception 'The final approver amended another review step';
  exception when others then if sqlerrm not like '%현재 차례%' then raise; end if; end;
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test','{"budgetMonth":"2026-11-01","totalPaymentAmount":1}','wrong-fields');
    raise exception 'The reviewer changed protected source fields';
  exception when others then if sqlerrm not like '%변경할 항목%' then raise; end if; end;
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test',jsonb_build_object('classification',
      jsonb_build_object('accountId',account,'budgetId',small_budget,'detailId',small_detail)),'insufficient');
    raise exception 'The reviewer exceeded the budget';
  exception when others then if sqlerrm not like '%연간 승인예산이%부족합니다%' then raise; end if; end;
  if (select resolution_data from finance.expense_resolutions where id=rid) is distinct from original then
    raise exception 'A rejected amendment modified the resolution';
  end if;

  if jsonb_array_length(finance.expense_accounting_review_options(org,reviewer,rid)->'options')<>2 then
    raise exception 'The reviewer could not load the official classification options';
  end if;
  amendment := jsonb_build_object('subject','Corrected','missingEvidenceReason','Receipt lost','itemNames',jsonb_build_object(item_id,'Copy paper'),
    'classification',jsonb_build_object('accountId',account,'budgetId',budget,'detailId',detail));
  result := finance.amend_expense_accounting_review(org,reviewer,rid,2,'Checked supporting document',amendment,'saved');
  if result->>'approvalStatus'<>'승인대기' or result->>'currentApprover'<>original->>'currentApprover'
    or result->>'missingEvidenceReason' is distinct from 'Receipt lost'
    or (select missing_evidence_reason from finance.expense_resolutions where id=rid) is distinct from 'Receipt lost'
    or not (result#>'{history,-1,changes}' @> '[{"label":"영수증 미첨부 사유","before":"","after":"Receipt lost"}]'::jsonb)
    or result->'approvalLine' is distinct from steps or result->>'paymentStatus'<>'지급전'
    or result->>'totalPaymentAmount'<>'100' or result->'history'->0 is distinct from original->'history'->0
    or result#>>'{budgetSnapshot,annualRemainingAmount}'<>'11900' or result#>>'{history,-1,actionLabel}'<>'회계검토 중 보완'
    or not exists(select 1 from finance.expense_resolution_items where id=item_id and item_data->>'itemName'='Copy paper')
    or not exists(select 1 from finance.expense_resolutions where id=rid and budget_id=budget and budget_month='2026-10-01' and expense_detail_id=detail)
    or not exists(select 1 from finance.expense_account_allocations where resolution_id=rid and account_title='Supplies' and amount=100)
    or not exists(select 1 from finance.expense_workflow_audit_logs where resolution_id=rid and actor_id=reviewer and before_data=original and after_data=result) then
    raise exception 'The amendment failed to preserve the workflow or synchronize its classification and audit';
  end if;
  if finance.amend_expense_accounting_review(org,reviewer,rid,2,'Checked supporting document',amendment,'saved') is distinct from result then
    raise exception 'The amendment retry was not idempotent';
  end if;
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,2,'Test','{"memo":"Stale"}','stale');
    raise exception 'A stale version overwrote the amendment';
  exception when others then if sqlerrm not like '%문서 또는 결재선이 변경%' then raise; end if; end;

  amendment := jsonb_build_object('receipt',jsonb_build_object(
    'id',repeat('a',64),'fileName','receipt.pdf','fileSize',120,'contentType','application/pdf',
    'storagePath',org||'/'||reviewer||'/expense-resolutions/REVIEW-TEST/'||repeat('a',64)||'.pdf'));
  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,3,'Attach receipt',
      jsonb_set(amendment,'{receipt,storagePath}','"another-user/receipt.pdf"'),'wrong-owner');
    raise exception 'Accepted a receipt from an unrelated storage path';
  exception when others then if sqlerrm not like '%영수증 파일%' then raise; end if; end;
  result := finance.amend_expense_accounting_review(org,reviewer,rid,3,'Attach receipt',amendment,'attached');
  if finance.amend_expense_accounting_review(org,reviewer,rid,3,'Attach receipt',amendment,'attached') is distinct from result
    or result#>>'{evidenceFiles,0,fileName}' is distinct from 'receipt.pdf'
    or result ? 'missingEvidenceReason' or result->'approvalLine' is distinct from steps
    or result#>>'{history,-1,changes,0,label}' is distinct from '영수증 첨부'
    or not exists(select 1 from finance.expense_resolutions where id=rid and missing_evidence_reason is null
      and evidence_kind='SIMPLE_RECEIPT' and evidence_status='GENERAL')
    or (select count(*) from finance.expense_resolution_evidence where resolution_id=rid and evidence_type='영수증')<>1 then
    raise exception 'Receipt was not attached atomically';
  end if;

  begin
    perform finance.amend_expense_accounting_review(org,reviewer,rid,4,'Wrong file',
      jsonb_build_object('removeReceiptIds',jsonb_build_array(repeat('b',64))),'wrong-file');
    raise exception 'Accepted a receipt not linked to this document';
  exception when others then if sqlerrm not like '%영수증만 삭제%' then raise; end if; end;
  amendment := jsonb_build_object('removeReceiptIds',jsonb_build_array(repeat('a',64)));
  result := finance.amend_expense_accounting_review(org,reviewer,rid,4,'Remove duplicate',amendment,'removed');
  if finance.amend_expense_accounting_review(org,reviewer,rid,4,'Remove duplicate',amendment,'removed') is distinct from result
    or result->'evidenceFiles' is distinct from '[]'::jsonb or result->'evidenceAttached' is distinct from 'false'::jsonb
    or result->'evidenceMaterials' is distinct from original->'evidenceMaterials'
    or result->>'missingEvidenceReason' is distinct from 'Receipt lost'
    or result#>>'{history,-1,changes,0,label}' is distinct from '영수증 삭제'
    or result->'approvalLine' is distinct from steps
    or not exists(select 1 from finance.expense_resolutions where id=rid and missing_evidence_reason='Receipt lost'
      and evidence_kind='BANK_TRANSFER' and evidence_status='ALTERNATIVE')
    or exists(select 1 from finance.expense_resolution_evidence where resolution_id=rid) then
    raise exception 'Receipt removal did not restore the original evidence';
  end if;

  approval := result||jsonb_build_object('currentApprover','Final 최종결재','approvalLine',jsonb_build_array(
    steps->0||'{"status":"승인완료"}'::jsonb,steps->1||'{"status":"결재대기"}'::jsonb),
    'history',result->'history'||'[{"actionType":"APPROVED"}]'::jsonb);
  result := finance.legacy_expense_command(org,reviewer,'APPROVAL',rid,result,
    jsonb_build_object('command','APPROVE','after',approval,'expected_binding_version',5),'approve');
  if result->>'currentApprover'<>'Final 최종결재' or result->>'subject'<>'Corrected' then
    raise exception 'The amended document did not continue to final approval';
  end if;
end $$;
rollback;
