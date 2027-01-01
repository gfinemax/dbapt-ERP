-- Only observed payments affect the paid-before-approval projection.
-- The legacy payment flag remains the posting gate. No financial records are rewritten.
create table finance.expense_review_events (
  organization_id uuid not null references core.organizations(id),
  resolution_id text not null references finance.expense_resolutions(id),
  revision integer not null check (revision>0),
  stage text not null check (stage in ('보완 요청','정정 요청','소명 요청','소명 제출','재상신 가능','환수 대기','일부 환수','환수 완료','재상신','정상 인정')),
  note text not null check (length(btrim(note)) between 1 and 1000),
  actor_id uuid not null, actor_name text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  target numeric, deposit_id uuid references finance.bank_transactions(id), voucher_id uuid references finance.vouchers(id),
  recovered numeric not null default 0 check(recovered>=0),
  primary key(organization_id,resolution_id,revision),
  unique(deposit_id), unique(voucher_id)
);
alter table finance.expense_review_events enable row level security;
revoke all on finance.expense_review_events from public,anon,authenticated;
grant select,insert on finance.expense_review_events to service_role;

create table finance.expense_review_settings (
  organization_id uuid not null references core.organizations(id), revision integer not null,
  batch_limit numeric check(batch_limit>0 and trunc(batch_limit)=batch_limit),
  group_recurring boolean not null, fill_reasons boolean not null, suggest_vendor boolean not null,
  changed_by uuid not null, changed_at timestamptz not null default now(),
  primary key(organization_id,revision)
);
alter table finance.expense_review_settings enable row level security;
revoke all on finance.expense_review_settings from public,anon,authenticated;
grant select,insert on finance.expense_review_settings to service_role;

create function finance.expense_payment_facts(p_org uuid)
returns table(id text,paid_at timestamptz,issue text,returned numeric)
language sql stable security invoker set search_path='' as $$
 with candidates as materialized (
   select r.id,r.total_payment_amount,r.actual_expense_date,r.expense_kind,
     r.resolution_data->>'cardTransactionId' card_id,r.resolution_data->>'cardSettlementMode' card_mode,
     r.bank_transaction_id
   from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null
    and (r.expense_kind='BANK_POST_APPROVAL' or (r.expense_timing='REIMBURSEMENT'
      and coalesce(r.expense_burden_type,r.resolution_data->>'expenseBurdenType') in ('CORPORATE_CARD','ORGANIZATION_PAID')))
 ), refs as materialized (
   select r.id, f.bank_id from finance.expense_resolutions r cross join lateral finance.vat_bank_ids(r) f(bank_id)
     where r.organization_id=p_org and r.deleted_at is null
   union select l.resolution_id,l.bank_transaction_id from finance.expense_resolution_bank_transactions l
    join finance.expense_resolutions r on r.id=l.resolution_id and r.organization_id=l.organization_id and r.deleted_at is null
    where l.organization_id=p_org
 ), banks as (
   select f.id, sum(t.withdrawal_amount) amount,max(t.transacted_at) paid_at,
    max(coalesce(nullif(left(t.raw_payload->>'transaction_date',10),''),(t.transacted_at at time zone 'Asia/Seoul')::date::text)) as day,
    bool_or(f.n>1) dup,bool_and(t.id is not null and t.withdrawal_amount>0 and coalesce(t.deposit_amount,0)=0) valid
   from (select *,count(*) over(partition by bank_id) n from refs) f
   left join finance.bank_transactions t on t.organization_id=p_org and t.id=f.bank_id and t.deleted_at is null group by f.id
 ), cards as (
   select r.id,c.approved_at,c.amount,c.linked_resolution_id,count(*) over(partition by c.id) n
   from candidates r join finance.corporate_card_transactions c on c.organization_id=p_org and c.id::text=r.card_id
 ), refunds as (
   select e.resolution_id,sum(e.recovered) total from finance.expense_review_events e
    join finance.bank_transactions t on t.id=e.deposit_id and t.organization_id=p_org and t.deleted_at is null and t.deposit_amount=e.recovered
    join finance.vouchers v on v.id=e.voucher_id and v.organization_id=p_org and v.bank_transaction_id=t.id
      and v.deleted_at is null and v.approval_status='승인완료'
   where e.organization_id=p_org group by 1
 )
 select r.id,coalesce(b.paid_at,c.approved_at),
   case when b.dup or c.n>1 or c.linked_resolution_id<>r.id then '원본 중복 연결'
    when r.card_id is not null and (c.amount is distinct from r.total_payment_amount or (c.approved_at at time zone 'Asia/Seoul')::date is distinct from r.actual_expense_date) then '카드 원본 확인'
    when b.id is not null and (not b.valid or b.amount is distinct from r.total_payment_amount or b.day is distinct from r.actual_expense_date::text) then '출금 원본 불일치'
    when b.id is null and (r.expense_kind='BANK_POST_APPROVAL' or r.card_mode='BANK_DIRECT' or c.id is null) then '출금 원본 연결 필요'
   end,coalesce(f.total,0)
 from candidates r left join banks b on b.id=r.id left join cards c on c.id=r.id left join refunds f on f.resolution_id=r.id
