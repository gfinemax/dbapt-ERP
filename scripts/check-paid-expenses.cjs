// Run with @electric-sql/pglite on NODE_PATH. This test always creates an empty in-memory DB.
async function run() {
  const { createRequire } = await import("node:module");
  const { PGlite } = createRequire(__filename)("@electric-sql/pglite");
  const { readFileSync, readdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  const migrations = join(__dirname, "../supabase/migrations");
  const migration = version => readFileSync(join(migrations, readdirSync(migrations).find(name => name.startsWith(version))), "utf8");
  function excerpt(version, from, through) {
    const sql = migration(version);
    const start = sql.indexOf(from);
    const end = sql.indexOf(through, start);
    if (start < 0 || end < 0) throw new Error("Migration contract changed in " + version);
    return sql.slice(start, end);
  }
  const db = new PGlite();
  try {
    await db.exec(`
create schema core; create schema finance; create schema approval;
create role anon;create role authenticated;create role service_role;
create table core.organizations(id uuid primary key);
create table finance.expense_resolutions(id text primary key,organization_id uuid,total_payment_amount numeric,actual_expense_date date,expense_kind text,expense_timing text,expense_burden_type text,bank_transaction_id uuid,resolution_data jsonb,deleted_at timestamptz,approval_status text,budget_month date,budget_id uuid,disbursed_at timestamptz,payment_status text,resolution_no text,updated_at timestamptz,approval_document_id uuid,subject text,author_label text,voucher_status text,evidence_status text,direct_expense_decision text,accounting_date date);
create table finance.bank_transactions(id uuid primary key,organization_id uuid,transacted_at timestamptz,withdrawal_amount numeric,deposit_amount numeric,raw_payload jsonb,deleted_at timestamptz,classification_status text,transaction_kind text,description text,counterparty text,resolution_status text,confirmed_account_subject_id uuid);
create table finance.vouchers(id uuid primary key,voucher_no text,organization_id uuid,bank_transaction_id uuid,deleted_at timestamptz,approval_status text,expense_resolution_id text);
create table finance.voucher_lines(voucher_id uuid,debit_amount numeric,credit_amount numeric);
create table finance.corporate_card_transactions(id uuid primary key,organization_id uuid,approved_at timestamptz,amount numeric,merchant_name text,linked_resolution_id text);
create table finance.expense_resolution_bank_transactions(resolution_id text,organization_id uuid,bank_transaction_id uuid);
create table finance.account_subject_budget_links(organization_id uuid,account_subject_id uuid,budget_id uuid,status text);
create table finance.account_subjects(id uuid,organization_id uuid,is_active boolean,subject_type text,normal_balance text);
create table finance.quick_expense_records(id uuid,organization_id uuid,bank_transaction_id uuid,usage_description text,amount numeric,record_status text,occurred_at timestamptz,budget_item text,payment_method text,linked_resolution_id text);
create table finance.personal_reimbursements(id uuid,organization_id uuid,bank_transaction_id uuid,merchant text,purpose text,budget_id uuid,budget_month date,amount numeric,status text,paid_at timestamptz,source_quick_id uuid);
create table finance.budget_source_assignments(organization_id uuid,source_kind text,source_id text,state text,lines jsonb);
create table approval.budgets(id uuid primary key,organization_id uuid,fiscal_year int,budget_item text,approved_amount numeric,monthly_amount numeric,mapping_status text,executed_amount numeric,calculation_basis text);
create table approval.documents(id uuid,organization_id uuid,document_no text,title text,desired_execution_date date,payment_due_date date,created_at timestamptz,amount numeric,document_type text,is_out_of_budget boolean,approval_status text,budget_item text,deleted_at timestamptz,budget_year int);
create table approval.budget_reservations(id uuid,document_id uuid,budget_id uuid,status text,amount numeric,released_amount numeric);
create table approval.small_expenses(id uuid,description text,organization_id uuid,expense_date date,budget_id uuid,amount numeric,deleted_at timestamptz,review_status text,quick_record_id uuid);
create table finance.expense_authorization_bindings(organization_id uuid,resolution_id text,author_user_id uuid,steps jsonb);
create table finance.expense_authorization_operations(organization_id uuid,operation_key text);
create table finance.reimbursement_members(organization_id uuid,user_id uuid,display_name text,permissions text[]);
create table finance.expense_resolution_evidence(resolution_id text);
create function approval.budget_adjustment_net(uuid,date) returns numeric language sql as 'select 0';
create function finance.budget_review_queue(uuid) returns jsonb language sql as 'select jsonb_build_array()';
create function finance.expense_vat_locked(finance.expense_resolutions) returns boolean language sql as 'select false';
create function finance.workflow_actor(uuid,uuid) returns finance.reimbursement_members language sql as 'select m from finance.reimbursement_members m where m.organization_id=$1 and m.user_id=$2';
create function finance.expense_voucher_check(finance.expense_resolutions) returns text language sql as 'select ''확인완료''';
create table finance.reimbursement_periods(organization_id uuid,status text,month date);
create table finance.vat_filed_months(organization_id uuid,month date);
`);
    await db.exec(excerpt("20261219001959", "create function finance.vat_bank_ids", "create function finance.expense_vat_month"));
    await db.exec(excerpt("20261214075339", "-- Monthly attribution", "create function finance.annual_budget_entries"));
    await db.exec(excerpt("20261112134354", "create or replace function finance.budget_sources", "create or replace function finance.budget_effective_entries"));
    await db.exec(migration("20261114173000"));
    await db.exec(migration("20270101000400"));
    await db.exec(migration("20270101000500"));
    await db.exec(`
insert into core.organizations values ('@1');
insert into approval.budgets values('@2','@1',2026,'운영비',10000,1000,'CONFIRMED',0,'');
insert into finance.bank_transactions(id,organization_id,transacted_at,withdrawal_amount,deposit_amount) values('@3','@1','2026-02-01',500,0);
insert into finance.expense_resolutions(id,organization_id,total_payment_amount,actual_expense_date,expense_kind,bank_transaction_id,resolution_data,approval_status,budget_month,budget_id,approval_document_id)
 values('r','@1',500,'2026-02-01','BANK_POST_APPROVAL','@3','{"approvalLine":[{"status":"결재대기"}]}','작성중','2026-02-01','@2','@4');
insert into approval.documents(id,organization_id,desired_execution_date) values('@4','@1','2026-01-01');
insert into approval.budget_reservations values('@5','@4','@2','ACTIVE',600,0);
insert into finance.reimbursement_members values('@1','@6','writer','{ADMIN}'),('@1','@7','chair','{ADMIN,APPROVE}');
insert into finance.expense_authorization_bindings values('@1','r','@6','[{"approver_user_id":"@7","order":1}]');
do $$
begin
  assert (select sum(amount)=600 from finance.annual_budget_entries('@1')),'reservation dedup';
  assert (finance.expense_budget_profiles('@1',array[date '2026-02-01'])#>>'{2026-02,0,annual_paid_pending}')::numeric=500,'draft';
  update finance.expense_resolutions set approval_status='승인대기' where id='r';
  assert (select sum(amount)=600 from finance.annual_budget_entries('@1')),'request';
  assert (select category='정상 거래' from finance.expense_review_checks('@1',array['r'])),'check';
  update finance.expense_resolutions set approval_status='반려',resolution_data=resolution_data||'{"rejectionReason":"[부적정 검토] 사유"}'::jsonb where id='r';
  assert (select sum(amount)=600 from finance.annual_budget_entries('@1')),'reject';
  perform finance.advance_expense_review('@1','@6','r',1,'소명 제출','거래내역');
  perform finance.advance_expense_review('@1','@7','r',2,'환수 대기','확인',500);
  insert into finance.bank_transactions(id,organization_id,transacted_at,withdrawal_amount,deposit_amount) values('@8','@1','2026-02-02',0,200);
  insert into finance.vouchers values('@9','정정','@1','@8',null,'승인완료',null);
  insert into finance.voucher_lines values('@9',200,200);
  perform finance.advance_expense_review('@1','@7','r',3,'입금 연결','정정전표',null,'@9');
  assert (select sum(amount)=300 from finance.annual_budget_entries('@1') where source_kind='RESOLUTION'),'partial refund';
  begin
    perform finance.advance_expense_review('@1','@7','r',4,'입금 연결','중복',null,'@9');
    raise exception 'duplicate allowed';
  exception when no_data_found then null; end;
  begin
    perform finance.advance_expense_review('@1','@6','r',4,'입금 연결','작성자',null,'@9');
    raise exception 'self approved';
  exception when raise_exception then assert sqlerrm like '처리 권한%'; end;
  insert into finance.corporate_card_transactions values('@8','@1','2026-03-01',300,'상점','card');
  insert into finance.expense_resolutions(id,organization_id,total_payment_amount,actual_expense_date,expense_kind,expense_burden_type,expense_timing,resolution_data,approval_status,budget_month,budget_id)
    values('card','@1',300,'2026-03-01','GENERAL','CORPORATE_CARD','REIMBURSEMENT','{"cardTransactionId":"@8"}','작성중','2026-03-01','@2');
  insert into finance.account_subjects values('@4','@1',true,'지출','차변');
  insert into finance.account_subject_budget_links values('@1','@4','@2','ACTIVE');
  insert into finance.bank_transactions(id,organization_id,transacted_at,withdrawal_amount,deposit_amount,classification_status,description,confirmed_account_subject_id)
    values('@5','@1','2026-04-15',300,0,'CONFIRMED','카드대금','@4'),('@7','@1','2026-04-18',100,0,'CONFIRMED','정기결제','@4');
  assert (select sum(amount)=100 from finance.annual_budget_entries('@1') where source_kind='BANK'),'card bill excluded';
  assert (select sum(amount)=300 from finance.annual_budget_entries('@1') where source_id='card' and state='PENDING'),'paid corporate card';
  update finance.expense_resolutions set approval_status='승인완료',payment_status='지급완료' where id='card';
  assert (select sum(amount)=300 and bool_and(state='USED') from finance.annual_budget_entries('@1') where source_id='card'),'approval once';
  perform finance.expense_review_report('@1');
end $$;
`.replace(/@(\d)/g, "00000000-0000-0000-0000-00000000000$1"));
    console.log("PASS paid expenses, reservations, card settlement, rejection and recovery");

    // Use the real annual ledger, payment matching, preparation and capacity trigger.
    // Only route lookup and the chart of accounts are fixture data.
    await db.exec(`
alter table finance.expense_resolutions add column expense_detail_id uuid;
alter table finance.expense_resolution_bank_transactions add column amount numeric, add column transaction_date date;
alter table finance.reimbursement_members add column active boolean default true;
alter table approval.budgets add column budget_code text;
create table finance.expense_detail_items(id uuid,budget_id uuid,is_active boolean,status text);
create table finance.expense_account_allocations(id text,resolution_id text,account_title text,amount numeric);
create table finance.expense_compliance_settings(organization_id uuid,allow_no_evidence_approval boolean,no_evidence_approver_role text);
create table approval.budget_adjustments(id uuid,organization_id uuid,target_budget_id uuid,adjustment_no text,status text,effective_month date,updated_at timestamptz);
create function finance.expense_review_budget_month(finance.expense_resolutions) returns date language sql as 'select $1.budget_month';
create function finance.expense_review_classification_choices(finance.expense_resolutions)
  returns table(account_name text,budget_id uuid,budget_name text,detail_id uuid,detail_name text,account_id uuid)
  language sql as $$select '업무추진비',$1.budget_id,'업무추진비',$1.expense_detail_id,'행사비',null::uuid$$;
create function finance.prepare_bank_draft_submissions(uuid,uuid,date,date,jsonb default null)
  returns jsonb language sql as $$select jsonb_build_object('date','2026-11-30','rows',
    jsonb_build_array(jsonb_build_object('id','paid','version',1,'updatedAt','v1','state','READY')))$$;
`);
    await db.exec(excerpt("20261214075339", "create function finance.assert_annual_budget_capacity", "create function finance.expense_draft_annual_reservation_credits"));
    await db.exec(excerpt("20261214075339", "create or replace function finance.bank_draft_budget_preview", "end $$;") + "end $$;");
    await db.exec(excerpt("20261201234037", "create function finance.prepare_bank_draft_budget_workflow", "end $$;") + "end $$;");
    await db.exec(migration("20261230131426"));
    await db.exec(migration("20270101071546"));
    await db.exec(`
create trigger annual_budget_resolution_capacity after insert or update of approval_status,budget_id,budget_month,total_payment_amount,approval_document_id
  on finance.expense_resolutions for each row execute function finance.guard_annual_resolution_budget();
do $$
declare
  org uuid := gen_random_uuid(); writer uuid := gen_random_uuid(); budget uuid := gen_random_uuid();
  detail uuid := gen_random_uuid(); bank uuid := gen_random_uuid(); day date := '2026-11-06'; preview jsonb;
begin
  insert into core.organizations values(org);
  insert into finance.reimbursement_members values(org,writer,'오학동','{ADMIN}',true),
    (org,gen_random_uuid(),'장현제','{APPROVE}',true),(org,gen_random_uuid(),'안동연','{APPROVE}',true);
  insert into approval.budgets values(budget,org,2026,'업무추진비',10000,1000,'CONFIRMED',0,'','TEST');
  insert into finance.expense_detail_items values(detail,budget,true,'CONFIRMED');
  insert into finance.bank_transactions(id,organization_id,transacted_at,withdrawal_amount,deposit_amount)
    values(bank,org,'2026-11-06 12:00+09',47000,0);
  insert into finance.expense_resolutions(id,organization_id,total_payment_amount,actual_expense_date,expense_kind,bank_transaction_id,
    resolution_data,approval_status,budget_month,budget_id,expense_detail_id,payment_status)
    values('paid',org,47000,day,'BANK_POST_APPROVAL',bank,
    '{"resolutionType":"SINGLE","approvalRoute":"SECRETARY_CHAIR","accountAllocations":[{"id":"a","amount":47000,"accountTitle":"업무추진비"}]}',
    '작성중','2026-11-01',budget,detail,'지급전');
  insert into finance.expense_authorization_bindings values(org,'paid',writer,'[]');
  insert into finance.expense_account_allocations values('a','paid','업무추진비',47000);
  preview:=finance.prepare_bank_draft_budget_workflow(org,writer,day,day,null,null,'{}');
  assert preview#>>'{rows,0,state}'='BUDGET_SHORTAGE' and preview#>>'{rows,0,shortageSubmissionState}'='READY',preview::text;
  assert (preview#>>'{shortages,0,annualShortage}')::numeric=37000;
  update finance.bank_transactions set withdrawal_amount=46000 where id=bank;
  preview:=finance.bank_draft_budget_preview(org,writer,day,day,null,'{}');
  assert preview#>>'{rows,0,state}'='BANK_REVIEW' and preview#>>'{rows,0,shortageSubmissionState}' is null;
  begin
    update finance.expense_resolutions set approval_status='승인대기' where id='paid';
    raise exception 'Mismatched withdrawal entered review';
  exception when others then if sqlerrm not like '연간 승인예산이 %부족합니다%' then raise; end if; end;
  update finance.bank_transactions set withdrawal_amount=47000 where id=bank;
  update finance.expense_resolutions set approval_status='승인대기' where id='paid';
  assert (select sum(amount)=47000 from finance.annual_budget_entries(org)),'duplicate pending charge';
  assert (select reason='예산 초과' from finance.expense_review_checks(org,array['paid']));
  begin
    update finance.expense_resolutions set approval_status='승인완료' where id='paid';
    raise exception 'Final approval succeeded before adjustment';
  exception when others then if sqlerrm not like '연간 승인예산이 %부족합니다%' then raise; end if; end;
  update approval.budgets set approved_amount=47000 where id=budget;
  update finance.expense_resolutions set approval_status='승인완료' where id='paid';
  assert (select sum(amount)=47000 from finance.annual_budget_entries(org)),'duplicate after adjustment';
end $$;`);
    console.log("PASS bank shortage review, source mismatch, single charge, final hold and release");
  } finally {
    await db.close();
  }
}
run().catch(error => { console.error(error.message, error.where); process.exitCode = 1; });
