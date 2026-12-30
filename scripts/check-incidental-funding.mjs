// Run with @electric-sql/pglite in an isolated checkout. Synthetic data only.
// Exercise the actual governance RPC, adjustment ledger and funding migration.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = (name) => readFileSync("supabase/migrations/" + name + ".sql", "utf8").replaceAll("\r", "");
const org = "9641e5ba-4640-4db1-bf18-23aa7acadf83";
const uuid = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const [writer, approver, a, b] = [1, 2, 3, 4].map(uuid);
const docs = [{ id: "d1", version: 2, updatedAt: "t", number: "지결-1", amount: 150 }];
const one = async (query, args = []) => (await db.query(query, args)).rows[0].result;
const balance = () => one("select finance.incidental_funding_summary($1) result", [org]);
const net = () => one("select approval.budget_adjustment_net($1,null)::int result", [a]);
const create = (target = a, external = 999999900, amount = 60, documents = docs, actor = writer) =>
  one(`select finance.create_bank_incidental_adjustment($1,$2,'2026-01-01','2026-12-29',
    $3,'2026-08-01',$4,'기지급 초과','의결 근거','{}',$5,$6) result`,
  [org, actor, target, amount, external, JSON.stringify(documents)]);
const command = (verb, actor = writer) => one(`select approval.budget_governance_command($1,$2,$3,
  jsonb_build_object('id',id,'reason','검토')) result from approval.budget_adjustments
  where target_budget_id=$4 order by adjustment_no desc limit 1`, [org, actor, verb + "_ADJUSTMENT", a]);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema core; create schema auth; create schema approval; create schema finance;
    create table core.organizations(id uuid primary key);
    create table auth.users(id uuid primary key);
    create table approval.budgets(id uuid primary key, organization_id uuid, fiscal_year integer, mapping_status text,
      approved_amount numeric, budget_code text, budget_item text);
    create table finance.reimbursement_members(organization_id uuid,user_id uuid,active boolean,permissions text[]);
    create table finance.reimbursement_audit(organization_id uuid,actor_id uuid,action text,reason text,before_data jsonb,after_data jsonb);
    insert into core.organizations values ('${org}');
    insert into auth.users values ('${writer}'), ('${approver}');
    insert into approval.budgets select id,'${org}',2026,'CONFIRMED',100,'t','항목' from
      (values ('${a}'::uuid),('${b}'::uuid)) b(id);
    insert into finance.reimbursement_members values ('${org}','${writer}',true,'{ADMIN}'), ('${org}','${approver}',true,'{SENIOR}');
    create table fixture (version int);
    insert into fixture values (2);
  `);
  const plans = sql("20261112065149_annual_budget_plans_and_adjustments");
  await db.exec(plans.slice(0, plans.indexOf("grant execute on function approval.budget_adjustment_net")));
  const annual = sql("20261214075339_annual_budget_limits");
  await db.exec(annual.slice(annual.indexOf("create or replace function approval.budget_governance_command"),
    annual.indexOf("create or replace function finance.reimbursement_command")));
  const actor = sql("20260907125249_fund_workflow");
  await db.exec(actor.slice(actor.indexOf("create function finance.workflow_actor"),actor.indexOf("create function finance.workflow_source")));
  await db.exec(`
    create function finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[]) returns jsonb language sql as $$
      select jsonb_build_object('shortages',jsonb_agg(jsonb_build_object(
        'budgetId',id,'annualShortage',60-approval.budget_adjustment_net(id,null),'additional',150,'month','2026-08-01')),
        'rows',jsonb_agg(jsonb_build_object('id','d1','version',version,'updatedAt','t','number','지결-1',
        'reviewDetail',jsonb_build_object('amount',150),'state','BUDGET_SHORTAGE','budget',jsonb_build_object('id',id))))
        from approval.budgets cross join public.fixture
    $$;
  `);
  await db.exec(sql("20261230142448_bank_incidental_funding"));
  assert.equal(await one("select finance.incidental_funding_summary($1) result", [uuid(5)]), null);
  assert.equal(await one(`select bool_or(has_function_privilege('authenticated',oid,'execute')) result from pg_proc
    where proname like '%incidental%'`), false);
  await assert.rejects(create(a, 0, 60, docs, approver), /권한/);
  await assert.rejects(create(a, 0, 61), /부족액/);
  await assert.rejects(create(a, 0, 60, []), /부족액/);
  await assert.rejects(create(a, 999999941), /가용액/);
  await create();
  assert.equal((await balance()).pending, 60);
  assert.equal(await net(), 0);
  await assert.rejects(create(), /가용액|진행 중/);
  await assert.rejects(create(b), /가용액/);
  await assert.rejects(create(b, 0), /가용액/);
  await command("CANCEL");
  assert.equal((await balance()).pending, 0);
  await create(a, 0);
  await assert.rejects(create(a, 0), /진행 중/);
  await command("SUBMIT");
  await db.exec("update fixture set version=3");
  await assert.rejects(command("APPROVE", approver), /부족액/);
  await command("REJECT", approver);
  await db.exec("update fixture set version=2");
  await create();
  await command("SUBMIT");
  assert.equal(await net(), 0);
  await command("APPROVE", approver);
  assert.equal(await net(), 60);
  assert.deepEqual(await balance(), { ceiling: 1000000000, approved: 60, pending: 0, external: 999999900 });
  await assert.rejects(create(b), /가용액/);
  await assert.rejects(db.exec("update approval.budget_adjustments set amount=100"), /변경할 수 없/);
  console.log("Incidental funding checks passed");
} finally {
  await db.close();
}