$$;

create function finance.expense_bank_budget_map(p_org uuid)
returns table(id uuid,fiscal_year integer,budget_id uuid)
language sql stable security invoker set search_path='' as $$
   select a.id,b.fiscal_year, min(b.id::text)::uuid budget_id from finance.account_subject_budget_links l
   join finance.account_subjects a on a.id=l.account_subject_id and a.organization_id=p_org
     and a.is_active and a.subject_type='지출' and a.normal_balance='차변'
   join approval.budgets b on b.id=l.budget_id and b.organization_id=p_org and b.mapping_status='CONFIRMED'
   where l.organization_id=p_org and l.status='ACTIVE' group by a.id,b.fiscal_year having count(distinct b.id)=1
$$;
revoke all on function finance.expense_bank_budget_map(uuid) from public,anon,authenticated;
grant execute on function finance.expense_bank_budget_map(uuid) to service_role;

-- An unlinked bank debit needs one confirmed expense account and exactly one active budget.
-- Settlement debits, transfers, unmatched card imports and ambiguous accounts stay in the review queue.
create function finance.expense_unlinked_payments(p_org uuid)
returns table(kind text,id text,title text,budget_id uuid,month date,amount numeric,paid_at timestamptz)
language sql stable security invoker set search_path='' as $$
 with linked as materialized (
   select f.bank_id from finance.expense_resolutions r cross join lateral finance.vat_bank_ids(r) f(bank_id)
   where r.organization_id=p_org and r.deleted_at is null
   union select l.bank_transaction_id from finance.expense_resolution_bank_transactions l
   join finance.expense_resolutions r on r.organization_id=p_org and r.id=l.resolution_id and r.deleted_at is null where l.organization_id=p_org
 )
 select 'BANK',t.id::text,t.description,m.budget_id,date_trunc('month',t.transacted_at at time zone 'Asia/Seoul')::date,
   t.withdrawal_amount,t.transacted_at
 from finance.bank_transactions t left join finance.expense_bank_budget_map(p_org) m on t.classification_status='CONFIRMED'
   and m.id=t.confirmed_account_subject_id and m.fiscal_year=extract(year from t.transacted_at at time zone 'Asia/Seoul')
 where t.organization_id=p_org and t.deleted_at is null and t.withdrawal_amount>0 and coalesce(t.deposit_amount,0)=0
   and t.classification_status<>'EXCLUDED' and t.transaction_kind is distinct from '입금'
   and not exists(select from finance.quick_expense_records q where q.bank_transaction_id=t.id)
   and not exists(select from finance.personal_reimbursements p where p.bank_transaction_id=t.id)
   and t.resolution_status is distinct from 'REFUND_TARGET'
   and (coalesce(t.description,'')||coalesce(t.counterparty,'')) !~ '(카드[ ]*(대금|결제|정산)|계좌간이체|내부이체)'
   and coalesce(t.counterparty,'') !~ '카드(주식회사|주|㈜)?$'
   and not exists(select 1 from linked x where x.bank_id=t.id)
   and not exists(select 1 from finance.vouchers v where v.organization_id=p_org and v.bank_transaction_id=t.id and v.deleted_at is null)
 union all
 select 'CARD',c.id::text,c.merchant_name,null,date_trunc('month',c.approved_at at time zone 'Asia/Seoul')::date,c.amount,c.approved_at
 from finance.corporate_card_transactions c where c.organization_id=p_org and c.linked_resolution_id is null
   and not exists(select 1 from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null and r.resolution_data->>'cardTransactionId'=c.id::text)
