// Synthetic database only. Run with @electric-sql/pglite.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = name => readFileSync("supabase/migrations/" + name + ".sql","utf8");
const org = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const meal = "00000000-0000-0000-0000-000000000003";
const fee = "00000000-0000-0000-0000-000000000004";
try {
  await db.exec(`
    create schema finance;
    create role service_role; create role authenticated; create role anon;
    create table finance.bank_transactions(id uuid default gen_random_uuid() primary key, organization_id uuid,description text,
      transacted_at timestamptz,deleted_at timestamptz,deposit_amount numeric,withdrawal_amount numeric,transaction_kind text,
      uploaded_major_category text,uploaded_account_title text,classification_note text,classification_status text,confirmed_account_subject_id uuid,
      classified_at timestamptz,classified_by uuid,resolution_status text,match_status text,recommended_account_subject_id uuid,
      recommended_account_subject_name text,recommendation_reason text);
    create table finance.bank_transaction_counterparty_rules(organization_id uuid,status text,normalized_match_text text,direction text,account_subject_id uuid);
    create table finance.account_subjects(id uuid,organization_id uuid,name text,is_active boolean,subject_type text,normal_balance text);
    create table finance.reimbursement_periods(organization_id uuid,month date,status text);
    create table finance.workflow_payments(bank_transaction_id uuid);
    create table finance.workflow_transfers(withdrawal_id uuid,deposit_id uuid);
    create table finance.personal_reimbursements(bank_transaction_id uuid);
    create table finance.expense_resolution_bank_transactions(bank_transaction_id uuid);
    create table finance.bank_transaction_sheet_field_overrides(bank_transaction_id uuid,field_name text,apply_status text);
    create table finance.expense_resolutions(organization_id uuid,bank_transaction_id uuid,resolution_data jsonb,deleted_at timestamptz,approval_status text,actual_expense_date date,voucher_status text);
    create table finance.vouchers(id uuid,organization_id uuid,bank_transaction_id uuid,deleted_at timestamptz);
    create table finance.voucher_lines(voucher_id uuid,account_subject_id uuid,debit_amount numeric,credit_amount numeric);
    insert into finance.account_subjects values('${meal}','${org}','복리후생비',true,'지출','차변'),('${fee}','${org}','지급수수료',true,'지출','차변');
  `);
  await db.exec(sql("20261108130000_bank_transaction_counterparty_rules").split("create table")[0]);
  await db.exec(sql("20261219105737_welfare_transaction_details").split("-- Read the actual")[0]);
  await db.exec(sql("20261231002432_bank_registration_classification"));
  await db.exec(sql("20261231002755_bank_registration_source_categories"));
  const insert = async (name,subject=null,year=2026,organization=org,deposit=false,status=null) =>
    (await db.query(`insert into finance.bank_transactions(organization_id,description,transacted_at,withdrawal_amount,deposit_amount,
      classification_status,confirmed_account_subject_id,classified_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [organization,name,year+"-07-01T00:00:00+09",deposit?0:100,deposit?100:0,status??(subject?"CONFIRMED":"UNREVIEWED"),subject,subject?org:null])).rows[0];
  const preview = async () => (await db.query("select finance.preview_bank_registration($1,$2) p",[org,JSON.stringify([
    {line:2,description:"한빛상사",date:"2026-06-01",direction:"출금"},
  ])])).rows[0].p[0].choice;
  await insert("한빛상사",meal);
  assert.equal((await preview()).confirmed,false);
  const weak = await insert("한빛상사");
  assert.equal(weak.classification_status,"RECOMMENDED");
  await insert("한빛상사",meal);
  assert.equal((await preview()).confirmed,true);
  const saved=await insert("한빛 상사");
  assert.equal(saved.confirmed_account_subject_id,meal);
  assert.equal(saved.classified_by,null);
  assert.equal((await insert("한빛상사",null,2025)).classification_status,"UNREVIEWED");
  assert.equal((await insert("한빛상사",null,2026,other)).classification_status,"UNREVIEWED");
  assert.equal((await insert("한빛상사",null,2026,org,true)).classification_status,"UNREVIEWED");
  assert.equal((await insert("한빛상사",null,2026,org,false,"DEFERRED")).classification_status,"DEFERRED");
  await insert("한빛상사",fee);
  assert.equal(await preview(),null);
  assert.equal((await insert("옛골식당")).recommended_account_subject_id,meal);
  assert.equal((await insert("송금수수료")).recommended_account_subject_id,fee);
  assert.equal((await db.query("select count(*)::int n from finance.bank_registration_classification_log")).rows[0].n,4);
  assert.equal((await db.query("select finance.bank_registration_choice(t) x from finance.bank_transactions t where id=$1",[weak.id])).rows[0].x,null);
  const candidate=await db.query(`insert into finance.bank_transactions(organization_id,description,transacted_at,withdrawal_amount,deposit_amount,
    classification_status,uploaded_major_category) values($1,'기존 거래','2012-01-10',0,100,'UNREVIEWED','분양선수금') returning *`,[org]);
  assert.equal(candidate.rows[0].recommended_account_subject_name,"분양선수금");
  assert.equal(candidate.rows[0].match_status,"신규후보");
  assert.equal(candidate.rows[0].confirmed_account_subject_id,null);
  await db.query(`insert into finance.expense_resolutions(organization_id,approval_status,actual_expense_date,resolution_data)
    values($1,'승인완료','2026-02-02','{"vendorName":"거래처 예시","resolutionType":"SINGLE","representativeAccountTitle":"지급수수료"}')`,[org]);
  assert.equal((await insert("거래처 예시")).recommended_account_subject_id,fee);
  console.log("Bank registration preview, classifications, conflicts, scope and audit passed");
} catch(e) {
  console.error(e.message,e.where,e.internalQuery);
  process.exitCode=1;
} finally { await db.close(); }
