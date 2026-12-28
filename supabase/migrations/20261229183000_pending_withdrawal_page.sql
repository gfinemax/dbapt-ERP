-- Read-only. Write-time eligibility remains checked independently.
create or replace function finance.pending_withdrawal_page(
  p_org uuid, p_rows boolean, p_page integer, p_search text, p_month text
) returns jsonb language sql stable security invoker set search_path = '' as $$
with eligible as materialized (
  select b.id, b.transacted_at
  from finance.bank_transactions b
  where b.organization_id = p_org and b.deleted_at is null
    and b.withdrawal_amount > 0 and b.deposit_amount = 0
    and b.classification_status <> 'EXCLUDED' and b.transaction_kind is distinct from '입금'
    and not exists (select from finance.quick_expense_records q where q.bank_transaction_id = b.id)
    and not exists (select from finance.personal_reimbursements r where r.bank_transaction_id = b.id)
    and exists (
      select from finance.bank_transaction_processing_status s
      where s.organization_id = p_org and s.bank_transaction_id = b.id
        and s.workflow_stage = '결의서 작성 대기'
    )
), details as not materialized (
  select b.id, b.transacted_at, b.description, b.counterparty, b.withdrawal_amount, b.resolution_status,
    coalesce(nullif(left(b.raw_payload->>'transaction_date',10),''),
             to_char(b.transacted_at at time zone 'Asia/Seoul','YYYY-MM-DD')) as source_date,
    a.bank_name || coalesce(' · ' || nullif(right(regexp_replace(a.account_no,'[^0-9]','','g'),4),''),'') as label
  from finance.bank_transactions b
  left join finance.bank_accounts a on a.id = b.bank_account_id and a.organization_id = p_org
  where b.organization_id = p_org
), matches as materialized (
  select * from eligible where p_rows and p_month = '' and p_search = ''
  union all
  select e.* from eligible e join details d on d.id = e.id
  where p_rows and (p_month <> '' or p_search <> '')
    and (p_month = '' or left(d.source_date,7) = p_month)
    and (p_search = '' or strpos(lower(replace(concat(coalesce(d.label,''),' ',coalesce(d.counterparty,''),' ',
        d.description,' ',trim_scale(d.withdrawal_amount::numeric)),',','')),lower(p_search)) > 0)
), totals as (
  select count(*) as n, least(greatest(1,p_page), greatest(1,(count(*)+24)/25)) as page from matches
), selected as (
  select id from matches order by transacted_at desc, id
  limit 25 offset (select (page-1)*25 from totals)
)
select jsonb_build_object(
  'total', (select count(*) from eligible), 'filteredTotal', n, 'page', page,
  'rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id',d.id, 'transactedAt',d.transacted_at, 'sourceTransactionDate',d.source_date,
    'description',d.description, 'counterparty',d.counterparty, 'accountLabel',d.label,
    'resolutionStatus',d.resolution_status, 'withdrawalAmount',d.withdrawal_amount::numeric
  )) order by d.transacted_at desc, d.id) from selected join details d using(id)), '[]'::jsonb)
) from totals
$$;
revoke all on function finance.pending_withdrawal_page(uuid,boolean,integer,text,text) from public, anon, authenticated;
grant execute on function finance.pending_withdrawal_page(uuid,boolean,integer,text,text) to service_role;