$$;

revoke all on function finance.expense_payment_facts(uuid),finance.expense_unlinked_payments(uuid) from public,anon,authenticated;
grant execute on function finance.expense_payment_facts(uuid),finance.expense_unlinked_payments(uuid) to service_role;

create or replace function finance.budget_effective_entries(p_org uuid)
returns table(source_kind text,source_id text,title text,budget_id uuid,month date,amount numeric,state text,paid_at timestamptz)
language sql stable security invoker set search_path='' as $$
 with facts as materialized(select * from finance.expense_payment_facts(p_org) where issue is null and paid_at is not null),
 sources as materialized(
   select s.source_kind,s.source_id,s.title,s.amount,
     case when f.id is not null and s.source_state='CANCELLED' then 'PENDING' else s.source_state end source_state,
     s.suggested_month,s.suggested_budget,coalesce(f.paid_at,s.paid_at) paid_at,s.link_id,s.signature
   from finance.budget_sources(p_org) s left join facts f on s.source_kind='RESOLUTION' and f.id=s.source_id
 ),
 assigned as (
 select s.*,a.state as assignment_state,a.lines from sources s join finance.budget_source_assignments a
 on a.organization_id=p_org and a.source_kind=s.source_kind and a.source_id=s.source_id
 ), mapped as (
 select a.source_kind,a.source_id,a.title,(l->>'budget_id')::uuid as budget_id,(l->>'month')::date as month,(l->>'amount')::numeric as amount,
 case when a.source_state='CANCELLED' or a.assignment_state='CANCELLED' then 'CANCELLED' when a.source_state='PENDING' then 'PENDING' else a.assignment_state end as state,a.paid_at,a.link_id
 from assigned a cross join lateral jsonb_array_elements(a.lines) l
 ), original_lines as (
 select * from mapped
 union all
 select s.source_kind,s.source_id,s.title,b.id,s.suggested_month,s.amount,case when s.source_state='APPROVED' then 'USED' else 'PENDING' end,s.paid_at,s.link_id
 from sources s join approval.budgets b on b.organization_id=p_org and b.budget_item=s.suggested_budget and b.fiscal_year=extract(year from s.suggested_month)
 where s.source_kind='QUICK' and s.source_state<>'CANCELLED' and not exists(select 1 from assigned a where a.source_kind=s.source_kind and a.source_id=s.source_id)
 union all
 select s.source_kind,s.source_id,s.title,r.budget_id,s.suggested_month,s.amount,
 case when s.source_state='APPROVED' then 'RESERVED' else 'PENDING' end,s.paid_at,s.link_id
 from sources s join approval.budget_reservations r on r.id::text=s.source_id
 where s.source_kind='RESERVATION' and s.source_state<>'CANCELLED' and s.suggested_month is not null
   and not exists(select 1 from assigned a where a.source_kind=s.source_kind and a.source_id=s.source_id)
 union all
 select s.source_kind,s.source_id,s.title,r.budget_id,r.budget_month,s.amount,
 case when s.source_state='APPROVED' then case when r.disbursed_at is not null or r.payment_status='지급완료' then 'USED' else 'RESERVED' end else 'PENDING' end,
 s.paid_at,s.link_id
 from sources s join finance.expense_resolutions r on r.organization_id=p_org and r.id=s.source_id
 where s.source_kind='RESOLUTION' and s.source_state<>'CANCELLED'
   and r.budget_id is not null and r.budget_month is not null
   and not exists(select 1 from assigned a where a.source_kind=s.source_kind and a.source_id=s.source_id)
 union all
 select s.source_kind,s.source_id,s.title,l.budget_id,l.month,l.amount,
 case when s.source_state='APPROVED' then
   case when r.disbursed_at is not null or r.payment_status='지급완료' then 'USED' else 'RESERVED' end
   else 'PENDING' end,s.paid_at,s.link_id
 from sources s join finance.expense_resolutions r on r.organization_id=p_org and r.id=s.source_id
 cross join lateral finance.official_split_expense_budget_lines(r) l
 where s.source_kind='RESOLUTION' and s.source_state<>'CANCELLED' and r.budget_id is null
   and not exists(select 1 from assigned a where a.source_kind=s.source_kind and a.source_id=s.source_id)
 union all
 -- Preserve a uniquely mapped bank debit while its single draft still lacks an explicit budget.
 select s.source_kind,s.source_id,s.title,m.budget_id,s.suggested_month,s.amount,'PENDING',s.paid_at,s.link_id
 from sources s join facts f on f.id=s.source_id
 join finance.expense_resolutions r on r.id=f.id and r.organization_id=p_org
 join finance.bank_transactions t on t.id=r.bank_transaction_id and t.organization_id=p_org and t.deleted_at is null
 join finance.expense_bank_budget_map(p_org) m on t.confirmed_account_subject_id=m.id
   and m.fiscal_year=extract(year from s.suggested_month)
 where s.source_kind='RESOLUTION' and r.budget_id is null and r.approval_status in ('작성중','반려')
   and t.classification_status='CONFIRMED' and t.withdrawal_amount=r.total_payment_amount
   and r.resolution_data->>'resolutionType'='SINGLE'
   and jsonb_array_length(coalesce(nullif(r.resolution_data->'accountAllocations','null'),'[]'))<=1
   and not exists(select 1 from assigned a where a.source_kind=s.source_kind and a.source_id=s.source_id)
 ), normalized as materialized (
 select n.source_kind,n.source_id,n.title,n.budget_id,n.month,
   greatest(0,n.amount-coalesce(f.returned,0)) amount,n.state,n.paid_at,n.link_id
 from original_lines n left join facts f on n.source_kind='RESOLUTION' and f.id=n.source_id
 ), resolved as (
 select n.link_id,n.budget_id,sum(n.amount) as amount from normalized n
 join finance.expense_resolutions r on r.organization_id=p_org and r.id=n.source_id
 where n.source_kind='RESOLUTION' and n.state in ('USED','RESERVED','PENDING')
   and n.link_id is not null and (n.state<>'PENDING' or r.approval_status='승인대기' or n.paid_at is not null)
 group by n.link_id,n.budget_id
 ), reservation_lines as (
 select n.*,coalesce(sum(n.amount) over(partition by n.link_id,n.budget_id order by n.month,n.budget_id,n.source_id rows between unbounded preceding and 1 preceding),0) as preceding_amount
 from normalized n where n.source_kind='RESERVATION' and n.state<>'CANCELLED'
 ), adjusted as (
 select n.source_kind,n.source_id,n.title,n.budget_id,n.month,
 greatest(0,n.amount-greatest(0,coalesce(r.amount,0)-n.preceding_amount)) as amount,n.state,n.paid_at
 from reservation_lines n left join resolved r on r.link_id=n.link_id and r.budget_id=n.budget_id
 )
 select n.source_kind,n.source_id,n.title,n.budget_id,n.month,n.amount,n.state,n.paid_at from normalized n
 where n.source_kind<>'RESERVATION' and n.state<>'CANCELLED'
 and not (n.source_kind='QUICK' and exists(select 1 from normalized r where r.source_kind='RESOLUTION' and r.source_id=n.link_id and (r.state in ('RESERVED','USED') or r.state='PENDING' and r.paid_at is not null)))
 union all select kind,id,title,budget_id,month,amount,'PENDING',paid_at
 from finance.expense_unlinked_payments(p_org) where budget_id is not null
 union all select * from adjusted where amount>0
 union all
 select 'PERSONAL',r.id::text,r.merchant||' '||r.purpose,r.budget_id,r.budget_month,r.amount,case when r.status='SUBMITTED' then 'PENDING' else 'USED' end,r.paid_at
 from finance.personal_reimbursements r where r.organization_id=p_org and r.status in ('SUBMITTED','APPROVED','PAID');
