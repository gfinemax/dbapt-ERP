// Run with @electric-sql/pglite in an isolated checkout. Synthetic fixtures only.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const uuid = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const [org,writer,reviewer,chair,account,bank] = [1,2,3,4,5,6].map(uuid);
const migration = name => readFileSync("supabase/migrations/"+name+".sql","utf8");
const date = "2026-07-01";
async function run(plan = null, user = writer) {
  const { rows } = await db.query("select finance.cleanup_bank_drafts($1,$2,$3,$3,$4) as result",
    [org,user,date,plan ? JSON.stringify(plan) : null]);
  return rows[0].result;
}
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema core; create schema finance; create schema approval;
    create table core.organizations(id uuid,status text);
    create table approval.budgets(id uuid,organization_id uuid,fiscal_year int,mapping_status text);
    create table finance.reimbursement_members(organization_id uuid,user_id uuid,active boolean,display_name text,permissions text[]);
    create table finance.expense_resolutions(id text primary key,organization_id uuid,resolution_no text,subject text,
      actual_expense_date date,deleted_at timestamptz,expense_kind text,approval_status text,payment_status text,
      voucher_no text,voucher_status text,approved_at timestamptz,disbursed_at timestamptz,actual_paid_amount numeric,
      budget_id uuid,budget_month date,expense_detail_id uuid,approval_document_id uuid,bank_transaction_id uuid,
      total_payment_amount numeric,current_approver_label text,resolution_data jsonb,updated_at timestamptz default now());
    create table finance.expense_authorization_bindings(organization_id uuid,resolution_id text,author_user_id uuid,
      steps jsonb,version int,bound_by uuid,bound_at timestamptz,binding_reason text);
    create table finance.expense_workflow_audit_logs(resolution_id text,action text,actor_label text,actor_id uuid,before_data jsonb,after_data jsonb);
    create table finance.bank_transactions(id uuid,organization_id uuid,classification_status text,confirmed_account_subject_id uuid,
      deleted_at timestamptz,withdrawal_amount numeric,deposit_amount numeric);
    create table finance.expense_account_allocations(resolution_id text,id text,account_title text,amount numeric);
    create table finance.expense_resolution_bank_transactions(organization_id uuid,resolution_id text,bank_transaction_id uuid);
    create table finance.budget_source_assignments(organization_id uuid,source_kind text,source_id text,state text);
    create function finance.workflow_actor(uuid,uuid,text) returns finance.reimbursement_members language sql as $$
      select * from finance.reimbursement_members where organization_id=$1 and user_id=$2 and active and $3=any(permissions)
    $$;
    create function finance.vat_bank_ids(finance.expense_resolutions) returns setof uuid language sql as $$ select $1.bank_transaction_id $$;
    create function finance.expense_review_classification_choices(finance.expense_resolutions)
      returns table(account_name text,account_id uuid,budget_id uuid,budget_name text,detail_id uuid,detail_name text)
      language sql as $$ select '소모품비','${account}'::uuid,'${uuid(7)}'::uuid,'공식 예산','${uuid(8)}'::uuid,'소모품·전산사용료'
        from generate_series(1,case when $1.id='ambiguous' then 2 else 1 end) $$;
    insert into core.organizations values ('${org}','active');
    insert into finance.reimbursement_members values ('${org}','${writer}',true,'오학동','{ADMIN}'),
      ('${org}','${reviewer}',true,'장현제','{APPROVE}'),('${org}','${chair}',true,'안동연','{APPROVE}');
    insert into finance.bank_transactions values ('${bank}','${org}','CONFIRMED','${account}',null,100,0);
  `);
  await db.exec(migration("20261129080806_expense_bank_draft_submission_preparation"));
  await db.exec(migration("20261230122902_bank_draft_cleanup"));
  for (const id of ["route","old","account","ambiguous","history","audit","other","signed","paid","wrong","stale"]) {
    const old = ["old","account","ambiguous"].includes(id);
    const line = old ? [{order:1,role:"최종결재",approver:"안동연",status:"결재대기"}] : [
      {order:1,role:"회계검토",approver:"장현제",status:"결재대기"},
      {order:2,role:"최종결재",approver:"안동연",status:"대기"},
    ];
    const steps = id==="account" || id==="ambiguous" ? [] : line.map(({order,role,approver}) => ({
      order,approver_user_id:id==="wrong" ? writer : order===1 && !old ? reviewer : chair, legacy_step:{ order,role,approver },
    }));
    if (id==="signed") line[0].signedAt = date;
    const doc = { author:"오학동", approvalStatus:"작성중",paymentStatus:"지급전",resolutionType:"SINGLE",
      approvalRoute:"SECRETARY_CHAIR",approvalLine:line,history:id==="history"?[{actionType:"REQUESTED_APPROVAL"}]:[],
      ...(["account","ambiguous"].includes(id) ? {operationExpenseDetail:"소모품비",budgetItem:"예산 미편성 > 소모품비",
        accountAllocations:[{id,accountTitle:"소모품비",amount:100}]} : {}) };
    await db.query(`insert into finance.expense_resolutions(id,resolution_no,organization_id,approval_status,payment_status,
      actual_expense_date,expense_kind,bank_transaction_id,total_payment_amount,resolution_data)
      values($1,$1,$2,'작성중',$3,$4,'BANK_POST_APPROVAL',$5,100,$6)`,
      [id,org,id==="paid"?"지급완료":"지급전",date,bank,JSON.stringify(doc)]);
    await db.query("insert into finance.expense_authorization_bindings values ($1,$2,$3,$4,1)",[org,id,id==="other"?chair:writer,JSON.stringify(steps)]);
    await db.query("insert into finance.expense_account_allocations values ($1,$1,'소모품비',100)",[id]);
  }
  await db.exec("insert into finance.expense_workflow_audit_logs values ('audit','AUTH:APPROVAL')");
  await assert.rejects(run(null,chair),/오학동/);
  const preview = await run();
  assert.deepEqual(preview.filter(x=>x.prior).map(x=>x.id),["audit","history"]);
  const eligible = preview.filter(x=>!x.prior);
  assert.deepEqual(eligible.map(x=>x.id),["account","old","route","stale"]);
  assert.equal(eligible[0].choice.detail,"소모품·전산사용료");
  assert.equal((await db.query("select count(*)::int n from finance.expense_workflow_audit_logs")).rows[0].n,1);
  await assert.rejects(run([eligible[0],eligible[0]]),/선택/);
  await assert.rejects(run([{...eligible[0],choice:null}]),/변경/);
  await db.exec("update finance.expense_authorization_bindings set version=2 where resolution_id='stale'");
  await assert.rejects(run(eligible),/변경/);
  assert.equal((await db.query("select count(*)::int n from finance.expense_workflow_audit_logs")).rows[0].n,1);
  const result = await run(eligible.slice(0,3));
  assert.equal(result.length,3);
  const docs = (await db.query("select id,resolution_data doc,version,steps,approval_status from finance.expense_resolutions join finance.expense_authorization_bindings on resolution_id=id where id in ('old','route','account') order by id")).rows;
  assert.equal(docs[0].doc.operationExpenseDetail,"소모품·전산사용료");
  for (const row of docs) {
    assert.equal(row.approval_status,"작성중");
    assert.equal(row.version,2);
    assert.equal(row.doc.history.length,1);
    if (row.id!=="account") {
      assert.equal(row.steps.length,2);
      assert.deepEqual(row.doc.approvalLine.map(s=>s.status),["대기","대기"]);
    }
  }
  assert.equal((await db.query("select count(*)::int n from finance.expense_workflow_audit_logs where action='AUTH:SUBMISSION_PREPARE'")).rows[0].n,3);
  assert.deepEqual((await run()).filter(x=>!x.prior).map(x=>x.id),["stale"]);
  await assert.rejects(run(eligible.slice(0,3)),/변경/);
  console.log("Bank draft cleanup SQL passed");

  // Supply a budget preview with both drafts READY. Exercise the command's own
  // authorization, concurrency, partial-update rollback and audit checks.
  await db.exec(`
    alter table finance.expense_resolutions add project_name text,add approval_skip_reason text,
      add post_approval_reason text,add missing_evidence_reason text,add evidence_kind text,add evidence_status text;
    update finance.expense_resolutions set evidence_kind='BANK_TRANSFER',evidence_status='GENERAL',
      resolution_data=resolution_data||'{"bankTransactionId":"${bank}","creationSource":"DIRECT","evidenceFiles":[],
      "evidenceKind":"BANK_TRANSFER","evidenceStatus":"GENERAL","expenseBurdenType":"ORGANIZATION_PAID","evidenceAttached":false}'
      where id in ('route','old');
    create function finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[]) returns jsonb language sql as $$
      select jsonb_build_object('date',$3,'rows',jsonb_agg(jsonb_build_object('id',id,'updatedAt',r.updated_at,
        'version',b.version,'state',case when id=any($6) then 'BANK_REVIEW' else 'READY' end)))
      from finance.expense_resolutions r join finance.expense_authorization_bindings b on b.resolution_id=r.id
      where r.organization_id=$1 and r.id in ('route','old')
    $$;
  `);
  await db.exec(migration("20261230131426_bank_draft_supplement"));
  await db.exec(migration("20261230144544_bank_draft_business_budget_reason"));
  const selections = (await db.query(`select jsonb_build_object('id',id,'version',2,'updatedAt',updated_at,
    'referenceDate','${date}') as row from finance.expense_resolutions where id in ('old','route') order by id`)).rows.map(r=>r.row);
  const fields = { projectName:"2026년 임시총회",approvalSkipReason:"2026년 정기총회 의결 사업비 예산 집행",postApprovalReason:"자동이체 후 확인",missingEvidenceReason:"영수증 분실" };
  const save = (rows, user=writer, outside=[], input=fields) => db.query(
    "select finance.supplement_bank_drafts($1,$2,$3,$3,$4,$5,$6) as saved",
    [org,user,date,outside,JSON.stringify(rows),JSON.stringify(input)]);
  await assert.rejects(save(selections,writer,[],{...fields,approvalSkipReason:"임의 근거"}),/필수/);
  await assert.rejects(save(selections,chair),/변경/);
  await assert.rejects(save(selections,writer,["route"]),/변경/);
  await assert.rejects(save(selections,writer,[],{...fields,missingEvidenceReason:" "}),/필수/);
  await assert.rejects(save([selections[0],{...selections[1],version:3}]),/변경/);
  await db.exec("update finance.expense_resolutions set project_name='기존 프로젝트' where id='route'");
  await assert.rejects(save(selections),/변경/);
  assert.equal((await save([selections[0]])).rows[0].saved,1);
  await assert.rejects(save([selections[0]]),/변경/);
  const updated = (await db.query(`select r.*,b.version from finance.expense_resolutions r
    join finance.expense_authorization_bindings b on b.resolution_id=r.id where r.id='old'`)).rows[0];
  assert.equal(updated.version,3);
  assert.equal(updated.approval_status,"작성중");
  assert.equal(updated.evidence_status,"ALTERNATIVE");
  assert.equal(updated.project_name,fields.projectName);
  assert.equal(updated.approval_skip_reason,fields.approvalSkipReason);
  for (const [k,v] of Object.entries(fields)) assert.equal(updated.resolution_data[k],v);
  assert.equal(updated.resolution_data.history.length,2);
  assert.deepEqual(updated.resolution_data.approvalLine,docs.find(r=>r.id==="old").doc.approvalLine);
  assert.equal((await db.query("select count(*)::int n from finance.expense_workflow_audit_logs where action='AUTH:SUBMISSION_PREPARE'")).rows[0].n,4);
  console.log("Bank draft supplement SQL passed");
} catch (e) {
  console.error(e.message,e.where,e.internalQuery);
  process.exitCode=1;
} finally { await db.close(); }
