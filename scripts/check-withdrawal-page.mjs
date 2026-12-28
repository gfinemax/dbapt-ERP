// Run with @electric-sql/pglite installed in an isolated checkout.
// No connection string, credentials or external database are used.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const db = new PGlite();
const org = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
async function read(page, query = "", month = "", rows = true) {
  const result = await db.query("select finance.pending_withdrawal_page($1,$2,$3,$4,$5) result", [org, rows, page, query, month]);
  return result.rows[0].result;
}

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema finance;
    create table finance.bank_accounts(id uuid primary key,organization_id uuid,bank_name text,account_no text);
    create table finance.bank_transactions(id uuid primary key,organization_id uuid,bank_account_id uuid,
      transacted_at timestamptz,raw_payload jsonb,description text,counterparty text,withdrawal_amount numeric,
      deposit_amount numeric,classification_status text,transaction_kind text,resolution_status text,deleted_at timestamptz);
    create table finance.quick_expense_records(bank_transaction_id uuid);
    create table finance.personal_reimbursements(bank_transaction_id uuid);
    -- Stub the existing processing view. Test the new function's intersection, not the view's business rules.
    create table finance.bank_transaction_processing_status(bank_transaction_id uuid,organization_id uuid,workflow_stage text);
    insert into finance.bank_accounts values ('${org}','${org}','은행','123-456-7890');
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261229183000_pending_withdrawal_page.sql", import.meta.url), "utf8"));
  for (const size of [5000, 50000]) {
    await db.exec(`
      truncate finance.bank_transactions, finance.bank_transaction_processing_status,
        finance.quick_expense_records, finance.personal_reimbursements;
      insert into finance.bank_transactions
        select md5(i::text)::uuid, (case when i=1 then '${other}' else '${org}' end)::uuid,
          '${org}', '2026-12-01 00:00+09'::timestamptz - (i/2) * interval '1 second',
          case when i=10 then '{"transaction_date":"2026-06-03"}'::jsonb end,
          '거래 ' || i, '가맹점', case when i=2 then 0 else i*1000 end, (i=3)::int,
          case when i=4 then 'EXCLUDED' else 'PENDING' end, case when i=5 then '입금' end,
          'UNRESOLVED', case when i=6 then now() end
        from generate_series(1,${size}) i;
      insert into finance.quick_expense_records values (md5('7')::uuid);
      insert into finance.personal_reimbursements values (md5('8')::uuid);
      insert into finance.bank_transaction_processing_status
        select md5(i::text)::uuid, '${org}', case when i<=${size===5000?3112:size} then '결의서 작성 대기' else '연결' end
        from generate_series(1,${size}) i;
      insert into finance.bank_transaction_processing_status values (md5('9')::uuid,'${org}','결의서 작성 대기');
      analyze;
    `);
    const total = size === 5000 ? 3104 : size - 8;
    const count = await read(1, "", "", false);
    assert.equal(count.total, total);
    assert.deepEqual(count.rows, []);
    const first = await read(1);
    assert.equal(first.filteredTotal, total);
    assert.equal(first.rows.length, 25);
    assert.equal(first.rows[0].accountLabel, "은행 · 7890");
    assert.equal(JSON.stringify(first).includes("123-456"), false);
    const expected = await db.query("select id, withdrawal_amount from finance.bank_transactions where withdrawal_amount>=9000 order by transacted_at desc, id limit 50");
    assert.deepEqual([...first.rows,...(await read(2)).rows].map(r => [r.id,r.withdrawalAmount]),
      expected.rows.map(r => [r.id,Number(r.withdrawal_amount)]));
    assert.equal((await read(1,"은행 · 7890","2026-06")).rows[0].withdrawalAmount, 10000);
    assert.equal((await read(1,"%")).filteredTotal, 0);
    assert.equal((await read(999999)).rows.length, total % 25);
    console.log({ size, total, firstPage: first.rows.length });
  }
} finally {
  await db.close();
}