$$;

create or replace function finance.annual_budget_entries(p_org uuid)
returns table(source_kind text, source_id text, title text, budget_id uuid, month date,
  amount numeric, state text, paid_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select e.* from finance.budget_effective_entries(p_org) e
  where e.state in ('USED','RESERVED','PENDING')
    and (e.state<>'PENDING' or e.source_kind<>'QUICK')
    and (e.state<>'PENDING' or e.source_kind<>'RESOLUTION' or e.paid_at is not null or exists (
      select 1 from finance.expense_resolutions r where r.organization_id=p_org and r.id=e.source_id
        and r.approval_status='승인대기'))
    and (e.source_kind<>'QUICK' or not exists (
      select 1 from finance.personal_reimbursements r where r.organization_id=p_org
        and r.source_quick_id::text=e.source_id and r.status in ('SUBMITTED','APPROVED','PAID')))
  union all
  select 'DOCUMENT',d.id::text,d.title,b.id,date_trunc('month',coalesce(d.desired_execution_date,
    d.payment_due_date,(d.created_at at time zone 'Asia/Seoul')::date))::date,d.amount,'PENDING',null
  from approval.documents d join approval.budgets b on b.organization_id=d.organization_id
    and b.fiscal_year=approval.document_fiscal_year(d)
    and b.budget_item=d.budget_item
  where d.organization_id=p_org and d.deleted_at is null and not d.is_out_of_budget
    and d.document_type in ('EXPENSE','CONTRACT') and d.approval_status in ('SUBMITTED','IN_REVIEW')
    and not exists(select 1 from approval.budget_reservations r where r.document_id=d.id and r.status='ACTIVE')
  union all
  select 'SMALL',s.id::text,s.description,s.budget_id,date_trunc('month',s.expense_date)::date,s.amount,'PENDING',null
  from approval.small_expenses s where s.organization_id=p_org and s.deleted_at is null
    and s.review_status='PENDING' and s.budget_id is not null and s.quick_record_id is null
  union all
  -- Manual usage already known for the year may not have an assigned month yet.
  select 'MANUAL',b.id::text,b.budget_item,b.id,null,b.executed_amount,'USED',null
  from approval.budgets b where b.organization_id=p_org and b.executed_amount>0
    and not exists(select 1 from finance.budget_source_assignments a where a.organization_id=p_org
      and a.source_kind='MANUAL' and a.source_id=b.id::text);
$$;

-- Read-only multi-month reporting. Write validations keep using the existing single-month function.
create or replace function finance.expense_budget_profiles(p_org uuid, p_months date[])
returns jsonb language sql stable security invoker set search_path='' as $$
 with months as (
   select distinct date_trunc('month', requested::timestamp)::date as month_start
   from unnest(p_months) requested where requested is not null
 ), entries as materialized(select * from finance.budget_effective_entries(p_org)),
 annual as materialized (
  select a.budget_id,coalesce(sum(a.amount) filter(where a.state='USED'),0) as used,
    coalesce(sum(a.amount) filter(where a.state='RESERVED'),0) as reserved,
    coalesce(sum(a.amount) filter(where a.state='PENDING'),0) as pending,
    sum(a.amount) filter(where a.state='PENDING' and a.paid_at is not null and a.source_kind in ('RESOLUTION','BANK')) as paid_pending,
    array_agg(distinct a.source_id) filter(where a.source_kind='RESOLUTION' and a.state='PENDING' and a.paid_at is not null) paid_ids
  from finance.annual_budget_entries(p_org) a group by a.budget_id
 ),
 review as materialized(select x from jsonb_array_elements(finance.budget_review_queue(p_org)) x where (x->>'needs_review')::boolean)
 select coalesce(jsonb_object_agg(to_char(m.month_start,'YYYY-MM'), monthly.budgets), '{}'::jsonb)
 from months m cross join lateral (
  with unresolved as (
  select b.id,count(*) as n,
   count(*) filter(where r.x->>'suggested_month' is null and jsonb_array_length(coalesce(r.x->'lines','[]'))=0) as unknown_month
  from approval.budgets b cross join review r
  where b.organization_id=p_org and b.fiscal_year=extract(year from m.month_start)
   and (r.x->>'source_kind'<>'MANUAL' or r.x->>'source_id'=b.id::text)
   and (
    (r.x->>'suggested_budget'=b.budget_item and r.x->>'suggested_month'=m.month_start::text)
    or exists(select 1 from jsonb_array_elements(coalesce(r.x->'lines','[]')) l where l->>'budget_id'=b.id::text and l->>'month'=m.month_start::text)
    or (jsonb_array_length(coalesce(r.x->'lines','[]'))=0
     and (nullif(r.x->>'suggested_budget','') is null or r.x->>'suggested_budget'=b.budget_item)
     and (r.x->>'suggested_month' is null or r.x->>'suggested_month'=m.month_start::text))
   ) group by b.id
 ), rows as (
 select b.id,b.budget_item,b.mapping_status,b.calculation_basis,
 b.monthly_amount+approval.budget_adjustment_net(b.id,m.month_start) as monthly_amount,
 b.approved_amount+approval.budget_adjustment_net(b.id,null) as approved_amount,
 b.monthly_amount as base_monthly_amount,b.approved_amount as base_approved_amount,
 approval.budget_adjustment_net(b.id,m.month_start) as monthly_adjustment_amount,
 approval.budget_adjustment_net(b.id,null) as annual_adjustment_amount,
 b.executed_amount as annual_recorded_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='QUICK'),0) as quick_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='PERSONAL'),0) as personal_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='RESOLUTION'),0) as resolution_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.source_kind='MANUAL'),0) as manual_amount,
 coalesce(sum(e.amount) filter(where e.state='USED' and e.paid_at is null and e.source_kind<>'MANUAL'),0) as unpaid_amount,
 coalesce(sum(e.amount) filter(where e.state='RESERVED'),0) as reserved_amount,
 coalesce(sum(e.amount) filter(where e.state='PENDING'),0) as pending_amount,
 coalesce((select n from unresolved u where u.id=b.id),0) as unresolved_count,
 coalesce((select unknown_month from unresolved u where u.id=b.id),0) as unresolved_unknown_month_count,
 coalesce((select a.used from annual a where a.budget_id=b.id),0) as annual_used_amount,
 coalesce((select a.reserved from annual a where a.budget_id=b.id),0) as annual_reserved_amount,
 coalesce((select a.pending from annual a where a.budget_id=b.id),0) as annual_pending_amount,
 coalesce((select a.paid_pending from annual a where a.budget_id=b.id),0) as annual_paid_pending,
 (select a.paid_ids from annual a where a.budget_id=b.id) as paid_ids
 from approval.budgets b left join entries e on e.budget_id=b.id and e.month=m.month_start
 where b.organization_id=p_org and b.fiscal_year=extract(year from m.month_start)
 group by b.id)
 select coalesce(jsonb_agg(to_jsonb(rows) order by budget_item),'[]') as budgets from rows
 ) monthly;
