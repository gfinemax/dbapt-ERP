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
  } finally {
    await db.close();
  }
}
run().catch(error => { console.error(error.message, error.where); process.exitCode = 1; });