$$;

create or replace function finance.resolution_incidental_basis(p_org uuid,p_budget uuid,p_month date,p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with d as (
    select r.id,r.resolution_no,r.updated_at,r.total_payment_amount,r.approval_document_id,
      b.approved_amount+approval.budget_adjustment_net(b.id,null) as annual_limit
    from finance.expense_resolutions r join approval.budgets b on b.id=r.budget_id and b.organization_id=r.organization_id
    where r.id=p_id and r.organization_id=p_org and r.deleted_at is null and r.approval_status='작성중'
      and r.budget_id=p_budget and r.budget_month=p_month and b.mapping_status='CONFIRMED'
      and b.fiscal_year=2026 and r.total_payment_amount>0 and r.resolution_data->>'resolutionType'='SINGLE'
      and jsonb_array_length(coalesce(r.resolution_data->'accountAllocations','[]'::jsonb))<=1
  ), usage as (
    select d.*,coalesce(sum(e.amount) filter(where e.source_kind<>'RESOLUTION' or e.source_id<>d.id),0) as committed,
      coalesce(sum(e.amount) filter(where e.state='RESERVED' and br.document_id=d.approval_document_id),0) as credit
    from d left join finance.annual_budget_entries(p_org) e on e.budget_id=p_budget
    left join approval.budget_reservations br on e.source_kind='RESERVATION'
      and br.id::text=e.source_id and br.budget_id=p_budget
    group by d.id,d.resolution_no,d.updated_at,d.total_payment_amount,d.approval_document_id,d.annual_limit

  )
  select jsonb_build_object('id',id,'number',resolution_no,'updatedAt',extract(epoch from updated_at),'amount',total_payment_amount,
    'shortage',total_payment_amount-greatest(0,annual_limit-committed+credit))
  from usage where annual_limit>=committed and total_payment_amount>annual_limit-committed+credit
$$;

revoke all on function finance.expense_budget_profiles(uuid,date[]), finance.budget_effective_entries(uuid),
  finance.annual_budget_entries(uuid), finance.resolution_incidental_basis(uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function finance.expense_budget_profiles(uuid,date[]), finance.budget_effective_entries(uuid),
  finance.annual_budget_entries(uuid), finance.resolution_incidental_basis(uuid,uuid,date,text) to service_role;
