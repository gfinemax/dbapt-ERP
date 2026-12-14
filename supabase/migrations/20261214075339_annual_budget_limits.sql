-- Monthly attribution remains the basis of closing and reporting. Spending
-- capacity comes from the fiscal-year budget and its approved adjustments.
create function approval.document_fiscal_year(p_document approval.documents)
returns integer language sql stable security invoker set search_path='' as $$
  select coalesce(p_document.budget_year,extract(year from coalesce(p_document.desired_execution_date,
    p_document.payment_due_date,(p_document.created_at at time zone 'Asia/Seoul')::date))::integer);
$$;
revoke all on function approval.document_fiscal_year(approval.documents) from public,anon,authenticated;
grant execute on function approval.document_fiscal_year(approval.documents) to service_role;

create function finance.official_split_expense_budget_lines(p_source finance.expense_resolutions)
returns table(budget_id uuid,month date,amount numeric)
language sql stable security invoker set search_path='' as $$
  with items as (
    select i->>'budgetItem' as budget_item,
      case when pg_input_is_valid(i->>'expenseDate','date') then (i->>'expenseDate')::date end as item_date,
      case when i->>'totalAmount' ~ '^[0-9]+$' then (i->>'totalAmount')::numeric end as amount
    from jsonb_array_elements(case when p_source.resolution_data->>'resolutionType'='BATCH'
      and jsonb_typeof(p_source.resolution_data->'expenseItems')='array'
      then p_source.resolution_data->'expenseItems' else '[]'::jsonb end) i
    union all
    select i->>'budgetItem',null,
      case when i->>'amount' ~ '^[0-9]+$' then (i->>'amount')::numeric end
    from jsonb_array_elements(case when p_source.resolution_data->>'resolutionType' is distinct from 'BATCH'
      and jsonb_typeof(p_source.resolution_data->'accountAllocations')='array'
      then case when jsonb_array_length(p_source.resolution_data->'accountAllocations')>1
        then p_source.resolution_data->'accountAllocations' else '[]'::jsonb end
      else '[]'::jsonb end) i
  ), dated as (
    select i.*,date_trunc('month',coalesce(i.item_date,p_source.budget_month,
      p_source.actual_expense_date,p_source.accounting_date))::date as month
    from items i
  ), resolved as (
    select b.id,d.month,d.amount from dated d left join approval.budgets b
      on b.organization_id=p_source.organization_id and b.fiscal_year=extract(year from d.month)
      and b.budget_item=d.budget_item and b.mapping_status='CONFIRMED'
  )
  select r.id,r.month,sum(r.amount) from resolved r
  where not exists(select 1 from resolved x where x.id is null or x.amount is null)
    and (select sum(x.amount) from resolved x)=p_source.total_payment_amount
  group by r.id,r.month having sum(r.amount)>0;
$$;

create function finance.annual_budget_entries(p_org uuid)
returns table(source_kind text, source_id text, title text, budget_id uuid, month date,
  amount numeric, state text, paid_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select e.* from finance.budget_effective_entries(p_org) e
  where e.state in ('USED','RESERVED','PENDING')
    and (e.state<>'PENDING' or e.source_kind<>'QUICK')
    and (e.state<>'PENDING' or e.source_kind<>'RESOLUTION' or exists (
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

create function finance.assert_annual_budget_capacity(p_org uuid,p_budget uuid,p_additional numeric default 0,
  p_exclude_kind text default null,p_exclude_id text default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
  annual_limit numeric;
  committed numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select b.approved_amount+approval.budget_adjustment_net(b.id,null) into annual_limit
  from approval.budgets b where b.id=p_budget and b.organization_id=p_org;
  if not found then raise exception '해당 조직의 연간 승인예산을 확인해주세요.'; end if;
  select coalesce(sum(e.amount),0) into committed from finance.annual_budget_entries(p_org) e
  where e.budget_id=p_budget and not (e.source_kind is not distinct from p_exclude_kind
    and e.source_id is not distinct from p_exclude_id);
  if committed+p_additional>annual_limit then
    raise exception '연간 승인예산이 %원 부족합니다. 예산 조정 상태를 확인해주세요.',
      to_char(committed+p_additional-annual_limit,'FM999,999,999,999,999,999,990');
  end if;
end;
$$;

create function finance.expense_draft_annual_reservation_credits(p_org uuid,p_documents uuid[])
returns table(document_id uuid,budget_id uuid,amount numeric)
language sql stable security invoker set search_path='' as $$
  select r.document_id,e.budget_id,sum(e.amount)
  from finance.annual_budget_entries(p_org) e join approval.budget_reservations r on r.id::text=e.source_id
  where e.source_kind='RESERVATION' and e.state='RESERVED' and r.document_id=any(p_documents)
  group by r.document_id,e.budget_id;
$$;

create or replace function finance.guard_quick_expense_budget()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  budget approval.budgets%rowtype;
  month_start date;
begin
  if new.record_status<>'RECORDED' then return new; end if;
  if tg_op='UPDATE' and row(old.amount,old.budget_item,old.occurred_at,old.record_status,old.organization_id)
    is not distinct from row(new.amount,new.budget_item,new.occurred_at,new.record_status,new.organization_id)
    then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
  month_start:=date_trunc('month',new.occurred_at at time zone 'Asia/Seoul')::date;
  select * into budget from approval.budgets where organization_id=new.organization_id
    and budget_item=new.budget_item and fiscal_year=extract(year from month_start);
  if not found then raise exception '승인된 연간 예산이 없어 정식 지출결의가 필요합니다.'; end if;
  if exists(select 1 from jsonb_array_elements(finance.reimbursement_budget_rows(new.organization_id,month_start)) x
    where x->>'id'=budget.id::text and (x->>'unresolved_count')::int>0)
    then raise exception '이 예산항목·귀속월의 미정리 원본을 먼저 확인하거나 정식 지출결의로 처리해주세요.'; end if;
  perform finance.assert_annual_budget_capacity(new.organization_id,budget.id,new.amount,'QUICK',new.id::text);
  return new;
end;
$$;

create function finance.guard_annual_document_budget()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  budget_id uuid;
begin
  if new.deleted_at is not null or new.is_out_of_budget or new.budget_item is null
    or new.document_type not in ('EXPENSE','CONTRACT')
    or new.approval_status not in ('SUBMITTED','IN_REVIEW','APPROVED') then return new; end if;
  select b.id into budget_id from approval.budgets b where b.organization_id=new.organization_id
    and b.fiscal_year=approval.document_fiscal_year(new)
    and b.budget_item=new.budget_item;
  if budget_id is not null then perform finance.assert_annual_budget_capacity(new.organization_id,budget_id); end if;
  return new;
end;
$$;

create trigger annual_budget_document_capacity
after insert or update of approval_status,budget_item,budget_year,amount,is_out_of_budget on approval.documents
for each row execute function finance.guard_annual_document_budget();

create function finance.guard_annual_budget_reservation()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  org uuid;
begin
  if new.status<>'ACTIVE' then return new; end if;
  if tg_op='UPDATE' and old.status='ACTIVE' and old.budget_id=new.budget_id
    and old.document_id=new.document_id and old.amount-old.released_amount>=new.amount-new.released_amount
    then return new; end if;
  select d.organization_id into org from approval.documents d where d.id=new.document_id;
  perform finance.assert_annual_budget_capacity(org,new.budget_id);
  return new;
end;
$$;

create trigger annual_budget_reservation_capacity
after insert or update of status,budget_id,document_id,amount,released_amount on approval.budget_reservations
for each row execute function finance.guard_annual_budget_reservation();

create function finance.guard_annual_resolution_budget()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  target_id uuid;
begin
  if tg_op='UPDATE' and row(old.approval_status,old.budget_id,old.budget_month,old.total_payment_amount,old.approval_document_id)
    is not distinct from row(new.approval_status,new.budget_id,new.budget_month,new.total_payment_amount,new.approval_document_id)
    then return new; end if;
  if new.deleted_at is not null or new.approval_status not in ('승인대기','승인완료') then return new; end if;
  if new.budget_id is not null and not exists(select 1 from approval.budgets b where b.id=new.budget_id
    and b.organization_id=new.organization_id and b.fiscal_year=extract(year from new.budget_month))
    then raise exception '결의서 귀속연도에 맞는 예산항목을 확인해주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
  for target_id in select distinct e.budget_id from finance.annual_budget_entries(new.organization_id) e
    where e.source_kind='RESOLUTION' and e.source_id=new.id
  loop
    perform finance.assert_annual_budget_capacity(new.organization_id,target_id);
  end loop;
  return new;
end;
$$;

drop trigger prepared_bank_draft_budget_capacity on finance.expense_resolutions;
drop function finance.guard_prepared_bank_draft_budget_capacity();
create trigger annual_budget_resolution_capacity
after insert or update of approval_status,budget_id,budget_month,total_payment_amount,approval_document_id on finance.expense_resolutions
for each row execute function finance.guard_annual_resolution_budget();

revoke all on function finance.official_split_expense_budget_lines(finance.expense_resolutions), finance.annual_budget_entries(uuid),
  finance.assert_annual_budget_capacity(uuid,uuid,numeric,text,text),
  finance.expense_draft_annual_reservation_credits(uuid,uuid[]),
  finance.guard_annual_document_budget(), finance.guard_annual_budget_reservation(),
  finance.guard_annual_resolution_budget() from public,anon,authenticated;
grant execute on function finance.official_split_expense_budget_lines(finance.expense_resolutions), finance.annual_budget_entries(uuid),
  finance.assert_annual_budget_capacity(uuid,uuid,numeric,text,text),
  finance.expense_draft_annual_reservation_credits(uuid,uuid[]),
  finance.guard_annual_document_budget(), finance.guard_annual_budget_reservation(),
  finance.guard_annual_resolution_budget() to service_role;

create or replace function finance.budget_effective_entries(p_org uuid)
returns table(source_kind text,source_id text,title text,budget_id uuid,month date,amount numeric,state text,paid_at timestamptz)
language sql stable security invoker set search_path='' as $$
 with sources as materialized(select * from finance.budget_sources(p_org)),
 assigned as (
 select s.*,a.state as assignment_state,a.lines from sources s join finance.budget_source_assignments a
 on a.organization_id=p_org and a.source_kind=s.source_kind and a.source_id=s.source_id
 ), mapped as (
 select a.source_kind,a.source_id,a.title,(l->>'budget_id')::uuid as budget_id,(l->>'month')::date as month,(l->>'amount')::numeric as amount,
 case when a.source_state='CANCELLED' or a.assignment_state='CANCELLED' then 'CANCELLED' when a.source_state='PENDING' then 'PENDING' else a.assignment_state end as state,a.paid_at,a.link_id
 from assigned a cross join lateral jsonb_array_elements(a.lines) l
 ), normalized as (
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
 ), resolved as (
 select n.link_id,n.budget_id,sum(n.amount) as amount from normalized n
 join finance.expense_resolutions r on r.organization_id=p_org and r.id=n.source_id
 where n.source_kind='RESOLUTION' and n.state in ('USED','RESERVED','PENDING')
   and n.link_id is not null and (n.state<>'PENDING' or r.approval_status='승인대기')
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
 and not (n.source_kind='QUICK' and exists(select 1 from normalized r where r.source_kind='RESOLUTION' and r.source_id=n.link_id and r.state in ('RESERVED','USED')))
 union all select * from adjusted where amount>0
 union all
 select 'PERSONAL',r.id::text,r.merchant||' '||r.purpose,r.budget_id,r.budget_month,r.amount,case when r.status='SUBMITTED' then 'PENDING' else 'USED' end,r.paid_at
 from finance.personal_reimbursements r where r.organization_id=p_org and r.status in ('SUBMITTED','APPROVED','PAID');
$$;

create or replace function finance.reimbursement_budget_rows(p_org uuid,p_month date) returns jsonb
language sql stable security invoker set search_path='' as $$
 with entries as materialized(select * from finance.budget_effective_entries(p_org)),
 annual as materialized (
  select a.budget_id,coalesce(sum(a.amount) filter(where a.state='USED'),0) as used,
    coalesce(sum(a.amount) filter(where a.state='RESERVED'),0) as reserved,
    coalesce(sum(a.amount) filter(where a.state='PENDING'),0) as pending
  from finance.annual_budget_entries(p_org) a group by a.budget_id
 ),
 review as materialized(select x from jsonb_array_elements(finance.budget_review_queue(p_org)) x where (x->>'needs_review')::boolean),
 unresolved as (
  select b.id,count(*) as n,
   count(*) filter(where r.x->>'suggested_month' is null and jsonb_array_length(coalesce(r.x->'lines','[]'))=0) as unknown_month
  from approval.budgets b cross join review r
  where b.organization_id=p_org and b.fiscal_year=extract(year from p_month)
   and (r.x->>'source_kind'<>'MANUAL' or r.x->>'source_id'=b.id::text)
   and (
    (r.x->>'suggested_budget'=b.budget_item and r.x->>'suggested_month'=p_month::text)
    or exists(select 1 from jsonb_array_elements(coalesce(r.x->'lines','[]')) l where l->>'budget_id'=b.id::text and l->>'month'=p_month::text)
    or (jsonb_array_length(coalesce(r.x->'lines','[]'))=0
     and (nullif(r.x->>'suggested_budget','') is null or r.x->>'suggested_budget'=b.budget_item)
     and (r.x->>'suggested_month' is null or r.x->>'suggested_month'=p_month::text))
   ) group by b.id
 ), rows as (
 select b.id,b.budget_item,
 b.monthly_amount+approval.budget_adjustment_net(b.id,p_month) as monthly_amount,
 b.approved_amount+approval.budget_adjustment_net(b.id,null) as approved_amount,
 b.monthly_amount as base_monthly_amount,b.approved_amount as base_approved_amount,
 approval.budget_adjustment_net(b.id,p_month) as monthly_adjustment_amount,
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
 coalesce((select a.pending from annual a where a.budget_id=b.id),0) as annual_pending_amount
 from approval.budgets b left join entries e on e.budget_id=b.id and e.month=p_month
 where b.organization_id=p_org and b.fiscal_year=extract(year from p_month)
 group by b.id)
 select coalesce(jsonb_agg(to_jsonb(rows) order by budget_item),'[]') from rows;
$$;

create or replace function approval.budget_governance_command(
  p_org uuid,
  p_actor uuid,
  p_command text,
  p_data jsonb
) returns jsonb
language plpgsql security invoker set search_path=''
as $$
declare
  member finance.reimbursement_members%rowtype;
  plan approval.budget_plan_versions%rowtype;
  plan_item approval.budget_plan_version_items%rowtype;
  adjustment approval.budget_adjustments%rowtype;
  source_budget approval.budgets%rowtype;
  target_budget approval.budgets%rowtype;
  target_row approval.budgets%rowtype;
  v_source_year integer;
  v_fiscal_year integer;
  revision_value integer;
  amount_value numeric;
  annual_committed numeric;
  annual_limit numeric;
  check_reduced_plan_limit boolean;
  adjustment_number integer;
  new_id uuid;
  item_data jsonb;
  before_data jsonb;
  after_data jsonb;
  reason_value text:=trim(coalesce(p_data->>'reason',''));
  authority_value text:=trim(coalesce(p_data->>'authority_reference',''));
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select * into member
  from finance.reimbursement_members
  where organization_id=p_org and user_id=p_actor and active;
  if not found then raise exception '활성 예산관리 권한이 필요합니다.'; end if;

  if p_command in ('CREATE_PLAN','SAVE_PLAN_ITEM','SUBMIT_PLAN')
     and not (member.permissions&&array['ADMIN']) then
    raise exception '연간 예산안 관리에는 관리자 권한이 필요합니다.';
  end if;
  if p_command in ('APPROVE_PLAN','APPROVE_ADJUSTMENT','REJECT_ADJUSTMENT')
     and not (member.permissions&&array['SENIOR','ADMIN']) then
    raise exception '예산 확정·변경 승인 권한이 필요합니다.';
  end if;
  if p_command in ('CREATE_ADJUSTMENT','SUBMIT_ADJUSTMENT','CANCEL_ADJUSTMENT')
     and not (member.permissions&&array['APPROVE','SENIOR','ADMIN']) then
    raise exception '예산 변경 작성 권한이 필요합니다.';
  end if;

  if p_command='CREATE_PLAN' then
    v_fiscal_year:=nullif(p_data->>'fiscal_year','')::integer;
    v_source_year:=nullif(p_data->>'source_year','')::integer;
    if v_fiscal_year is null or v_fiscal_year not between 2000 and 2100 then
      raise exception '회계연도를 확인해주세요.';
    end if;
    if exists(select 1 from approval.budget_plan_versions v
      where v.organization_id=p_org and v.fiscal_year=v_fiscal_year
        and status in ('DRAFT','SUBMITTED')) then
      raise exception '해당 연도에 작성 또는 승인 중인 예산안이 이미 있습니다.';
    end if;
    select coalesce(max(v.revision),0)+1 into revision_value
    from approval.budget_plan_versions v
    where v.organization_id=p_org and v.fiscal_year=v_fiscal_year;
    insert into approval.budget_plan_versions(
      organization_id,fiscal_year,revision,status,title,created_by
    ) values(
      p_org,v_fiscal_year,revision_value,'DRAFT',
      coalesce(nullif(trim(p_data->>'title'),''),v_fiscal_year::text||'년 예산안'),p_actor
    ) returning * into plan;
    if v_source_year is not null then
      if not exists(select 1 from approval.budgets b where b.organization_id=p_org and b.fiscal_year=v_source_year) then
        raise exception '복사할 원본 연도의 확정예산이 없습니다.';
      end if;
      insert into approval.budget_plan_version_items(
        plan_id,source_budget_id,budget_code,budget_item,plan_section,plan_item_label,
        mapping_status,mapping_note,approved_amount,monthly_amount,calculation_basis,sort_order
      )
      select plan.id,b.id,b.budget_code,b.budget_item,b.plan_section,b.plan_item_label,
        b.mapping_status,b.mapping_note,b.approved_amount,b.monthly_amount,b.calculation_basis,
        row_number() over(order by coalesce(b.plan_section,''),coalesce(b.plan_item_label,b.budget_item),b.budget_item)*10
      from approval.budgets b
      where b.organization_id=p_org and b.fiscal_year=v_source_year;
    end if;
    after_data:=to_jsonb(plan);

  elsif p_command='SAVE_PLAN_ITEM' then
    select * into plan from approval.budget_plan_versions
    where id=(p_data->>'plan_id')::uuid and organization_id=p_org for update;
    if not found or plan.status<>'DRAFT' then raise exception '수정 가능한 예산안이 아닙니다.'; end if;
    item_data:=coalesce(p_data->'item','{}'::jsonb);
    if trim(coalesce(item_data->>'budget_item',''))='' then raise exception '예산항목명이 필요합니다.'; end if;
    if coalesce((item_data->>'approved_amount')::numeric,-1)<0
       or coalesce((item_data->>'monthly_amount')::numeric,-1)<0
       or (item_data->>'approved_amount')::numeric<>trunc((item_data->>'approved_amount')::numeric)
       or (item_data->>'monthly_amount')::numeric<>trunc((item_data->>'monthly_amount')::numeric) then
      raise exception '예산 금액은 0원 이상의 정수여야 합니다.';
    end if;
    if nullif(item_data->>'id','') is null then
      insert into approval.budget_plan_version_items(
        plan_id,budget_code,budget_item,plan_section,plan_item_label,mapping_status,mapping_note,
        approved_amount,monthly_amount,calculation_basis,sort_order
      ) values(
        plan.id,nullif(trim(item_data->>'budget_code'),''),trim(item_data->>'budget_item'),
        nullif(trim(item_data->>'plan_section'),''),nullif(trim(item_data->>'plan_item_label'),''),
        coalesce(nullif(item_data->>'mapping_status',''),'POLICY_REVIEW'),coalesce(item_data->>'mapping_note',''),
        (item_data->>'approved_amount')::numeric,(item_data->>'monthly_amount')::numeric,
        coalesce(item_data->>'calculation_basis',''),coalesce((item_data->>'sort_order')::integer,9990)
      ) returning id into new_id;
    else
      update approval.budget_plan_version_items i set
        budget_code=nullif(trim(item_data->>'budget_code'),''),
        budget_item=trim(item_data->>'budget_item'),
        plan_section=nullif(trim(item_data->>'plan_section'),''),
        plan_item_label=nullif(trim(item_data->>'plan_item_label'),''),
        mapping_status=coalesce(nullif(item_data->>'mapping_status',''),'POLICY_REVIEW'),
        mapping_note=coalesce(item_data->>'mapping_note',''),
        approved_amount=(item_data->>'approved_amount')::numeric,
        monthly_amount=(item_data->>'monthly_amount')::numeric,
        calculation_basis=coalesce(item_data->>'calculation_basis',''),
        updated_at=now()
      where i.id=(item_data->>'id')::uuid and i.plan_id=plan.id
      returning i.id into new_id;
      if new_id is null then raise exception '수정할 예산항목을 찾을 수 없습니다.'; end if;
    end if;
    after_data:=jsonb_build_object('plan_id',plan.id,'item_id',new_id);

  elsif p_command='SUBMIT_PLAN' then
    select * into plan from approval.budget_plan_versions
    where id=(p_data->>'plan_id')::uuid and organization_id=p_org for update;
    if not found or plan.status<>'DRAFT' then raise exception '제출 가능한 예산안이 아닙니다.'; end if;
    if not exists(select 1 from approval.budget_plan_version_items where plan_id=plan.id) then
      raise exception '예산항목을 한 개 이상 등록해주세요.';
    end if;
    if exists(select 1 from approval.budget_plan_version_items
      where plan_id=plan.id and (budget_code is null or trim(budget_code)='')) then
      raise exception '모든 예산항목에 연도 간 연결용 예산코드가 필요합니다.';
    end if;
    update approval.budget_plan_versions set status='SUBMITTED',updated_at=now()
    where id=plan.id returning * into plan;
    after_data:=to_jsonb(plan);

  elsif p_command='APPROVE_PLAN' then
    select * into plan from approval.budget_plan_versions
    where id=(p_data->>'plan_id')::uuid and organization_id=p_org for update;
    if not found or plan.status<>'SUBMITTED' then raise exception '확정 가능한 예산안이 아닙니다.'; end if;
    authority_value:=trim(coalesce(p_data->>'authority_reference',''));
    if authority_value='' then raise exception '총회·이사회 등 예산 승인 근거가 필요합니다.'; end if;
    if exists(select 1 from finance.reimbursement_periods
      where organization_id=p_org and extract(year from month)=plan.fiscal_year and status='CLOSED')
      or exists(select 1 from finance.budget_effective_entries(p_org) e
        where extract(year from e.month)=plan.fiscal_year and e.state in ('PENDING','RESERVED','USED')) then
      raise exception '집행·예약 또는 마감 기록이 있는 연도는 예산안을 덮어쓸 수 없습니다. 예산변경 절차를 사용해주세요.';
    end if;
    if exists(
      select 1 from approval.budgets b
      where b.organization_id=p_org and b.fiscal_year=plan.fiscal_year
        and not exists(
          select 1 from approval.budget_plan_version_items i
          where i.plan_id=plan.id
            and (i.budget_code is not null and i.budget_code=b.budget_code or i.budget_item=b.budget_item)
        )
    ) then raise exception '기존 확정예산 항목이 예산안에서 누락되었습니다.'; end if;

    for plan_item in select * from approval.budget_plan_version_items where plan_id=plan.id order by sort_order,id loop
      select * into target_row from approval.budgets b
      where b.organization_id=p_org and b.fiscal_year=plan.fiscal_year
        and ((plan_item.budget_code is not null and b.budget_code=plan_item.budget_code) or b.budget_item=plan_item.budget_item)
      order by case when b.budget_code=plan_item.budget_code then 0 else 1 end limit 1 for update;
      if found then
        check_reduced_plan_limit:=plan_item.approved_amount<target_row.approved_amount;
        update approval.budgets set
          budget_code=plan_item.budget_code,budget_item=plan_item.budget_item,
          plan_section=plan_item.plan_section,plan_item_label=plan_item.plan_item_label,
          mapping_status=plan_item.mapping_status,mapping_note=plan_item.mapping_note,
          approved_amount=plan_item.approved_amount,monthly_amount=plan_item.monthly_amount,
          calculation_basis=plan_item.calculation_basis,updated_at=now()
        where id=target_row.id returning * into target_row;
        if check_reduced_plan_limit then
          perform finance.assert_annual_budget_capacity(p_org,target_row.id);
        end if;
      else
        insert into approval.budgets(
          organization_id,fiscal_year,budget_code,budget_item,plan_section,plan_item_label,
          mapping_status,mapping_note,approved_amount,monthly_amount,executed_amount,calculation_basis
        ) values(
          p_org,plan.fiscal_year,plan_item.budget_code,plan_item.budget_item,plan_item.plan_section,
          plan_item.plan_item_label,plan_item.mapping_status,plan_item.mapping_note,
          plan_item.approved_amount,plan_item.monthly_amount,0,plan_item.calculation_basis
        ) returning * into target_row;
      end if;
      update approval.budget_plan_version_items set applied_budget_id=target_row.id,updated_at=now()
      where id=plan_item.id;
      if plan_item.source_budget_id is not null then
        insert into finance.expense_detail_items(
          budget_id,code,group_name,name,status,policy_note,quick_expense_eligible,aliases,sort_order,is_active
        )
        select target_row.id,d.code,d.group_name,d.name,d.status,d.policy_note,
          d.quick_expense_eligible,d.aliases,d.sort_order,d.is_active
        from finance.expense_detail_items d where d.budget_id=plan_item.source_budget_id
        on conflict(budget_id,code) do update set
          group_name=excluded.group_name,name=excluded.name,status=excluded.status,
          policy_note=excluded.policy_note,quick_expense_eligible=excluded.quick_expense_eligible,
          aliases=excluded.aliases,sort_order=excluded.sort_order,is_active=excluded.is_active,updated_at=now();
      end if;
    end loop;
    update approval.budget_plan_versions set status='ARCHIVED',updated_at=now()
    where organization_id=p_org and fiscal_year=plan.fiscal_year and status='ACTIVE' and id<>plan.id;
    update approval.budget_plan_versions set
      status='ACTIVE',title=coalesce(nullif(trim(p_data->>'title'),''),title),
      authority_reference=authority_value,notes=coalesce(p_data->>'notes',''),
      approved_by=p_actor,approved_at=now(),updated_at=now()
    where id=plan.id returning * into plan;
    after_data:=to_jsonb(plan);

  elsif p_command='CREATE_ADJUSTMENT' then
    v_fiscal_year:=nullif(p_data->>'fiscal_year','')::integer;
    amount_value:=nullif(p_data->>'amount','')::numeric;
    if v_fiscal_year is null or amount_value is null or amount_value<=0 or amount_value<>trunc(amount_value)
       or reason_value='' or authority_value='' then
      raise exception '예산변경 연도·금액·사유·근거를 확인해주세요.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||v_fiscal_year::text,1));
    select coalesce(max((regexp_match(adjustment_no,'(\d+)$'))[1]::integer),0)+1
      into adjustment_number
    from approval.budget_adjustments a where a.organization_id=p_org and a.fiscal_year=v_fiscal_year;
    insert into approval.budget_adjustments(
      organization_id,fiscal_year,adjustment_no,adjustment_type,status,
      source_budget_id,target_budget_id,effective_month,amount,reason,authority_reference,requested_by
    ) values(
      p_org,v_fiscal_year,'예변-'||v_fiscal_year||'-'||lpad(adjustment_number::text,4,'0'),
      p_data->>'adjustment_type','DRAFT',nullif(p_data->>'source_budget_id','')::uuid,
      nullif(p_data->>'target_budget_id','')::uuid,(p_data->>'effective_month')::date,
      amount_value,reason_value,authority_value,p_actor
    ) returning * into adjustment;
    after_data:=to_jsonb(adjustment);

  elsif p_command in ('SUBMIT_ADJUSTMENT','CANCEL_ADJUSTMENT','APPROVE_ADJUSTMENT','REJECT_ADJUSTMENT') then
    select * into adjustment from approval.budget_adjustments
    where id=(p_data->>'id')::uuid and organization_id=p_org for update;
    if not found then raise exception '예산변경 문서를 찾을 수 없습니다.'; end if;
    before_data:=to_jsonb(adjustment);
    if p_command='SUBMIT_ADJUSTMENT' then
      if adjustment.status<>'DRAFT' then raise exception '제출 가능한 예산변경 문서가 아닙니다.'; end if;
      update approval.budget_adjustments set status='SUBMITTED',submitted_at=now(),updated_at=now()
      where id=adjustment.id returning * into adjustment;
    elsif p_command='CANCEL_ADJUSTMENT' then
      if adjustment.status<>'DRAFT' then raise exception '작성중인 예산변경만 취소할 수 있습니다.'; end if;
      update approval.budget_adjustments set status='CANCELLED',cancelled_at=now(),updated_at=now()
      where id=adjustment.id returning * into adjustment;
    elsif p_command='REJECT_ADJUSTMENT' then
      if adjustment.status<>'SUBMITTED' then raise exception '승인대기 예산변경만 반려할 수 있습니다.'; end if;
      if reason_value='' then raise exception '반려 사유가 필요합니다.'; end if;
      update approval.budget_adjustments set status='REJECTED',rejected_by=p_actor,
        rejected_at=now(),decision_note=reason_value,updated_at=now()
      where id=adjustment.id returning * into adjustment;
    else
      if adjustment.status<>'SUBMITTED' then raise exception '승인대기 예산변경만 승인할 수 있습니다.'; end if;
      if adjustment.source_budget_id is not null then
        select * into source_budget from approval.budgets
        where id=adjustment.source_budget_id and organization_id=p_org
          and fiscal_year=adjustment.fiscal_year for update;
        if not found then raise exception '차감할 예산항목이 해당 조직·연도와 일치하지 않습니다.'; end if;
      end if;
      if adjustment.target_budget_id is not null then
        select * into target_budget from approval.budgets
        where id=adjustment.target_budget_id and organization_id=p_org
          and fiscal_year=adjustment.fiscal_year for update;
        if not found then raise exception '증액할 예산항목이 해당 조직·연도와 일치하지 않습니다.'; end if;
        if target_budget.mapping_status<>'CONFIRMED' then
          raise exception '정책 확인이 완료된 대상 예산항목만 증액할 수 있습니다.';
        end if;
      end if;
      if adjustment.adjustment_type='RESERVE_USE'
         and coalesce(source_budget.budget_code,'')<>'OPERATING-RESERVE'
         and source_budget.budget_item<>'예비비' then
        raise exception '예비비 사용의 차감 예산은 예비비 항목이어야 합니다.';
      end if;
      if adjustment.source_budget_id is not null then
        annual_limit:=source_budget.approved_amount+approval.budget_adjustment_net(source_budget.id,null);
        select coalesce(sum(e.amount),0) into annual_committed
        from finance.annual_budget_entries(p_org) e where e.budget_id=source_budget.id;
        if annual_limit-annual_committed<adjustment.amount then
          raise exception '차감 예산의 연간 가용잔액이 부족합니다.';
        end if;
      end if;
      update approval.budget_adjustments set status='APPROVED',approved_by=p_actor,
        approved_at=now(),decision_note=coalesce(p_data->>'decision_note',''),updated_at=now()
      where id=adjustment.id returning * into adjustment;
    end if;
    after_data:=to_jsonb(adjustment);
  else
    raise exception '지원하지 않는 예산관리 처리입니다.';
  end if;

  insert into finance.reimbursement_audit(
    organization_id,actor_id,action,reason,before_data,after_data
  ) values(
    p_org,p_actor,'BUDGET_GOVERNANCE_'||p_command,
    coalesce(nullif(reason_value,''),authority_value),before_data,after_data
  );
  return coalesce(after_data,'{}'::jsonb);
end;
$$;

create or replace function finance.reimbursement_command(p_org uuid,p_actor uuid,p_command text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 m finance.reimbursement_members%rowtype; r finance.personal_reimbursements%rowtype; old_r jsonb;
 p finance.reimbursement_periods%rowtype; cfg finance.reimbursement_policies%rowtype;
 b approval.budgets%rowtype; q finance.quick_expense_records%rowtype; tx finance.bank_transactions%rowtype;
 v_month date; v_today date := (now() at time zone 'Asia/Seoul')::date;
 v_reason text := trim(coalesce(p_data->>'reason','')); v_role text;
 v_id uuid; v_before jsonb; v_after jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select * into m from finance.reimbursement_members where organization_id=p_org and user_id=p_actor and active;
 if not found then raise exception '정산 업무 접근 권한이 없습니다.'; end if;
 if p_command in ('POLICY','MEMBER') then
   if not ('ADMIN'=any(m.permissions)) then raise exception '관리자 권한이 필요합니다.'; end if;
   if p_command='POLICY' then
     select to_jsonb(t) into v_before from finance.reimbursement_policies t where organization_id=p_org;
     insert into finance.reimbursement_policies values(p_org,(p_data->>'submission_day')::int,(p_data->>'completion_day')::int,(p_data->>'long_delay_days')::int,now())
     on conflict (organization_id) do update set submission_day=excluded.submission_day,completion_day=excluded.completion_day,long_delay_days=excluded.long_delay_days,updated_at=now();
   else
     if (p_data->>'user_id')::uuid=p_actor then raise exception '본인 권한은 이 화면에서 변경할 수 없습니다.'; end if;
     select to_jsonb(t) into v_before from finance.reimbursement_members t where organization_id=p_org and user_id=(p_data->>'user_id')::uuid;
     insert into finance.reimbursement_members values(p_org,(p_data->>'user_id')::uuid,trim(p_data->>'display_name'),
       array(select jsonb_array_elements_text(p_data->'permissions')),(p_data->>'active')::boolean)
     on conflict (organization_id,user_id) do update set display_name=excluded.display_name,permissions=excluded.permissions,active=excluded.active;
   end if;
   v_after:=p_data;
 elsif p_command='OPEN' then
   if not ('CLOSE'=any(m.permissions) or 'ADMIN'=any(m.permissions)) then raise exception '마감 권한이 필요합니다.'; end if;
   v_month:=(p_data->>'month')::date;
   if extract(day from v_month)<>1 or extract(year from v_month)<>extract(year from v_today) or v_month>v_today then raise exception '올해의 현재 월 또는 이전 월만 개설할 수 있습니다.'; end if;
   select * into cfg from finance.reimbursement_policies where organization_id=p_org;
   if not found then raise exception '제출·보완 마감일과 장기 지연 기준을 먼저 설정해주세요.'; end if;
   insert into finance.reimbursement_periods(organization_id,month,submission_deadline,completion_deadline,long_delay_days)
   values(p_org,v_month,(v_month+interval '1 month')::date+cfg.submission_day-1,(v_month+interval '1 month')::date+cfg.completion_day-1,cfg.long_delay_days);
   v_after:=p_data;
 elsif p_command in ('SUPPLEMENT','CLOSE') then
   if not ('CLOSE'=any(m.permissions) or 'ADMIN'=any(m.permissions)) then raise exception '마감 권한이 필요합니다.'; end if;
   v_month:=(p_data->>'month')::date;
   select * into p from finance.reimbursement_periods where organization_id=p_org and month=v_month for update;
   if not found or p.status='CLOSED' then raise exception '접수 중인 월만 처리할 수 있습니다.'; end if;
   if v_reason='' then raise exception '처리 사유가 필요합니다.'; end if;
   v_before:=to_jsonb(p);
   if p_command='CLOSE' then
     if v_today<=p.completion_deadline then raise exception '보완 마감일이 지난 뒤 마감해주세요.'; end if;
     if exists(select 1 from finance.personal_reimbursements where organization_id=p_org and budget_month=v_month and status='SUBMITTED') then raise exception '심사 중인 정산을 먼저 처리해주세요.'; end if;
     if exists(select 1 from jsonb_array_elements(finance.budget_review_queue(p_org))x where (x->>'needs_review')::boolean and (x->>'suggested_month'=v_month::text or exists(select 1 from jsonb_array_elements(coalesce(x->'lines','[]'::jsonb)) l where l->>'month'=v_month::text))) then raise exception '이 마감월의 귀속 확인이 필요한 원본을 먼저 배정해주세요.'; end if;
     perform finance.reimbursement_snapshot(p_org,v_month,p_actor,v_reason);
   else update finance.reimbursement_periods set status='SUPPLEMENT' where organization_id=p_org and month=v_month;
   end if;
   select to_jsonb(t) into v_after from finance.reimbursement_periods t where organization_id=p_org and month=v_month;
 elsif p_command='SUBMIT' then
   v_id:=(p_data->>'id')::uuid;
   if exists(select 1 from finance.personal_reimbursements where id=v_id and organization_id=p_org and applicant_id=p_actor) then return jsonb_build_object('id',v_id); end if;
   v_month:=date_trunc('month',(p_data->>'used_on')::date)::date;
   if extract(year from v_month)<>extract(year from v_today) or (p_data->>'used_on')::date>v_today then raise exception '올해 실제 사용분만 신청할 수 있습니다. 전년도분은 별도 회계 검토가 필요합니다.'; end if;
   select * into p from finance.reimbursement_periods where organization_id=p_org and month=v_month for update;
   if not found then raise exception '해당 사용월의 접수 기간을 먼저 개설해주세요.'; end if;
   if (v_today>p.submission_deadline or p.status='CLOSED' or v_today-(p_data->>'used_on')::date>p.long_delay_days) and trim(coalesce(p_data->>'delay_reason',''))='' then raise exception '지연 정산 사유가 필요합니다.'; end if;
   select * into b from approval.budgets where id=(p_data->>'budget_id')::uuid and organization_id=p_org and fiscal_year=extract(year from v_month);
   if not found then raise exception '해당 연도의 예산항목이 아닙니다.'; end if;
   if not exists(select 1 from storage.objects where bucket_id='personal-reimbursements' and name=p_data->>'evidence_path'
      and name like p_org::text||'/'||p_actor::text||'/'||v_id::text||'/%') then raise exception '저장된 증빙이 필요합니다.'; end if;
   if length(coalesce(p_data->>'evidence_hash',''))<>64 then raise exception '증빙 확인값이 필요합니다.'; end if;
   if nullif(p_data->>'source_quick_id','') is not null then
     if not ('APPROVE'=any(m.permissions) or 'ADMIN'=any(m.permissions)) then raise exception '기존 선지출 연결은 정산 담당자가 확인해야 합니다.'; end if;
     select * into q from finance.quick_expense_records where id=(p_data->>'source_quick_id')::uuid and organization_id=p_org for update;
     if not found or q.payment_method<>'PERSONAL_PREPAID' or q.record_status='CONVERTED' or q.linked_resolution_id is not null
       or q.amount<>(p_data->>'amount')::numeric or q.budget_item<>b.budget_item or (q.occurred_at at time zone 'Asia/Seoul')::date<>(p_data->>'used_on')::date
       then raise exception '기존 개인 선지출의 날짜·금액·예산항목과 일치해야 합니다.'; end if;
   elsif exists(select 1 from finance.quick_expense_records where organization_id=p_org and payment_method='PERSONAL_PREPAID'
      and amount=(p_data->>'amount')::numeric and (occurred_at at time zone 'Asia/Seoul')::date=(p_data->>'used_on')::date and record_status<>'CONVERTED') then
     raise exception '같은 날짜·금액의 기존 개인 선지출을 연결해 중복 등록을 확인해주세요.';
   end if;
   if exists(select 1 from finance.personal_reimbursements where organization_id=p_org and applicant_id=p_actor and used_on=(p_data->>'used_on')::date
     and amount=(p_data->>'amount')::numeric and merchant=trim(p_data->>'merchant') and status not in ('REJECTED','CANCELLED')) then raise exception '동일한 개인 지출이 이미 신청되어 있습니다.'; end if;
   insert into finance.personal_reimbursements(id,organization_id,applicant_id,budget_id,used_on,budget_month,amount,merchant,purpose,evidence_path,evidence_hash,delay_reason,source_quick_id,needs_exception,needs_senior)
   values(v_id,p_org,p_actor,b.id,(p_data->>'used_on')::date,v_month,(p_data->>'amount')::numeric,trim(p_data->>'merchant'),trim(p_data->>'purpose'),p_data->>'evidence_path',p_data->>'evidence_hash',coalesce(p_data->>'delay_reason',''),q.id,
     v_today>p.submission_deadline or p.status='CLOSED',v_today-(p_data->>'used_on')::date>p.long_delay_days) returning to_jsonb(personal_reimbursements.*) into v_after;
   perform finance.assert_annual_budget_capacity(p_org,b.id);
 else
   select * into r from finance.personal_reimbursements where id=(p_data->>'id')::uuid and organization_id=p_org for update;
   if not found then raise exception '정산 신청을 찾을 수 없습니다.'; end if;
   v_id:=r.id; old_r:=to_jsonb(r); v_before:=old_r;
   select * into p from finance.reimbursement_periods where organization_id=p_org and month=r.budget_month for update;
   if p_command in ('EXCEPTION','SENIOR','OVER_BUDGET','APPROVE','REJECT') and r.applicant_id=p_actor then raise exception '본인 신청은 다른 승인자가 검토해야 합니다.'; end if;
   v_role:=case when p_command in ('SENIOR','OVER_BUDGET') then 'SENIOR' when p_command in ('PAY','REVERSE_PAYMENT') then 'PAY'
     when p_command='APPROVE' and p.status='CLOSED' then 'CLOSE' when p_command='CANCEL' and r.status='APPROVED' then 'CLOSE' else 'APPROVE' end;
   if not (p_command='CANCEL' and r.status='SUBMITTED' and r.applicant_id=p_actor) and not (v_role=any(m.permissions) or 'ADMIN'=any(m.permissions)) then raise exception '이 처리에 필요한 권한이 없습니다.'; end if;
   if v_reason='' then raise exception '승인·반려·취소 사유를 남겨주세요.'; end if;
   if p_command in ('EXCEPTION','SENIOR','OVER_BUDGET','APPROVE','REJECT') and r.status<>'SUBMITTED' then raise exception '심사 중인 신청만 처리할 수 있습니다.'; end if;
   if p_command='EXCEPTION' then
     update finance.personal_reimbursements set exception_approved_at=now() where id=r.id;
   elsif p_command='SENIOR' then
     update finance.personal_reimbursements set senior_approved_at=now() where id=r.id;
   elsif p_command='OVER_BUDGET' then
     raise exception '연간 예산이 부족하면 승인된 예산 조정을 먼저 반영해주세요.';
   elsif p_command='APPROVE' then
     if extract(year from r.budget_month)<>extract(year from v_today) then raise exception '전년도 정산은 별도 회계 검토가 필요합니다.'; end if;
     if r.needs_exception and r.exception_approved_at is null then raise exception '지연 정산 예외 승인이 먼저 필요합니다.'; end if;
     if r.needs_senior and r.senior_approved_at is null then raise exception '장기 지연 추가 승인이 먼저 필요합니다.'; end if;
     select * into b from approval.budgets where id=r.budget_id for update;
     if exists(select 1 from jsonb_array_elements(finance.reimbursement_budget_rows(p_org,r.budget_month)) x where x->>'id'=b.id::text and (x->>'unresolved_count')::int>0) then raise exception '이 예산항목·귀속월의 미정리 원본을 먼저 확인해주세요.'; end if;
     perform finance.assert_annual_budget_capacity(p_org,b.id);
     perform set_config('finance.reimbursement_mutation','on',true);
     if r.source_quick_id is not null then update finance.quick_expense_records set record_status='CONVERTED',updated_at=now() where id=r.source_quick_id; end if;
     update finance.personal_reimbursements set status='APPROVED',approved_at=now() where id=r.id;
     if p.status='CLOSED' then perform finance.reimbursement_snapshot(p_org,r.budget_month,p_actor,v_reason); end if;
   elsif p_command='REJECT' then update finance.personal_reimbursements set status='REJECTED' where id=r.id;
   elsif p_command='CANCEL' then
     if r.status not in ('SUBMITTED','APPROVED') then raise exception '지급 전 신청만 취소할 수 있습니다. 지급 연결을 먼저 취소해주세요.'; end if;
     update finance.personal_reimbursements set status='CANCELLED' where id=r.id;
     if p.status='CLOSED' and r.status='APPROVED' then perform finance.reimbursement_snapshot(p_org,r.budget_month,p_actor,v_reason); end if;
   elsif p_command='PAY' then
     if r.status<>'APPROVED' then raise exception '예산 반영이 승인된 신청만 지급 연결할 수 있습니다.'; end if;
     select * into tx from finance.bank_transactions where id=(p_data->>'bank_transaction_id')::uuid and organization_id=p_org and deleted_at is null for update;
     if not found or tx.withdrawal_amount<>r.amount or tx.deposit_amount<>0 or (tx.transacted_at at time zone 'Asia/Seoul')::date<r.used_on or tx.transacted_at>now() then raise exception '사용일 이후의 동일 금액 출금거래를 선택해주세요.'; end if;
     if exists(select 1 from finance.expense_resolutions where bank_transaction_id=tx.id and deleted_at is null)
       or exists(select 1 from finance.quick_expense_records where bank_transaction_id=tx.id)
       or exists(select 1 from finance.personal_reimbursements where bank_transaction_id=tx.id) then raise exception '이미 다른 지출에 연결된 출금거래입니다.'; end if;
     update finance.personal_reimbursements set status='PAID',paid_at=tx.transacted_at,bank_transaction_id=tx.id where id=r.id;
   elsif p_command='REVERSE_PAYMENT' then
     if r.status<>'PAID' then raise exception '지급 연결된 신청만 연결 취소할 수 있습니다.'; end if;
     update finance.personal_reimbursements set status='APPROVED',paid_at=null,bank_transaction_id=null where id=r.id;
   else raise exception '지원하지 않는 처리입니다.';
   end if;
   select to_jsonb(t) into v_after from finance.personal_reimbursements t where id=r.id;
 end if;
 insert into finance.reimbursement_audit(organization_id,request_id,actor_id,action,reason,before_data,after_data)
 values(p_org,v_id,p_actor,p_command,v_reason,v_before,v_after);
 return coalesce(v_after,'{}'::jsonb);
end; $$;

create or replace function approval.small_expense_command(p_org uuid,p_actor uuid,p_command text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m finance.reimbursement_members%rowtype; roles approval.small_expense_roles%rowtype;
 r approval.small_expenses%rowtype; old_row jsonb; b approval.budgets%rowtype;
 spender finance.reimbursement_members%rowtype; tx finance.bank_transactions%rowtype; ct finance.corporate_card_transactions%rowtype;
 lim numeric; amt numeric; used_on date; method text; evidence text; item jsonb; qid uuid;
 reason text:=trim(coalesce(p_data->>'reason','')); v_id uuid; sig text; n integer;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select * into m from finance.reimbursement_members where organization_id=p_org and user_id=p_actor and active;
 if not found then raise exception '활성 업무 계정이 필요합니다.'; end if;
 select * into roles from approval.small_expense_roles where organization_id=p_org;
 if p_command='CONFIGURE' then
   if not('ADMIN'=any(m.permissions)) then raise exception '담당자 설정은 관리자만 할 수 있습니다.'; end if;
   if reason='' then raise exception '담당자 변경 사유가 필요합니다.'; end if;
   select count(*) into n from finance.reimbursement_members where organization_id=p_org and active
    and user_id in ((p_data->>'director_id')::uuid,(p_data->>'chair_id')::uuid);
   if n<>2 then raise exception '서로 다른 활성 계정을 사무국장과 조합장으로 지정해주세요.'; end if;
   insert into approval.small_expense_roles values(p_org,(p_data->>'director_id')::uuid,(p_data->>'chair_id')::uuid,p_actor,now())
    on conflict(organization_id) do update set director_id=excluded.director_id,chair_id=excluded.chair_id,updated_by=p_actor,updated_at=now();
   insert into approval.small_expense_audit(organization_id,actor_id,actor_label,action,reason,before_data,after_data)
    values(p_org,p_actor,m.display_name,p_command,reason,to_jsonb(roles),p_data);
   return '{}'::jsonb;
 end if;
 if roles.organization_id is null or p_actor not in (roles.director_id,roles.chair_id) then raise exception '소액지출 담당 권한이 없습니다.'; end if;
 select coalesce((select small_expense_limit from approval.settings where organization_id=p_org),50000) into lim;
 if p_command='SUBMIT' then
   if p_actor<>roles.director_id then raise exception '소액지출은 사무국장이 등록합니다.'; end if;
   v_id:=(p_data->>'id')::uuid; sig:=md5((p_data-'revision')::text);
   select * into r from approval.small_expenses where id=v_id for update;
   if found then
     if r.organization_id is distinct from p_org then raise exception '다른 조합의 내역입니다.'; end if;
     if r.submission_signature=sig and r.review_status='PENDING' then return to_jsonb(r); end if;
     if r.review_status not in ('PENDING','RETURNED') or r.batch_resolution_id is not null then raise exception '확정·취소된 내역은 수정할 수 없습니다.'; end if;
     if r.revision<>coalesce((p_data->>'revision')::int,0) then raise exception '내역이 변경됐습니다. 새로고침해주세요.'; end if;
   end if;
   old_row:=case when r.id is null then null else to_jsonb(r) end;
   amt:=(p_data->>'amount')::numeric; used_on:=(p_data->>'expense_date')::date; method:=p_data->>'payment_method'; evidence:=p_data->>'evidence_path';
   if amt is null or amt<=0 or amt<>trunc(amt) or amt>lim then raise exception '소액 한도 이내의 양수 정수 금액이 필요합니다.'; end if;
   if used_on is null or used_on>(now() at time zone 'Asia/Seoul')::date then raise exception '실제 사용일을 확인해주세요.'; end if;
   if exists(select 1 from finance.reimbursement_periods where organization_id=p_org and month=date_trunc('month',used_on)::date and status='CLOSED') then raise exception '마감된 월은 소액지출을 등록·수정할 수 없습니다.'; end if;
   if coalesce(p_data->>'description','')||' '||coalesce(p_data->>'memo','') ~ '계약|조합원\s*환불|차입|상환|소송|예산\s*외|추가\s*부담' then raise exception '소액지출 제외 업무입니다. 정식 기안·결의로 처리해주세요.'; end if;
   if trim(coalesce(p_data->>'description',''))='' or trim(coalesce(p_data->>'account_subject_name',''))='' then raise exception '사용내용과 계정과목이 필요합니다.'; end if;
   if coalesce(method,'') not in ('CASH','BANK_TRANSFER','CORPORATE_CARD') then raise exception '개인 선지출은 개인 지출 정산에서 신청해주세요.'; end if;
   select * into spender from finance.reimbursement_members where organization_id=p_org and user_id=(p_data->>'spender_id')::uuid and active;
   if not found then raise exception '실제 사용자를 선택해주세요.'; end if;
   select * into b from approval.budgets where organization_id=p_org and id=(p_data->>'budget_id')::uuid and fiscal_year=extract(year from used_on);
   if not found then raise exception '사용연도에 맞는 예산항목을 선택해주세요.'; end if;
   if evidence is null or evidence not like p_org::text||'/'||p_actor::text||'/'||v_id::text||'/%' or
      not exists(select 1 from storage.objects where bucket_id='small-expense-evidence' and name=evidence) then raise exception '영수증을 첨부해주세요.'; end if;
   if nullif(p_data->>'evidence_hash','') is null then raise exception '증빙 확인 정보가 필요합니다.'; end if;
   if method='BANK_TRANSFER' then
     select * into tx from finance.bank_transactions where id=(p_data->>'bank_transaction_id')::uuid and organization_id=p_org and deleted_at is null for update;
     if not found or tx.withdrawal_amount<>amt or (tx.transacted_at at time zone 'Asia/Seoul')::date<>used_on then raise exception '금액·사용일이 일치하는 조합 출금거래를 선택해주세요.'; end if;
     if exists(select 1 from finance.quick_expense_records where bank_transaction_id=tx.id) or exists(select 1 from finance.expense_resolutions where bank_transaction_id=tx.id and deleted_at is null) or exists(select 1 from finance.personal_reimbursements where bank_transaction_id=tx.id) then raise exception '이미 처리된 출금거래입니다.'; end if;
   elsif method='CORPORATE_CARD' then
     select * into ct from finance.corporate_card_transactions where id=(p_data->>'corporate_card_transaction_id')::uuid and organization_id=p_org for update;
     if not found or ct.amount<>amt or (ct.approved_at at time zone 'Asia/Seoul')::date<>used_on or ct.linked_resolution_id is not null then raise exception '금액·사용일이 일치하는 미처리 법인카드 거래를 선택해주세요.'; end if;
     if exists(select 1 from finance.quick_expense_records where corporate_card_transaction_id=ct.id) then raise exception '이미 처리된 카드거래입니다.'; end if;
   end if;
   insert into approval.small_expenses(id,organization_id,expense_date,partner_name,description,project_name,account_subject_name,amount,payer_label,memo,
    created_by_label,registered_by,spender_id,budget_id,payment_method,bank_transaction_id,corporate_card_transaction_id,evidence_bucket,evidence_path,evidence_hash,submission_signature)
   values(v_id,p_org,used_on,coalesce(nullif(trim(p_data->>'partner_name'),''),'미확인'),trim(p_data->>'description'),coalesce(p_data->>'project_name',''),trim(p_data->>'account_subject_name'),amt,spender.display_name,coalesce(p_data->>'memo',''),
    m.display_name,p_actor,spender.user_id,b.id,method,tx.id,ct.id,'small-expense-evidence',evidence,p_data->>'evidence_hash',sig)
   on conflict(id) do update set expense_date=excluded.expense_date,partner_name=excluded.partner_name,description=excluded.description,project_name=excluded.project_name,account_subject_name=excluded.account_subject_name,
    amount=excluded.amount,payer_label=excluded.payer_label,memo=excluded.memo,registered_by=p_actor,created_by_label=m.display_name,spender_id=excluded.spender_id,budget_id=excluded.budget_id,payment_method=excluded.payment_method,
    bank_transaction_id=excluded.bank_transaction_id,corporate_card_transaction_id=excluded.corporate_card_transaction_id,evidence_bucket=excluded.evidence_bucket,evidence_path=excluded.evidence_path,evidence_hash=excluded.evidence_hash,
    submission_signature=sig,review_status='PENDING',review_reason='',revision=approval.small_expenses.revision+1,updated_at=now()
   returning * into r;
   perform finance.assert_annual_budget_capacity(p_org,b.id);
   insert into approval.small_expense_audit(organization_id,expense_id,actor_id,actor_label,action,before_data,after_data)
    values(p_org,r.id,p_actor,m.display_name,p_command,old_row,to_jsonb(r));
   return to_jsonb(r);
 end if;
 if p_command not in ('CONFIRM','RETURN','CANCEL') then raise exception '지원하지 않는 처리입니다.'; end if;
 if jsonb_typeof(p_data->'items') is distinct from 'array' or jsonb_array_length(p_data->'items') not between 1 and 100 then raise exception '처리할 내역을 1~100건 선택해주세요.'; end if;
 if p_command in ('RETURN','CANCEL') and reason='' then raise exception '처리 사유를 입력해주세요.'; end if;
 for item in select * from jsonb_array_elements(p_data->'items') order by value->>'id' loop
   select * into r from approval.small_expenses where id=(item->>'id')::uuid and organization_id=p_org and deleted_at is null for update;
   if not found or r.revision<>coalesce((item->>'revision')::int,0) then raise exception '내역이 변경됐습니다. 새로고침해주세요.'; end if;
   if r.review_status not in ('PENDING','RETURNED') or r.batch_resolution_id is not null then raise exception '확정·취소·기존 일괄결의 내역은 처리할 수 없습니다.'; end if;
   old_row:=to_jsonb(r);
   if p_command='CANCEL' then
     if p_actor<>roles.director_id then raise exception '등록 취소는 사무국장이 처리합니다.'; end if;
   else
     if p_actor<>roles.chair_id then raise exception '확인·확정은 조합장만 할 수 있습니다.'; end if;
     if r.registered_by is null or r.spender_id is null then raise exception '기존 내역의 등록자·사용자 정보를 먼저 보완해주세요.'; end if;
     if p_actor in (r.registered_by,r.spender_id) then raise exception '본인이 등록하거나 사용한 지출은 스스로 확정·검토할 수 없습니다.'; end if;
     if r.review_status<>'PENDING' then raise exception '보완 후 재등록된 내역을 확인해주세요.'; end if;
   end if;
   if p_command='CONFIRM' then
     if coalesce((p_data->>'evidence_verified')::boolean,false)=false then raise exception '사용내용과 증빙 확인이 필요합니다.'; end if;
     if r.amount>lim then raise exception '현재 소액 한도를 초과했습니다.'; end if;
     if r.partner_name='미확인' or trim(r.partner_name)='' then raise exception '거래처 확인 후 재등록해주세요.'; end if;
     if r.evidence_path is null or not exists(select 1 from storage.objects where bucket_id=r.evidence_bucket and name=r.evidence_path) then raise exception '증빙이 누락되었습니다.'; end if;
     select * into b from approval.budgets where id=r.budget_id and organization_id=p_org and fiscal_year=extract(year from r.expense_date);
     if not found then raise exception '예산항목을 확인해주세요.'; end if;
     if r.payment_method='BANK_TRANSFER' then
       select * into tx from finance.bank_transactions where id=r.bank_transaction_id and organization_id=p_org and deleted_at is null for update;
       if not found or tx.withdrawal_amount<>r.amount or (tx.transacted_at at time zone 'Asia/Seoul')::date<>r.expense_date
          or exists(select 1 from finance.expense_resolutions where bank_transaction_id=tx.id and deleted_at is null) then raise exception '출금거래가 변경되거나 다른 결의에 연결됐습니다.'; end if;
     elsif r.payment_method='CORPORATE_CARD' then
       select * into ct from finance.corporate_card_transactions where id=r.corporate_card_transaction_id and organization_id=p_org for update;
       if not found or ct.amount<>r.amount or (ct.approved_at at time zone 'Asia/Seoul')::date<>r.expense_date or ct.linked_resolution_id is not null then raise exception '카드거래가 변경되거나 다른 결의에 연결됐습니다.'; end if;
     end if;
     -- Replace the pending reservation with its quick-spend record in this transaction.
     update approval.small_expenses set review_status='CONFIRMED' where id=r.id;
     insert into finance.quick_expense_records(organization_id,source_type,bank_transaction_id,corporate_card_transaction_id,payment_method,occurred_at,amount,counterparty,usage_description,budget_item,evidence_status,approval_skip_reason,direct_expense_decision,direct_expense_reasons,record_status,recorded_by_label)
      values(p_org,case r.payment_method when 'BANK_TRANSFER' then 'BANK_TRANSACTION' when 'CORPORATE_CARD' then 'CORPORATE_CARD' else 'MANUAL' end,
       r.bank_transaction_id,r.corporate_card_transaction_id,r.payment_method,r.expense_date::timestamp at time zone 'Asia/Seoul',r.amount,r.partner_name,r.description,b.budget_item,'GENERAL','소액지출 조합장 확인·확정','ALLOWED',array['소액지출 원본 '||r.id::text],'RECORDED',m.display_name) returning id into qid;
     update approval.small_expenses set review_status='CONFIRMED',confirmed_by=p_actor,confirmed_label=m.display_name,confirmed_at=now(),policy_limit=lim,quick_record_id=qid,revision=revision+1,updated_at=now() where id=r.id returning * into r;
   else
     update approval.small_expenses set review_status=case p_command when 'RETURN' then 'RETURNED' else 'CANCELLED' end,review_reason=reason,revision=revision+1,updated_at=now() where id=r.id returning * into r;
   end if;
   insert into approval.small_expense_audit(organization_id,expense_id,actor_id,actor_label,action,reason,before_data,after_data)
    values(p_org,r.id,p_actor,m.display_name,p_command,reason,old_row,to_jsonb(r));
 end loop;
 return '{}'::jsonb;
end;$$;

create or replace function finance.budget_assign_source(p_org uuid,p_actor uuid,p_data jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare m finance.reimbursement_members%rowtype;s record;a finance.budget_source_assignments%rowtype;l jsonb;b approval.budgets%rowtype;
 state text:=p_data->>'state'; lines jsonb:=p_data->'lines'; reason text:=trim(coalesce(p_data->>'reason','')); total numeric; covered numeric:=coalesce((p_data->>'covered_amount')::numeric,0);
 months date[]; d date; u record; old_data jsonb; before_months jsonb; after_months jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select * into m from finance.reimbursement_members where organization_id=p_org and user_id=p_actor and active;
 if not found or not (m.permissions&&array['APPROVE','ADMIN']) then raise exception '예산 배정 승인 권한이 필요합니다.'; end if;
 select * into s from finance.budget_sources(p_org) where source_kind=p_data->>'source_kind' and source_id=p_data->>'source_id';
 if not found then raise exception '원본 지출을 찾을 수 없습니다.'; end if;
 if p_data->>'signature' is distinct from s.signature then raise exception '원본이 변경됐습니다. 새로고침 후 확인해주세요.'; end if;
 select * into a from finance.budget_source_assignments where organization_id=p_org and source_kind=s.source_kind and source_id=s.source_id for update;
 if coalesce(a.revision,0)<>coalesce((p_data->>'revision')::int,0) then raise exception '다른 담당자가 먼저 수정했습니다. 새로고침해주세요.'; end if;
 old_data:=to_jsonb(a);
 select coalesce(jsonb_object_agg(month,entries),'{}'::jsonb) into before_months from (select month,jsonb_agg(to_jsonb(e) order by e.source_kind,e.source_id,e.budget_id,e.amount,e.state,e.paid_at) as entries from finance.budget_effective_entries(p_org)e group by month)t;
 if reason='' or state is null or state not in ('PENDING','RESERVED','USED','CANCELLED') or lines is null or jsonb_typeof(lines)<>'array' then raise exception '상태·배정내역·사유가 필요합니다.'; end if;
 if s.source_state='CANCELLED' or s.source_state='REVIEW' then raise exception '원본의 취소·조정 상태를 먼저 확인해주세요.'; end if;
 if state='PENDING' and s.source_state<>'PENDING' then raise exception '승인된 원본은 예약 또는 실제 사용으로 배정해주세요.'; end if;
 if state='USED' and not coalesce((p_data->>'evidence_verified')::boolean,false) then raise exception '실제 사용 증빙 확인이 필요합니다.'; end if;
 if state='USED' and (s.source_state<>'APPROVED' or s.source_kind='RESERVATION') then raise exception '승인 완료된 실제 사용분만 사용액으로 반영할 수 있습니다.'; end if;
 if s.source_kind='MANUAL' and state<>'USED' then raise exception '수기 집행액은 기존 기록과 대조한 뒤 사용액으로 배정해주세요.'; end if;
 if s.paid_at is not null and state<>'USED' then raise exception '이미 지급된 원본은 실제 사용 상태를 유지해야 합니다.'; end if;
 if state='CANCELLED' and not(m.permissions&&array['CLOSE','ADMIN']) then raise exception '예산 취소 권한이 필요합니다.'; end if;
 if s.source_kind<>'MANUAL' and covered<>0 then raise exception '수기 집행액만 중복 확인 금액을 지정할 수 있습니다.'; end if;
 if covered<>trunc(covered) then raise exception '중복 확인 금액은 정수여야 합니다.'; end if;
 if s.source_kind='MANUAL' then
 if covered>coalesce((select sum(e.amount) from finance.budget_effective_entries(p_org)e where e.budget_id=s.source_id::uuid and e.source_kind<>'MANUAL' and e.state='USED'),0) then raise exception '동일 예산항목에 확인된 기존 사용액보다 큰 금액을 중복으로 제외할 수 없습니다.'; end if;
 end if;
 if covered<0 then raise exception '중복 확인 금액은 음수일 수 없습니다.'; end if;
 select coalesce(sum((x->>'amount')::numeric),0) into total from jsonb_array_elements(lines)x;
 if total+covered<>s.amount then raise exception '배정액과 중복 확인 금액의 합계가 원본 금액과 일치해야 합니다.'; end if;
 for l in select * from jsonb_array_elements(lines) loop
   if nullif(l->>'amount','') is null or nullif(l->>'month','') is null or nullif(l->>'budget_id','') is null then raise exception '각 배정의 금액·귀속월·예산항목이 필요합니다.'; end if;
   if (l->>'amount')::numeric<=0 or (l->>'amount')::numeric<>trunc((l->>'amount')::numeric) then raise exception '배정 금액은 1원 이상의 정수여야 합니다.'; end if;
   d:=(l->>'month')::date;
   if extract(day from d)<>1 then raise exception '예산 귀속월은 월의 첫날이어야 합니다.'; end if;
   select * into b from approval.budgets where id=(l->>'budget_id')::uuid and organization_id=p_org and fiscal_year=extract(year from d) for update;
   if not found then raise exception '해당 귀속 연도의 예산항목이 아닙니다.'; end if;
   if s.source_kind='MANUAL' and b.id::text<>s.source_id then raise exception '수기 집행액은 원래 예산항목에 배정해주세요.'; end if;
   if state='USED' and s.source_kind<>'MANUAL' and (nullif(l->>'used_on','') is null or date_trunc('month',(l->>'used_on')::date)::date<>d or (l->>'used_on')::date>(now() at time zone 'Asia/Seoul')::date) then raise exception '실제 사용일과 예산 귀속월을 확인해주세요.'; end if;
   if not exists(select 1 from finance.reimbursement_periods where organization_id=p_org and month=d) then raise exception '배정할 월을 먼저 개설해주세요.'; end if;
 end loop;
 select array_agg(distinct (x->>'month')::date) into months from jsonb_array_elements(lines||coalesce(a.lines,'[]'::jsonb))x;
 if exists(select 1 from finance.reimbursement_periods where organization_id=p_org and month=any(months) and status='CLOSED') and not(m.permissions&&array['CLOSE','ADMIN']) then raise exception '마감된 월의 수정 권한이 필요합니다.'; end if;
 insert into finance.budget_source_assignments values(p_org,s.source_kind,s.source_id,state,lines,covered,s.amount,s.signature,coalesce(a.revision,0)+1,p_actor,reason,now())
 on conflict(organization_id,source_kind,source_id) do update set state=excluded.state,lines=excluded.lines,covered_amount=excluded.covered_amount,source_amount=excluded.source_amount,source_signature=excluded.source_signature,revision=excluded.revision,actor_id=excluded.actor_id,reason=excluded.reason,updated_at=now();

 select coalesce(jsonb_object_agg(month,entries),'{}'::jsonb) into after_months from (select month,jsonb_agg(to_jsonb(e) order by e.source_kind,e.source_id,e.budget_id,e.amount,e.state,e.paid_at) as entries from finance.budget_effective_entries(p_org)e group by month)t;
 select array_agg(distinct affected.changed_month) into months from (
 select unnest(months) as changed_month union select coalesce(prior_entry.key,next_entry.key)::date from jsonb_each(before_months) prior_entry full join jsonb_each(after_months) next_entry on prior_entry.key=next_entry.key where prior_entry.value is distinct from next_entry.value
 ) affected;
 if exists(select 1 from finance.reimbursement_periods where organization_id=p_org and month=any(months) and status='CLOSED') and not(m.permissions&&array['CLOSE','ADMIN']) then raise exception '연결된 원본의 마감 월도 변경되므로 마감 수정 권한이 필요합니다.'; end if;
 for b in select distinct x.* from jsonb_array_elements(lines) line
   join approval.budgets x on x.id=(line->>'budget_id')::uuid loop
   if state<>'CANCELLED' then perform finance.assert_annual_budget_capacity(p_org,b.id); end if;
 end loop;
 insert into finance.reimbursement_audit(organization_id,actor_id,action,reason,before_data,after_data)
 values(p_org,p_actor,'BUDGET_ASSIGNMENT',reason,old_data,p_data);
 for d in select unnest(months) loop
   if exists(select 1 from finance.reimbursement_periods where organization_id=p_org and month=d and status='CLOSED') then perform finance.reimbursement_snapshot(p_org,d,p_actor,reason); end if;
 end loop;
end;$$;

create or replace function finance.bank_draft_budget_preview(
  p_org uuid, p_actor uuid, p_from date, p_through date, p_only text, p_excluded text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  route_preview jsonb := finance.prepare_bank_draft_submissions(p_org,p_actor,p_from,p_through);
  result jsonb;
begin
  if coalesce(cardinality(p_excluded),0)>500 then raise exception '한 번에 검토할 제외 대상을 줄여줘.'; end if;
  with drafts as materialized (
    select r.id,r.budget_id,r.budget_month,r.expense_detail_id,r.total_payment_amount as amount,
      finance.expense_review_budget_month(r) as month_start,
      v as row_data, choice.budget_id as target_id, choice.budget_name, choice.detail_id, choice.detail_name,
      choice.account_id, a.id as allocation_id,a.account_title,
      nullif(r.resolution_data->>'vendorName','') as vendor, left(r.resolution_data->>'reason',500) as reason,
      left(bank.description,300) as bank_description,
      case
        when v->>'state' in ('RECORD_REVIEW','ACCOUNT_REVIEW','BANK_REVIEW') then v->>'state'
        when r.resolution_data->>'resolutionType' is distinct from 'SINGLE'
          or r.approval_document_id is not null or r.resolution_data->>'originalResolutionId' is not null
          or r.resolution_data->>'approvalRoute' not in ('SECRETARY_CHAIR','')
          or nullif(btrim(r.resolution_data->>'budgetOverReason'),'') is not null
          or exists(select 1 from finance.budget_source_assignments s where s.organization_id=p_org
            and s.source_kind='RESOLUTION' and s.source_id=r.id and s.state<>'CANCELLED')
          or (r.resolution_data->>'approvalPolicy' is not null or jsonb_array_length(bind.steps)<>0
            or exists(select 1 from jsonb_array_elements(coalesce(nullif(r.resolution_data->'history','null'),'[]')) h
              where h->>'actionType'='REQUESTED_APPROVAL')) and exists(
            select 1 from jsonb_array_elements(coalesce(nullif(r.resolution_data->'approvalLine','null'),'[]')) step
            where not coalesce((step->>'order',step->>'approver',step->>'role') in
              (('1','장현제','회계검토'),('2','안동연','최종결재')),false)
              or step->>'status' is distinct from '대기')
          then 'RECORD_REVIEW'
        when exists(select 1 from jsonb_array_elements(bind.steps) step
          left join finance.reimbursement_members m on m.organization_id=p_org and m.user_id::text=step->>'approver_user_id'
          where m.active is distinct from true or not (m.permissions && array['ADMIN','APPROVE'])
            or (step->>'order',m.display_name,step#>>'{legacy_step,role}',step#>>'{legacy_step,approver}') not in
              (('1','장현제','회계검토','장현제'),('2','안동연','최종결재','안동연')))
          or not exists(select 1 from finance.reimbursement_members m where m.organization_id=p_org and m.active
            and m.display_name='장현제' and m.permissions && array['ADMIN','APPROVE'])
          or not exists(select 1 from finance.reimbursement_members m where m.organization_id=p_org and m.active
            and m.display_name='안동연' and m.permissions && array['ADMIN','APPROVE']) then 'ACCOUNT_REVIEW'
        when bank.matches is distinct from true then 'BANK_REVIEW'
        when r.resolution_data->>'directExpenseDecision'='REQUIRED' then 'GOVERNANCE_REVIEW'
        when r.resolution_data->>'evidenceStatus'='NONE' and exists(
          select 1 from finance.expense_compliance_settings s where s.organization_id=p_org
            and (not s.allow_no_evidence_approval or s.no_evidence_approver_role not in ('','최종결재'))) then 'EVIDENCE_REVIEW'
        when exists(select 1 from finance.reimbursement_periods p where p.organization_id=p_org and p.status='CLOSED'
          and p.month in (finance.expense_review_budget_month(r),date_trunc('month',r.accounting_date)::date)) then 'MONTH_REVIEW'
        when a.amount is distinct from r.total_payment_amount
          or (select count(*) from finance.expense_account_allocations aa where aa.resolution_id=r.id)<>1
          or jsonb_array_length(coalesce(nullif(r.resolution_data->'accountAllocations','null'),'[]'))<>1
          or r.resolution_data#>>'{accountAllocations,0,id}' is distinct from a.id
          or r.resolution_data#>>'{accountAllocations,0,accountTitle}' is distinct from a.account_title
          or (case when r.resolution_data#>>'{accountAllocations,0,amount}' ~ '^[0-9]+([.][0-9]+)?$'
              then (r.resolution_data#>>'{accountAllocations,0,amount}')::numeric end) is distinct from a.amount
          or r.total_payment_amount<=0 then 'ALLOCATION_REVIEW'
        when choice.matches>1 then 'CLASSIFICATION_REVIEW'
        when choice.matches is distinct from 1 then 'BUDGET_REVIEW'
      end as review
    from jsonb_array_elements(route_preview->'rows') v
    join finance.expense_resolutions r on r.id=v->>'id' and r.organization_id=p_org
    join finance.expense_authorization_bindings bind on bind.resolution_id=r.id and bind.organization_id=p_org
    left join finance.expense_account_allocations a on a.resolution_id=r.id and a.id=r.resolution_data#>>'{accountAllocations,0,id}'
    left join lateral (
      select c.*,count(*) over() as matches
      from finance.expense_review_classification_choices(r) c
      where c.account_name=a.account_title
        and (nullif(r.resolution_data->>'correctedAccountSubjectId','') is null
          or c.account_id::text=r.resolution_data->>'correctedAccountSubjectId')
        and (r.budget_id is null or c.budget_id=r.budget_id)
        and (r.expense_detail_id is null or c.detail_id=r.expense_detail_id)
        and (r.expense_detail_id is not null or nullif(btrim(r.resolution_data->>'operationExpenseDetail'),'') is null
          or btrim(r.resolution_data->>'operationExpenseDetail')=c.detail_name)
      order by c.budget_id,c.detail_id,c.account_id limit 1
    ) choice on true
    left join lateral (
      select count(*)>0 and sum(bt.withdrawal_amount)=r.total_payment_amount
        and max(source_date.day)=r.actual_expense_date::text
        and min(left(source_date.day,7))=max(left(source_date.day,7))
        and not exists(select 1 from jsonb_array_elements(coalesce(nullif(r.resolution_data->'bankTransactions','null'),'[]')) link
          where not exists(select 1 from finance.expense_resolution_bank_transactions saved
            where saved.organization_id=p_org and saved.resolution_id=r.id and saved.bank_transaction_id::text=link->>'id'
              and saved.amount=case when link->>'amount' ~ '^[0-9]+([.][0-9]+)?$' then (link->>'amount')::numeric end
              and saved.transaction_date::text=link->>'transactionDate'))
        and bool_and(bt.id is not null and bt.withdrawal_amount>0 and coalesce(bt.deposit_amount,0)=0
          and coalesce(nullif(bt.transaction_kind,''),'출금')='출금'
          and not exists(select 1 from finance.expense_resolutions other where other.organization_id=p_org
            and other.deleted_at is null and other.id<>r.id and other.bank_transaction_id=ids.id)
          and not exists(select 1 from finance.expense_resolution_bank_transactions other where other.organization_id=p_org
            and other.resolution_id<>r.id and other.bank_transaction_id=ids.id)
          and (linked.bank_transaction_id is null or (linked.amount=bt.withdrawal_amount and linked.transaction_date::text=source_date.day)))
        as matches,
        string_agg(distinct bt.description,' · ' order by bt.description) as description
      from (select r.bank_transaction_id as id where r.bank_transaction_id is not null
        union select l.bank_transaction_id from finance.expense_resolution_bank_transactions l
          where l.organization_id=p_org and l.resolution_id=r.id) ids
      left join finance.bank_transactions bt on bt.id=ids.id and bt.organization_id=p_org and bt.deleted_at is null
      left join finance.expense_resolution_bank_transactions linked on linked.resolution_id=r.id and linked.bank_transaction_id=ids.id
      cross join lateral (select coalesce(nullif(left(bt.raw_payload->>'transaction_date',10),''),
        ((bt.transacted_at at time zone 'Asia/Seoul')::date)::text) as day) source_date
    ) bank on true
    where p_only is null or r.id=p_only
  ), entries as materialized (
    select * from finance.annual_budget_entries(p_org)
  ), reviewed as materialized (
    select d.*,eligible.can_exclude,eligible.can_exclude and coalesce(d.id=any(p_excluded),false) as excluded
    from drafts d cross join lateral (
      select d.review is null and d.budget_id is null and not exists(
        select 1 from entries e where e.source_kind='RESOLUTION' and e.source_id=d.id
      ) as can_exclude
    ) eligible
  ), proposal as materialized (
    select d.*,case when not exists(
      select 1 from entries e where e.source_kind='RESOLUTION' and e.source_id=d.id
        and e.budget_id=d.target_id and e.month=d.month_start and e.amount=d.amount
    ) then d.amount else 0 end as additional
    from reviewed d where d.review is null and not d.excluded
  ), monthly as (
    select d.target_id,d.month_start,coalesce(sum(p.additional),0) as additional,count(p.id) as draft_count
    from reviewed d left join proposal p on p.id=d.id where d.review is null
    group by d.target_id,d.month_start
  ), yearly as (
    select target_id,sum(additional) as additional from monthly group by target_id
  ), capacity as materialized (
    select b.id,b.budget_item,m.month_start,m.draft_count,
      b.monthly_amount+approval.budget_adjustment_net(b.id,m.month_start) as monthly_limit,
      b.approved_amount+approval.budget_adjustment_net(b.id,null) as annual_limit,
      coalesce(sum(e.amount) filter(where e.month=m.month_start),0) as monthly_load,
      coalesce(sum(e.amount) filter(where e.month=m.month_start and e.state='USED'),0) as monthly_used,
      coalesce(sum(e.amount) filter(where e.month=m.month_start and e.state='RESERVED'),0) as monthly_reserved,
      coalesce(sum(e.amount) filter(where e.month=m.month_start and e.state='PENDING'),0) as monthly_pending,
      coalesce(sum(e.amount),0) as annual_load,m.additional as month_additional,y.additional as year_additional
    from monthly m join yearly y on y.target_id=m.target_id
    join approval.budgets b on b.id=m.target_id and b.organization_id=p_org
    left join entries e on e.budget_id=b.id
    group by b.id,m.month_start,m.draft_count,m.additional,y.additional
  ), balances as materialized (
    select c.*,monthly_limit-monthly_load-month_additional as month_after,
      annual_limit-annual_load-year_additional as year_after from capacity c
  ), shortage as materialized (
    select b.*,greatest(-year_after,0) as amount,
      change.id as adjustment_id,change.adjustment_no,change.status as adjustment_status
    from balances b left join lateral (
      select a.id,a.adjustment_no,a.status from approval.budget_adjustments a
      where a.organization_id=p_org and a.target_budget_id=b.id
        and (a.status in ('DRAFT','SUBMITTED') or (a.effective_month=b.month_start and a.status='REJECTED'))
      order by (a.status in ('DRAFT','SUBMITTED')) desc,a.updated_at desc,a.id limit 1
    ) change on true where b.year_after<0
  )
  select jsonb_build_object('date',route_preview->>'date','prepared',0,
    'rows',coalesce((select jsonb_agg(d.row_data||jsonb_build_object(
      'state',coalesce(d.review,case when d.excluded then 'BUDGET_EXCLUDED' when s.id is not null then 'BUDGET_SHORTAGE'
        when d.row_data->>'state'='READY' and d.expense_detail_id is not distinct from d.detail_id then 'READY' else 'PREPARE' end),
      'reviewDetail',case when d.review is null then jsonb_build_object(
        'amount',d.amount,'accountTitle',d.account_title,'detailName',d.detail_name,'vendor',d.vendor,
        'reason',d.reason,'bankDescription',d.bank_description,'canExclude',d.can_exclude,
        'evidenceCount',(select count(*) from finance.expense_resolution_evidence e where e.resolution_id=d.id)) end,
      'budget',case when d.review is null then jsonb_build_object('id',d.target_id,'name',d.budget_name,
        'month',d.month_start,'detailId',d.detail_id,'detailName',d.detail_name,'accountId',d.account_id,
        'allocationId',d.allocation_id,'remaining',b.year_after,
        'monthlyLimit',b.monthly_limit,'annualLimit',b.annual_limit,
        'monthlyUsed',b.monthly_used,'monthlyReserved',b.monthly_reserved,'monthlyPending',b.monthly_pending,
        'monthlyAdditional',b.month_additional,
        'linkNeeded',d.budget_id is distinct from d.target_id or d.expense_detail_id is distinct from d.detail_id
          or d.budget_month is distinct from d.month_start) end)
      order by d.row_data->>'date',d.row_data->>'number',d.id)
      from reviewed d left join balances b on b.id=d.target_id and b.month_start=d.month_start
      left join shortage s on s.id=b.id and s.month_start=b.month_start),'[]'),
    'shortages',coalesce((select jsonb_agg(jsonb_build_object('budgetId',s.id,'budgetName',s.budget_item,
      'month',s.month_start,'amount',s.amount,'monthlyShortage',0,
      'annualShortage',greatest(0,-s.year_after),'draftCount',s.draft_count,
      'monthlyLimit',s.monthly_limit,'monthlyLoad',s.monthly_load,'annualLimit',s.annual_limit,'annualLoad',s.annual_load,'additional',s.year_additional,
      'adjustmentId',s.adjustment_id,'adjustmentNumber',s.adjustment_no,'adjustmentStatus',s.adjustment_status,
      'reflected',coalesce((select jsonb_agg(jsonb_build_object('id',e.source_kind||':'||e.source_id,
        'resolutionId',r.id,'number',r.resolution_no,'title',coalesce(r.subject,e.title),'amount',e.amount,'state',e.state)
        order by e.amount desc,e.source_kind,e.source_id)
        from entries e left join finance.expense_resolutions r on e.source_kind='RESOLUTION'
          and r.id=e.source_id and r.organization_id=p_org
        where e.budget_id=s.id),'[]'),
      'sources',funding.sources) order by s.month_start,s.budget_item,s.id)
      from (select distinct on (id) * from shortage order by id,month_start) s cross join lateral (
        select coalesce(jsonb_agg(jsonb_build_object('id',donor.id,'name',donor.budget_item,
          'type',case when donor.is_reserve then 'RESERVE_USE' else 'TRANSFER' end,
          'monthlyAvailable',donor.month_available,'annualAvailable',donor.year_available)
          order by donor.is_reserve desc,donor.budget_item,donor.id),'[]') as sources
        from (select b.id,b.budget_item,coalesce(b.budget_code='OPERATING-RESERVE',false) or b.budget_item='예비비' as is_reserve,
          b.monthly_amount+approval.budget_adjustment_net(b.id,s.month_start)
            -coalesce(sum(e.amount) filter(where e.month=s.month_start),0) as month_available,
          b.approved_amount+approval.budget_adjustment_net(b.id,null)-coalesce(sum(e.amount),0) as year_available
          from approval.budgets b left join entries e on e.budget_id=b.id
          where b.organization_id=p_org and b.fiscal_year=extract(year from s.month_start) and b.id<>s.id
            and (b.mapping_status='CONFIRMED' or b.budget_code='OPERATING-RESERVE' or b.budget_item='예비비')
          group by b.id) donor
        where donor.year_available>=s.amount
      ) funding),'[]')) into result;
  return result;
end $$;

create or replace function finance.amend_expense_accounting_review(
  p_org uuid,p_actor uuid,p_id text,p_version integer,p_reason text,p_patch jsonb,p_key text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  source finance.expense_resolutions;
  prior finance.expense_authorization_operations;
  classification record;
  month_start date;
  allocation jsonb;
  budget_row jsonb;
  used_amount numeric;
  expected_amount numeric;
  remaining_amount numeric;
  usage_rate numeric;
  before_data jsonb;
  after_data jsonb;
  changes jsonb := '[]';
  blocked text;
  field text;
  next_value text;
  item_group text;
  item_field text;
  item_id text;
  item_row jsonb;
  item_patch jsonb;
  op_hash text;
  changed_at timestamptz := clock_timestamp();
  previous_org text := current_setting('finance.legacy_expense_command_org',true);
  previous_id text := current_setting('finance.legacy_expense_command_id',true);
begin
  member := finance.workflow_actor(p_org,p_actor);
  if not exists(select 1 from core.organizations where id=p_org and status='active') then
    raise exception '활성 조직이 아니야.';
  end if;
  p_reason := btrim(coalesce(p_reason,''));
  if char_length(p_reason) not between 2 and 500 or coalesce(char_length(p_key),0) not between 1 and 200
    or p_version is null or jsonb_typeof(p_patch) is distinct from 'object'
    or p_patch - array['subject','reason','memo','itemNames','itemPurposes','classification'] <> '{}' then
    raise exception '보완 사유와 변경할 항목을 확인해줘.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  if p_patch ? 'classification' then perform pg_advisory_xact_lock(hashtextextended(p_org::text,0)); end if;
  op_hash := md5(jsonb_build_array(p_id,p_version,p_reason,p_patch)::text);
  select * into prior from finance.expense_authorization_operations where organization_id=p_org and operation_key=p_key;
  if found then
    if prior.actor_id<>p_actor or prior.command<>'AMEND_ACCOUNTING_REVIEW' or prior.input_hash<>op_hash then
      raise exception '처리키가 다른 요청에 사용됐어.';
    end if;
    return prior.result;
  end if;
  select * into source from finance.expense_resolutions where id=p_id and organization_id=p_org and deleted_at is null for update;
  if not found then raise exception '지출결의서를 찾을 수 없어.'; end if;
  if finance.assert_expense_accounting_reviewer(source,p_actor)<>p_version then
    raise exception '문서 또는 결재선이 변경됐어. 상세 화면을 다시 열어줘.';
  end if;

  before_data := source.resolution_data;
  if trim(member.display_name) ~ '^장현제([[:space:]]|$)' and
    coalesce((before_data#>>'{approvalPolicy,referenceDate}')::date,date '0001-01-01')<date '2026-07-01' then
    raise exception '장현제 이사의 결재 기준일을 먼저 확인해줘.';
  end if;
  after_data := before_data;
  perform set_config('finance.legacy_expense_command_org',p_org::text,true);
  perform set_config('finance.legacy_expense_command_id',p_id,true);
  foreach field in array array['subject','reason','memo'] loop
    if not p_patch ? field then continue; end if;
    next_value := btrim(p_patch->>field);
    if jsonb_typeof(p_patch->field) is distinct from 'string' or char_length(next_value)>(case when field='subject' then 60 else 4000 end)
      or (field<>'memo' and next_value='') then raise exception '보완할 문구를 확인해줘.'; end if;
    if coalesce(before_data->>field,'')=next_value then continue; end if;
    changes := changes || jsonb_build_array(jsonb_build_object('label',case field when 'subject' then '건명' when 'reason' then '업무목적' else '내부메모' end,
      'before',coalesce(before_data->>field,''),'after',next_value));
    after_data := jsonb_set(after_data,array[field],to_jsonb(next_value));
  end loop;

  item_group := case when before_data->>'resolutionType'='BATCH' then 'expenseItems' else 'singleItems' end;
  foreach field in array array['itemNames','itemPurposes'] loop
    if not p_patch ? field then continue; end if;
    item_patch := p_patch->field;
    if jsonb_typeof(item_patch) is distinct from 'object' or (field='itemPurposes' and item_group<>'expenseItems') then
      raise exception '보완할 지출 항목을 확인해줘.';
    end if;
    item_field := case when field='itemPurposes' then 'businessPurpose' when item_group='expenseItems' then 'itemTitle' else 'itemName' end;
    for item_id in select jsonb_object_keys(item_patch) loop
      select value into item_row from jsonb_array_elements(after_data->item_group) where value->>'id'=item_id;
      next_value := btrim(item_patch->>item_id);
      if not found or jsonb_typeof(item_patch->item_id) is distinct from 'string' or char_length(next_value) not between 1 and 4000 then
        raise exception '보완할 지출 항목을 확인해줘.';
      end if;
      if coalesce(item_row->>item_field,'')=next_value then continue; end if;
      changes := changes || jsonb_build_array(jsonb_build_object(
        'label',concat(coalesce(item_row->>'itemTitle',item_row->>'itemName'),' · ',case when field='itemPurposes' then '업무목적' else '품목명' end),
        'before',coalesce(item_row->>item_field,''),'after',next_value));
      after_data := jsonb_set(after_data,array[item_group],(
        select jsonb_agg(case when item->>'id'=item_id then item||jsonb_build_object(item_field,next_value) else item end order by ord)
        from jsonb_array_elements(after_data->item_group) with ordinality as rows(item,ord)
      ));
      update finance.expense_resolution_items set item_data=item_data||jsonb_build_object(item_field,next_value),updated_at=changed_at
        where resolution_id=p_id and id=item_id;
      if item_group='expenseItems' then
        update finance.expense_detail_transactions set
          item_name=case when field='itemNames' then next_value else item_name end,
          business_purpose=case when field='itemPurposes' then next_value else business_purpose end,updated_at=changed_at
          where resolution_id=p_id and id=item_id and deleted_at is null;
        if jsonb_typeof(after_data->'pettyCashTransactions')='array' then
          after_data := jsonb_set(after_data,'{pettyCashTransactions}',coalesce((
            select jsonb_agg(case when item->>'id'=item_id then item||jsonb_build_object(
              case when field='itemNames' then 'item' else 'businessPurpose' end,next_value) else item end order by ord)
            from jsonb_array_elements(after_data->'pettyCashTransactions') with ordinality as rows(item,ord)
          ),'[]'));
        end if;
      end if;
    end loop;
  end loop;

  if p_patch ? 'classification' then
    if jsonb_typeof(p_patch->'classification') is distinct from 'object'
      or (p_patch->'classification') - array['accountId','budgetId','detailId'] <> '{}' then
      raise exception '계정과목과 예산 세부항목만 변경할 수 있어.';
    end if;
    blocked := finance.expense_review_classification_block(source);
    if blocked is not null then raise exception '%',blocked; end if;
    select * into classification from finance.expense_review_classification_choices(source) c
      where c.account_id::text=p_patch#>>'{classification,accountId}' and c.budget_id::text=p_patch#>>'{classification,budgetId}'
        and c.detail_id::text=p_patch#>>'{classification,detailId}';
    if not found then raise exception '유효한 계정과목과 연결된 공식 예산 세부항목을 선택해줘.'; end if;
    month_start := finance.expense_review_budget_month(source);
    if source.budget_id is distinct from classification.budget_id or source.expense_detail_id is distinct from classification.detail_id
      or coalesce(before_data->'accountAllocations'->0->>'accountTitle',before_data->>'representativeAccountTitle','') is distinct from classification.account_name
      or (before_data->>'correctedAccountSubjectId') is distinct from classification.account_id::text then
      changes := changes || jsonb_build_array(jsonb_build_object('label','계정과목 · 예산 · 세부항목',
        'before',concat_ws(' · ',coalesce(before_data->'accountAllocations'->0->>'accountTitle',before_data->>'representativeAccountTitle'),before_data->>'budgetItem',before_data->>'operationExpenseDetail'),
        'after',concat_ws(' · ',classification.account_name,classification.budget_name,classification.detail_name)));
    end if;
    after_data := after_data || jsonb_build_object('correctedAccountSubjectId',classification.account_id,
      'representativeAccountTitle',classification.account_name,'budgetId',classification.budget_id,'budgetMonth',month_start,
      'budgetItem',classification.budget_name,'expenseDetailId',classification.detail_id,'operationExpenseDetail',classification.detail_name);

    allocation := after_data->'accountAllocations'->0;
    if item_group='singleItems' or allocation is not null then
      if allocation is not null and (allocation->>'amount')::numeric is distinct from source.total_payment_amount then
        raise exception '기존 계정 배분 금액을 먼저 확인해줘.';
      end if;
      allocation := coalesce(allocation,jsonb_build_object('id',gen_random_uuid()::text,'description',''))
        || jsonb_build_object('accountTitle',classification.account_name,'budgetItem',classification.budget_name,'amount',source.total_payment_amount::text);
      if exists(select 1 from finance.expense_account_allocations a where a.resolution_id=p_id
        and (a.id<>allocation->>'id' or a.amount<>source.total_payment_amount)) then
        raise exception '저장된 계정 배분과 결의 금액을 먼저 확인해줘.';
      end if;
      insert into finance.expense_account_allocations(id,resolution_id,account_title,budget_item,amount,description,allocation_data,updated_at)
        values(allocation->>'id',p_id,classification.account_name,classification.budget_name,source.total_payment_amount,allocation->>'description',allocation,changed_at)
        on conflict(id) do update set account_title=excluded.account_title,budget_item=excluded.budget_item,
          allocation_data=excluded.allocation_data,updated_at=excluded.updated_at where expense_account_allocations.resolution_id=p_id;
      if not found then raise exception '저장된 계정 배분이 결의서와 일치하지 않아.'; end if;
      after_data := jsonb_set(after_data,'{accountAllocations}',jsonb_build_array(allocation));
    end if;

    -- Read the official projection with the new classification so the current request is counted once.
    update finance.expense_resolutions set budget_id=classification.budget_id,budget_month=month_start,
      expense_detail_id=classification.detail_id,resolution_data=after_data where id=p_id;
    select entry into budget_row from jsonb_array_elements(finance.reimbursement_budget_rows(p_org,month_start)) entry
      where entry->>'id'=classification.budget_id::text;
    if budget_row is null then raise exception '보완 후 공식 예산 집계를 확인하지 못했어.'; end if;
    used_amount := (budget_row->>'quick_amount')::numeric+(budget_row->>'personal_amount')::numeric
      +(budget_row->>'resolution_amount')::numeric+(budget_row->>'manual_amount')::numeric;
    expected_amount := used_amount+(budget_row->>'reserved_amount')::numeric+(budget_row->>'pending_amount')::numeric;
    remaining_amount := (budget_row->>'monthly_amount')::numeric-expected_amount;
    usage_rate := coalesce(round(100*expected_amount/nullif((budget_row->>'monthly_amount')::numeric,0),1),0);
    after_data := after_data || jsonb_build_object('budgetSnapshot',jsonb_build_object(
      'budgetId',classification.budget_id,'budgetPeriod',to_char(month_start,'YYYY-MM'),'calculationBasis',classification.budget_name,
      'budgetCheckStatus',case when usage_rate>=90 then '주의' else '정상' end,
      'currentRequestAmount',source.total_payment_amount,'currentAnnualBudgetAmount',budget_row->'approved_amount',
      'monthlyBudgetAmount',budget_row->'monthly_amount','paymentWaitingAmount',budget_row->'reserved_amount',
      'pendingApprovalAmount',budget_row->'pending_amount','previousAnnualBudgetAmount',0,'usedAmount',used_amount,
      'annualUsedAmount',budget_row->'annual_used_amount','annualReservedAmount',budget_row->'annual_reserved_amount',
      'annualPendingAmount',budget_row->'annual_pending_amount',
      'annualRemainingAmount',(budget_row->>'approved_amount')::numeric-(budget_row->>'annual_used_amount')::numeric
        -(budget_row->>'annual_reserved_amount')::numeric-(budget_row->>'annual_pending_amount')::numeric,
      'budgetUsageRate',usage_rate,'expectedUsedAmount',expected_amount,'remainingBudgetAmount',remaining_amount
    ));
    if item_group='expenseItems' then
      item_patch := jsonb_build_object('accountTitle',classification.account_name,'budgetItem',classification.budget_name,
        'allocatedBudget',(budget_row->>'monthly_amount')::numeric,'executedAmount',used_amount,'remainingBudget',remaining_amount,
        'overBudgetAmount',0,'overBudgetReason','','budgetStatus','NORMAL');
      after_data := jsonb_set(after_data,'{expenseItems}',(
        select jsonb_agg(item||item_patch order by ord) from jsonb_array_elements(after_data->'expenseItems') with ordinality as rows(item,ord)
      ));
      update finance.expense_resolution_items set item_data=item_data||item_patch,updated_at=changed_at
        where resolution_id=p_id and item_kind='BATCH';
      update finance.expense_detail_transactions set account_title=classification.account_name,updated_at=changed_at
        where resolution_id=p_id and deleted_at is null;
      if jsonb_typeof(after_data->'pettyCashTransactions')='array' then
        after_data := jsonb_set(after_data,'{pettyCashTransactions}',coalesce((select jsonb_agg(item||jsonb_build_object(
          'accountTitle',classification.account_name) order by ord)
          from jsonb_array_elements(after_data->'pettyCashTransactions') with ordinality as rows(item,ord)),'[]'));
      end if;
    end if;
  end if;

  if changes='[]' then raise exception '변경된 항목이 없어.'; end if;
  after_data := after_data || jsonb_build_object('history',coalesce(nullif(before_data->'history','null'),'[]')||jsonb_build_array(
    jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','회계검토 중 보완',
      'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
      'actorName',member.display_name,'actorTitle','','comment',p_reason,'changes',changes)
  ));
  update finance.expense_resolutions set subject=after_data->>'subject',resolution_data=after_data,updated_at=changed_at
    where id=p_id returning resolution_data into after_data;
  update finance.expense_authorization_bindings set version=version+1 where organization_id=p_org and resolution_id=p_id;
  insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
    values(p_id,'AMEND_ACCOUNTING_REVIEW',member.display_name,p_actor,before_data,after_data);
  insert into finance.expense_authorization_operations(organization_id,operation_key,actor_id,command,input_hash,result)
    values(p_org,p_key,p_actor,'AMEND_ACCOUNTING_REVIEW',op_hash,after_data);
  perform set_config('finance.legacy_expense_command_org',coalesce(previous_org,''),true);
  perform set_config('finance.legacy_expense_command_id',coalesce(previous_id,''),true);
  return after_data;
end $$;

-- Update installations that already provide the approved-expense correction workflow.
do $annual_approved_correction$
begin
  if to_regprocedure('finance.correct_approved_expense_resolution(uuid,uuid,text,integer,text,jsonb,text)') is not null then
    execute $correction_definition$
create or replace function finance.correct_approved_expense_resolution(
  p_org uuid, p_actor uuid, p_id text, p_revision integer, p_reason text, p_patch jsonb, p_key text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  source finance.expense_resolutions;
  prior finance.expense_authorization_operations;
  voucher finance.vouchers;
  classification record;
  allocation jsonb;
  batch_item jsonb;
  field text;
  next_value text;
  blocked text;
  target_month date;
  budget_row jsonb;
  used_amount numeric;
  expected_amount numeric;
  remaining_amount numeric;
  usage_rate numeric;
  before_lines jsonb;
  after_lines jsonb;
  before_data jsonb;
  after_data jsonb;
  item_purposes jsonb;
  changes jsonb := '[]';
  revision integer;
  op_hash text;
  changed_at timestamptz := clock_timestamp();
  previous_org text := current_setting('finance.legacy_expense_command_org', true);
  previous_id text := current_setting('finance.legacy_expense_command_id', true);
  previous_voucher text := current_setting('finance.accounting_voucher', true);
begin
  member := finance.workflow_actor(p_org,p_actor);
  if not exists (select 1 from core.organizations where id=p_org and status='active') then
    raise exception '활성 조직이 아니야.';
  end if;
  p_reason := btrim(coalesce(p_reason,''));
  if char_length(p_reason) not between 2 and 500 or coalesce(char_length(p_key),0) not between 1 and 200
    or p_revision is null or p_revision < 0 or jsonb_typeof(p_patch) is distinct from 'object'
    or p_patch - array['subject','reason','memo','itemPurposes','classification'] <> '{}' then
    raise exception '정정 사유와 수정할 항목을 확인해줘.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  op_hash := md5(jsonb_build_array(p_id,p_revision,p_reason,p_patch)::text);
  select * into prior from finance.expense_authorization_operations where organization_id=p_org and operation_key=p_key;
  if found then
    if prior.actor_id<>p_actor or prior.command<>'CORRECT_APPROVED' or prior.input_hash<>op_hash then
      raise exception '처리키가 다른 정정에 사용됐어.';
    end if;
    return prior.result;
  end if;
  select * into source from finance.expense_resolutions
    where organization_id=p_org and id=p_id and deleted_at is null for update;
  if not found or source.approval_status is distinct from '승인완료'
    or source.resolution_data->>'approvalStatus' is distinct from '승인완료'
    or source.expense_kind='PETTY_CASH_BATCH' or source.resolution_data->>'expenseKind'='PETTY_CASH_BATCH'
    or source.resolution_data->>'creationSource'='SMALL_EXPENSE'
    or source.resolution_data->>'approvalSkipReason'='소액경비 일괄결의' then
    raise exception '정정할 수 있는 승인완료 지출결의서를 찾을 수 없어.';
  end if;
  if not ('ADMIN'=any(member.permissions)) and not (
    member.permissions && array['APPROVE','PAY'] and exists (
      select 1 from finance.expense_authorization_bindings b
      where b.resolution_id=p_id and b.organization_id=p_org and b.author_user_id=p_actor
    )
  ) then raise exception '연결된 작성자 또는 관리자만 정정할 수 있어.'; end if;
  before_data := source.resolution_data;
  revision := coalesce((before_data->>'correctionRevision')::integer, 0);
  if revision<>p_revision then raise exception '다른 담당자가 먼저 정정했어. 상세 화면을 다시 열어줘.'; end if;
  after_data := before_data;
  for field in select unnest(array['subject','reason','memo']) loop
    if not (p_patch ? field) then continue; end if;
    next_value := btrim(p_patch->>field);
    if jsonb_typeof(p_patch->field) is distinct from 'string'
      or char_length(next_value)>(case when field='subject' then 60 else 4000 end)
      or (field<>'memo' and next_value='') then raise exception '정정할 문구를 확인해줘.'; end if;
    if coalesce(before_data->>field,'') is distinct from next_value then
      changes := changes || jsonb_build_array(jsonb_build_object(
        'label', case field when 'subject' then '건명' when 'reason' then '업무목적' else '내부메모' end,
        'before', coalesce(before_data->>field,''), 'after', next_value));
      after_data := jsonb_set(after_data,array[field],to_jsonb(next_value));
    end if;
  end loop;
  perform set_config('finance.legacy_expense_command_org',p_org::text,true);
  perform set_config('finance.legacy_expense_command_id',p_id,true);

  if p_patch ? 'itemPurposes' then
    item_purposes := p_patch->'itemPurposes';
    if jsonb_typeof(item_purposes) is distinct from 'object'
      or before_data->>'resolutionType' is distinct from 'BATCH' then raise exception '일괄결의 항목을 확인해줘.'; end if;
    for field in select jsonb_object_keys(item_purposes) loop
      select item into batch_item from jsonb_array_elements(before_data->'expenseItems') item where item->>'id'=field;
      next_value := btrim(item_purposes->>field);
      if not found or jsonb_typeof(item_purposes->field) is distinct from 'string'
        or char_length(next_value) not between 1 and 4000 then raise exception '일괄결의 항목의 업무목적을 확인해줘.'; end if;
      if coalesce(batch_item->>'businessPurpose','')=next_value then continue; end if;
      changes := changes || jsonb_build_array(jsonb_build_object(
        'label', concat(batch_item->>'itemNo','행 업무목적'),
        'before', coalesce(nullif(batch_item->>'businessPurpose',''),before_data->>'reason',''), 'after', next_value));
      update finance.expense_resolution_items set item_data=item_data||jsonb_build_object('businessPurpose',next_value),
        updated_at=changed_at where id=field and resolution_id=p_id and item_kind='BATCH';
      update finance.expense_detail_transactions set business_purpose=next_value, updated_at=changed_at
        where id=field and resolution_id=p_id and deleted_at is null;
    end loop;
    for field in select unnest(array['expenseItems','pettyCashTransactions']) loop
      if jsonb_typeof(after_data->field)='array' then
        after_data := jsonb_set(after_data,array[field],(
          select coalesce(jsonb_agg(
            case when item_purposes ? (item->>'id') then item||jsonb_build_object(
              'businessPurpose',btrim(item_purposes->>(item->>'id'))) else item end order by ord
          ),'[]') from jsonb_array_elements(after_data->field) with ordinality as rows(item,ord)
        ));
      end if;
    end loop;
  end if;

  if p_patch ? 'classification' then
    if not ('ADMIN'=any(member.permissions)) then raise exception '계정·예산 정정은 관리자만 할 수 있어.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
    blocked := finance.expense_correction_account_block(source);
    if blocked is not null then raise exception '%',blocked; end if;
    select * into classification from finance.expense_correction_account_choices(source) c
      where c.account_id::text=p_patch->'classification'->>'accountId'
        and c.budget_id::text=p_patch->'classification'->>'budgetId'
        and c.detail_id::text=p_patch->'classification'->>'detailId';
    if not found then raise exception '조합에서 사용 중인 계정과 확정된 예산·세부항목을 선택해줘.'; end if;
    target_month := finance.expense_correction_month(source);
    allocation := before_data->'accountAllocations'->0;
    if allocation is not null and (allocation->>'amount')::numeric is distinct from source.total_payment_amount then
      raise exception '기존 계정 배분과 결의서 금액을 확인해줘.';
    end if;
    allocation := coalesce(allocation,jsonb_build_object('id',gen_random_uuid()::text,'description',''))
      || jsonb_build_object('accountTitle',classification.account_name,'budgetItem',classification.budget_name,
        'amount',source.total_payment_amount::text);
    changes := changes || jsonb_build_array(jsonb_build_object(
      'label','계정과목 · 예산 · 세부항목',
      'before',concat_ws(' · ',before_data->'accountAllocations'->0->>'accountTitle',before_data->>'budgetItem',before_data->>'operationExpenseDetail'),
      'after',concat_ws(' · ',classification.account_name,classification.budget_name,classification.detail_name)));
    after_data := after_data || jsonb_build_object(
      'correctedAccountSubjectId',classification.account_id, 'representativeAccountTitle',classification.account_name,
      'budgetId',classification.budget_id,'budgetMonth',target_month,'budgetItem',classification.budget_name,
      'expenseDetailId',classification.detail_id,'operationExpenseDetail',classification.detail_name,
      'accountAllocations',jsonb_build_array(allocation)
    );
    if exists (select 1 from finance.expense_account_allocations a
      where a.resolution_id=p_id and (a.id<>allocation->>'id' or a.amount<>source.total_payment_amount)) then
      raise exception '저장된 계정 배분을 결의서와 먼저 대조해줘.';
    end if;
    insert into finance.expense_account_allocations(id,resolution_id,account_title,budget_item,amount,description,allocation_data,updated_at)
      values(allocation->>'id',p_id,classification.account_name,classification.budget_name,
        source.total_payment_amount,allocation->>'description',allocation,changed_at)
      on conflict(id) do update set account_title=excluded.account_title,budget_item=excluded.budget_item,
        allocation_data=excluded.allocation_data,updated_at=excluded.updated_at
      where expense_account_allocations.resolution_id=p_id;
    if not found then raise exception '계정 배분 원본이 일치하지 않아.'; end if;

    for voucher in select * from finance.vouchers v where v.organization_id=p_org and v.expense_resolution_id=p_id
      and v.deleted_at is null and v.approval_status is distinct from '취소' order by v.id for update
    loop
      select jsonb_agg(to_jsonb(l) order by l.sort_order,l.id) into before_lines from finance.voucher_lines l where l.voucher_id=voucher.id;
      perform set_config('finance.accounting_voucher',voucher.id::text,true);
      update finance.voucher_lines set account_subject_id=classification.account_id
        where voucher_id=voucher.id and debit_amount>0 and account_subject_id is distinct from classification.account_id;
      if not found then continue; end if;
      update finance.vouchers set updated_at=changed_at where id=voucher.id;
      update finance.workflow_voucher_controls set lock_version=lock_version+1,updated_by=p_actor,updated_at=changed_at
        where voucher_id=voucher.id and organization_id=p_org;
      select jsonb_agg(to_jsonb(l) order by l.sort_order,l.id) into after_lines from finance.voucher_lines l where l.voucher_id=voucher.id;
      insert into finance.workflow_events(organization_id,actor_id,entity_id,action,reason,before_data,after_data)
        values(p_org,p_actor,voucher.id,'ACCOUNTING_ACCOUNT_CORRECTION',p_reason,
          jsonb_build_object('voucher',to_jsonb(voucher),'lines',before_lines),
          jsonb_build_object('voucher_id',voucher.id,'resolution_id',p_id,'lines',after_lines));
    end loop;
    perform set_config('finance.accounting_voucher',coalesce(previous_voucher,''),true);
  end if;

  if changes='[]' or after_data=before_data then raise exception '변경된 항목이 없어.'; end if;
  revision := revision+1;
  after_data := after_data || jsonb_build_object('correctionRevision',revision,'history',
    coalesce(nullif(before_data->'history','null'),'[]') || jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'actionType','UPDATED','actionLabel','승인완료 문서 정정',
      'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
      'actorName',member.display_name,'actorTitle','','comment',p_reason,'changes',changes
    )));

  if p_patch ? 'classification' then
    update finance.expense_resolutions set subject=case when p_patch ? 'subject' then after_data->>'subject' else subject end,
      resolution_data=after_data,budget_id=classification.budget_id,budget_month=target_month,
      expense_detail_id=classification.detail_id,updated_at=changed_at where id=p_id;
    select entry into budget_row from jsonb_array_elements(finance.reimbursement_budget_rows(p_org,target_month)) entry
      where entry->>'id'=classification.budget_id::text;
    if budget_row is null then raise exception '변경 후 예산 집계를 확인하지 못했어.'; end if;
    used_amount := (budget_row->>'quick_amount')::numeric+(budget_row->>'personal_amount')::numeric
      +(budget_row->>'resolution_amount')::numeric+(budget_row->>'manual_amount')::numeric;
    expected_amount := used_amount+(budget_row->>'reserved_amount')::numeric+(budget_row->>'pending_amount')::numeric;
    remaining_amount := (budget_row->>'monthly_amount')::numeric-expected_amount;
    usage_rate := coalesce(round(100*expected_amount/nullif((budget_row->>'monthly_amount')::numeric,0),1),0);
    after_data := jsonb_set(after_data,'{budgetSnapshot}',jsonb_build_object(
      'budgetId',classification.budget_id,'budgetPeriod',to_char(target_month,'YYYY-MM'),
      'budgetCheckStatus',case when remaining_amount<0 then '예산초과' when usage_rate>=90 then '주의' else '정상' end,
      'calculationBasis',classification.budget_name,
      'currentRequestAmount',source.total_payment_amount,'currentAnnualBudgetAmount',budget_row->'approved_amount',
      'monthlyBudgetAmount',budget_row->'monthly_amount','paymentWaitingAmount',budget_row->'reserved_amount',
      'reservedAmount',budget_row->'reserved_amount','pendingApprovalAmount',budget_row->'pending_amount',
      'previousAnnualBudgetAmount',0,'usedAmount',used_amount,'annualUsedAmount',budget_row->'annual_used_amount','annualReservedAmount',budget_row->'annual_reserved_amount',
      'annualPendingAmount',budget_row->'annual_pending_amount',
      'annualRemainingAmount',(budget_row->>'approved_amount')::numeric-(budget_row->>'annual_used_amount')::numeric
        -(budget_row->>'annual_reserved_amount')::numeric-(budget_row->>'annual_pending_amount')::numeric,
      'budgetUsageRate',usage_rate,
      'expectedUsedAmount',expected_amount,'remainingBudgetAmount',remaining_amount
    ));
    update finance.expense_resolutions set resolution_data=after_data where id=p_id returning resolution_data into after_data;
  else
    update finance.expense_resolutions set subject=case when p_patch ? 'subject' then after_data->>'subject' else subject end,
      resolution_data=after_data,updated_at=changed_at where id=p_id returning resolution_data into after_data;
  end if;
  insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
    values(p_id,'CORRECT_APPROVED',member.display_name,p_actor,before_data,after_data);
  insert into finance.expense_authorization_operations(organization_id,operation_key,actor_id,command,input_hash,result)
    values(p_org,p_key,p_actor,'CORRECT_APPROVED',op_hash,after_data);
  perform set_config('finance.legacy_expense_command_org',coalesce(previous_org,''),true);
  perform set_config('finance.legacy_expense_command_id',coalesce(previous_id,''),true);
  return after_data;
end
$$;
$correction_definition$;
  end if;
end;
$annual_approved_correction$;

-- The source projection exposes signature. Reservation release/consumption
-- must use that column when determining whether the linked expenditure was recorded.
create or replace function finance.budget_guard_source()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  j jsonb := to_jsonb(old);
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  org uuid;
  kind text;
  assigned finance.budget_source_assignments%rowtype;
  assignment_exists boolean := false;
  budget_change boolean;
  payment_change boolean;
  bank_post_approval_finalization boolean := false;
begin
  if tg_table_name = 'expense_resolutions' then
    org := (j->>'organization_id')::uuid;
    kind := 'RESOLUTION';
    budget_change := tg_op = 'DELETE' or
      (j->'organization_id', j->'total_payment_amount', j->'approval_status', j->'deleted_at', j->'approval_document_id', j->'actual_expense_date', j->'resolution_data'->'budgetItem', j->'resolution_data'->'accountAllocations')
      is distinct from
      (n->'organization_id', n->'total_payment_amount', n->'approval_status', n->'deleted_at', n->'approval_document_id', n->'actual_expense_date', n->'resolution_data'->'budgetItem', n->'resolution_data'->'accountAllocations');
    payment_change := tg_op = 'UPDATE'
      and n->>'disbursed_at' is not null
      and (j->'disbursed_at', j->'payment_status') is distinct from (n->'disbursed_at', n->'payment_status');
    bank_post_approval_finalization := tg_op = 'UPDATE'
      and j->>'approval_status' is distinct from '승인완료'
      and n->>'approval_status' = '승인완료'
      and j->>'payment_status' is distinct from '지급완료'
      and n->>'payment_status' = '지급완료'
      and n->>'disbursed_at' is not null
      and n->>'actual_expense_date' is not null
      and coalesce(n->>'expense_kind', n->'resolution_data'->>'expenseKind') = 'BANK_POST_APPROVAL'
      and n->>'budget_id' is not null
      and n->>'budget_month' is not null
      and (
        n->>'bank_transaction_id' is not null
        or exists (
          select 1
          from finance.expense_resolution_bank_transactions link
          where link.organization_id = org
            and link.resolution_id = n->>'id'
        )
      );
  elsif tg_table_name = 'budget_reservations' then
    select organization_id into org
    from approval.documents
    where id = (j->>'document_id')::uuid;
    kind := 'RESERVATION';
    budget_change := tg_op = 'DELETE' or
      (j->'amount', j->'released_amount', j->'budget_id', j->'document_id', j->'status')
      is distinct from
      (n->'amount', n->'released_amount', n->'budget_id', n->'document_id', n->'status');
    if n->>'status' = 'CONSUMED'
      and not exists (
        select 1 from finance.budget_effective_entries(org) e
        where e.source_kind = 'RESERVATION'
          and e.source_id = j->>'id'
          and e.state = 'RESERVED'
      )
      and exists (
        select 1
        from finance.budget_sources(org) s
        join finance.budget_source_assignments a
          on a.organization_id = org
         and a.source_kind = 'RESOLUTION'
         and a.source_id = s.source_id
        where s.source_kind = 'RESOLUTION'
          and s.link_id = j->>'document_id'
          and a.state = 'USED'
          and s.signature = a.source_signature
      ) then
      return new;
    end if;
  else
    org := (j->>'organization_id')::uuid;
    kind := 'QUICK';
    budget_change := tg_op = 'DELETE' or
      (j->'organization_id', j->'amount', j->'budget_item', j->'occurred_at', j->'record_status', j->'linked_resolution_id')
      is distinct from
      (n->'organization_id', n->'amount', n->'budget_item', n->'occurred_at', n->'record_status', n->'linked_resolution_id');
    if current_setting('finance.reimbursement_mutation', true) = 'on' then
      return new;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(org::text, 0));
  select * into assigned
  from finance.budget_source_assignments
  where organization_id = org
    and source_kind = kind
    and source_id = j->>'id';
  assignment_exists := found;

  if payment_change
    and exists (
      select 1 from finance.reimbursement_policies
      where organization_id = org
    )
    and not (
      assignment_exists
      and assigned.state = 'USED'
      and exists (
        select 1
        from finance.budget_sources(org) s
        where s.source_kind = kind
          and s.source_id = assigned.source_id
          and s.signature = assigned.source_signature
      )
    )
    and not (bank_post_approval_finalization and not assignment_exists) then
    raise exception '월 예산·마감의 예산 배정에서 실제 사용분을 확인한 뒤 지급해주세요.';
  end if;

  if budget_change
    and assignment_exists
    and assigned.state is distinct from 'CANCELLED'
    and exists (
      select 1
      from jsonb_array_elements(assigned.lines) l
      join finance.reimbursement_periods p
        on p.organization_id = org
       and p.month = (l->>'month')::date
       and p.status = 'CLOSED'
    ) then
    raise exception '마감된 월의 원본 금액·상태는 직접 변경할 수 없습니다. 월 예산·마감에서 사유를 남겨 배정을 수정하거나 취소해주세요.';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Existing pending documents without a stored fiscal year use their execution date
-- (or original creation date), just as their projected annual reservation does.
create or replace function approval.document_command(p_org uuid,p_actor uuid,p_command text,p_id uuid,p_expected_version integer,p_payload jsonb,p_key text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m finance.reimbursement_members; b approval.document_authorization_bindings; d approval.documents; op approval.document_operations;
 doc jsonb; changes jsonb; step jsonb; line jsonb; steps jsonb; current_step approval.approval_steps; target approval.approval_steps;
 actor uuid; admin boolean; key text; idx integer; count_steps integer; before_value jsonb; result jsonb; h text; v_status text; amount_value numeric; lines_total numeric; budget approval.budgets; material boolean; out_link boolean;
begin
 m:=finance.workflow_actor(p_org,p_actor);admin:='ADMIN'=any(m.permissions);
 if not exists(select 1 from core.organizations where id=p_org and status='active') then raise exception '활성 조직이 아닙니다.';end if;
 if p_command not in ('CREATE','BIND','UPDATE','SUBMIT','RESUBMIT','APPROVE','REJECT','REVISION_REQUEST','CLOSE') or p_id is null or p_expected_version is null or p_expected_version<0 or coalesce(trim(p_key),'')='' or length(p_key)>200 or jsonb_typeof(p_payload) is distinct from 'object' then raise exception '기안 명령·버전·처리키를 확인해주세요.';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
 perform set_config('TimeZone','Asia/Seoul',true);
 h:=md5(jsonb_build_object('id',p_id,'version',p_expected_version,'payload',p_payload)::text);
 select * into op from approval.document_operations where organization_id=p_org and operation_key=p_key;
 if found then if op.actor_id<>p_actor or op.command<>p_command or op.input_hash<>h then raise exception '처리키가 다른 요청에 사용되었습니다.';end if;return op.result;end if;
 select * into d from approval.documents where id=p_id for update;
 if found then
  if p_command='CREATE' or d.organization_id is distinct from p_org or d.deleted_at is not null then raise exception '조직의 기안 또는 신규 원본 ID를 확인해주세요.';end if;
  select * into b from approval.document_authorization_bindings where document_id=p_id for update;
  if coalesce(b.version,0)<>p_expected_version then raise exception '기안이 변경되었습니다. 다시 조회해주세요.';end if;
 elsif p_command<>'CREATE' or p_expected_version<>0 then raise exception '조직의 기안을 찾을 수 없습니다.';end if;
 before_value:=jsonb_build_object('document',to_jsonb(d),'binding',to_jsonb(b),'steps',(select coalesce(jsonb_agg(to_jsonb(s) order by step_order),'[]') from approval.approval_steps s where document_id=p_id));
 perform set_config('approval.document_command_org',p_org::text,true);perform set_config('approval.document_command_id',p_id::text,true);
 if p_command='CREATE' then
  if not m.permissions&&array['ADMIN','APPROVE','PAY'] then raise exception '기안 작성 권한이 필요합니다.';end if;
  doc:=p_payload->'document';steps:=p_payload->'steps';
  if jsonb_typeof(doc) is distinct from 'object' or jsonb_typeof(steps) is distinct from 'array' or jsonb_typeof(p_payload->'lines') is distinct from 'array' then raise exception '기안·결재선·항목 입력을 확인해주세요.';end if;
  if doc ?| array['organization_id','organizationId','drafter_id','drafterUserId','approvalStatus','executionStatus','approvedAt','meetingId','contractId','expenseResolutionId','voucherId'] or coalesce((doc->>'meetingConfirmed')::boolean,false) or coalesce(doc->>'meetingStatus','NOT_REQUIRED') not in ('NOT_REQUIRED','REQUIRED') then raise exception '초안에 승인·의결·집행 결과를 저장할 수 없습니다.';end if;
  amount_value:=coalesce((doc->>'amount')::numeric,0);
  if amount_value::text in ('NaN','Infinity','-Infinity') or amount_value<0 or amount_value<>trunc(amount_value) or coalesce(trim(doc->>'title'),'')='' then raise exception '기안 제목과 금액을 확인해주세요.';end if;
  select coalesce(sum(coalesce((l->>'supplyAmount')::numeric,0)+coalesce((l->>'vatAmount')::numeric,0)),0) into lines_total from jsonb_array_elements(p_payload->'lines')l;
  if jsonb_array_length(p_payload->'lines')>0 and lines_total<>amount_value then raise exception '세부항목 합계와 기안 총액이 일치하지 않습니다.';end if;
  insert into approval.documents(id,organization_id,document_no,document_type,title,purpose,body,drafter_label,department_label,approval_status,meeting_status,execution_status,amount,budget_item,budget_year,counterparty_name,desired_execution_date,expected_effect,project_name,security_level,is_urgent,payment_due_date,payment_method,is_out_of_budget,has_member_burden,evidence_kind,is_contract_related,is_installment_payment)
   values(p_id,p_org,approval.next_document_no(),doc->>'documentType',doc->>'title',coalesce(doc->>'purpose',''),coalesce(doc->>'body',''),m.display_name,coalesce(doc->>'departmentLabel',''),'DRAFT',coalesce(doc->>'meetingStatus','NOT_REQUIRED'),'NOT_LINKED',amount_value,nullif(doc->>'budgetItem',''),nullif(doc->>'fiscalYear','')::integer,nullif(doc->>'counterpartyName',''),nullif(doc->>'desiredExecutionDate','')::date,coalesce(doc->>'expectedEffect',''),coalesce(doc->>'projectName',''),coalesce(doc->>'securityLevel','INTERNAL'),coalesce((doc->>'urgent')::boolean,false),nullif(doc->>'paymentDueDate','')::date,nullif(doc->>'paymentMethod',''),coalesce((doc->>'outOfBudget')::boolean,false),coalesce((doc->>'memberBurden')::boolean,false),nullif(doc->>'evidenceKind',''),coalesce((doc->>'contractRelated')::boolean,false),coalesce((doc->>'installmentPayment')::boolean,false));
  if jsonb_typeof(coalesce(doc->'paymentSchedule','[]'))<>'array' then raise exception '계약 지급일정 형식을 확인해주세요.';end if;
  update approval.documents set recommended_meeting_body=nullif(doc->>'recommendedMeetingBody',''),recommendation_reason=nullif(doc->>'recommendationReason',''),regulation_reference=nullif(doc->>'regulationReference',''),contract_start_date=nullif(doc->>'contractStartDate','')::date,contract_end_date=nullif(doc->>'contractEndDate','')::date,contract_payment_terms=coalesce(nullif(doc->>'contractPaymentTerms',''),nullif(doc->>'paymentTerms','')),payment_schedule=coalesce(doc->'paymentSchedule','[]'),related_document=nullif(doc->>'relatedDocument','') where id=p_id;
  for step,idx in select value,ordinality::integer from jsonb_array_elements(steps) with ordinality loop
   if coalesce(trim(step->>'approverLabel'),'')='' then raise exception '결재자 표시 이름을 확인해주세요.';end if;
   insert into approval.approval_steps(document_id,step_order,approver_label,approver_role,status) values(p_id,idx,step->>'approverLabel',coalesce(step->>'approverRole',''),'WAITING');
  end loop;
  for line,idx in select value,ordinality::integer from jsonb_array_elements(p_payload->'lines') with ordinality loop
   insert into approval.document_lines(document_id,line_no,partner_name,account_subject_name,budget_item,supply_amount,vat_amount,description) values(p_id,idx,coalesce(line->>'partnerName',''),coalesce(line->>'accountSubjectName',''),nullif(line->>'budgetItem',''),coalesce((line->>'supplyAmount')::numeric,0),coalesce((line->>'vatAmount')::numeric,0),coalesce(line->>'description',''));
  end loop;
  insert into approval.document_authorization_bindings(document_id,organization_id,drafter_user_id,bound_by,bound_at,binding_reason) values(p_id,p_org,p_actor,p_actor,now(),'신규 기안 작성자 로그인 확인');
 elsif p_command='BIND' then
  if not admin or coalesce(trim(p_payload->>'reason'),'')='' then raise exception '관리자 확인과 연결 사유가 필요합니다.';end if;
  actor:=nullif(p_payload->>'drafter_user_id','')::uuid;if actor is not null then perform finance.workflow_actor(p_org,actor);end if;
  steps:='[]';if jsonb_typeof(p_payload->'steps') is distinct from 'array' then raise exception '결재선 연결 형식을 확인해주세요.';end if;
  for step in select value from jsonb_array_elements(p_payload->'steps') loop
   idx:=(step->>'order')::integer;
   select * into target from approval.approval_steps where document_id=p_id and step_order=idx;
   if not found or exists(select 1 from jsonb_array_elements(steps)s where (s->>'order')::integer=idx) then raise exception '기존 결재 순번을 확인해주세요.';end if;
   if step->>'user_id' is not null and not exists(select 1 from finance.reimbursement_members where organization_id=p_org and user_id=(step->>'user_id')::uuid and active and permissions&&array['ADMIN','APPROVE']) then raise exception '조직의 결재자 계정 권한을 확인해주세요.';end if;
   steps:=steps||jsonb_build_array(jsonb_build_object('order',idx,'user_id',step->>'user_id','legacy_step',jsonb_build_object('step_id',target.id,'approver_label',target.approver_label,'approver_role',target.approver_role)));
  end loop;
  insert into approval.document_authorization_bindings(document_id,organization_id,drafter_user_id,steps,version,bound_by,bound_at,binding_reason) values(p_id,p_org,actor,steps,coalesce(b.version,0)+1,p_actor,now(),p_payload->>'reason') on conflict(document_id) do update set drafter_user_id=excluded.drafter_user_id,steps=excluded.steps,version=excluded.version,bound_by=excluded.bound_by,bound_at=excluded.bound_at,binding_reason=excluded.binding_reason;
 else
  out_link:=d.expense_resolution_id is not null or d.contract_id is not null or d.voucher_id is not null or exists(select 1 from finance.expense_resolutions where approval_document_id=p_id and deleted_at is null) or exists(select 1 from approval.contracts where document_id=p_id) or exists(select 1 from approval.budget_reservations where document_id=p_id and (status='CONSUMED' or (released_amount>0 and status='ACTIVE')));
  if p_command in ('UPDATE','SUBMIT','RESUBMIT') and b.drafter_user_id is distinct from p_actor and not(p_command='UPDATE' and admin) then raise exception '연결된 기안자만 처리할 수 있습니다.';end if;
  if p_command in ('UPDATE','RESUBMIT') then
   if d.approval_status not in ('DRAFT','REJECTED','REVISION_REQUESTED') or out_link then raise exception '미집행 초안·반려·보완요청 문서만 수정할 수 있습니다.';end if;
   changes:=coalesce(p_payload->'changes','{}');
   if exists(select 1 from jsonb_object_keys(changes)k where k<>all(array['title','body','purpose','amount','counterpartyName','budgetItem','projectName'])) then raise exception '수정할 수 없는 기안 필드입니다.';end if;
   amount_value:=coalesce((changes->>'amount')::numeric,d.amount);if amount_value::text in ('NaN','Infinity','-Infinity') or amount_value<0 or amount_value<>trunc(amount_value) then raise exception '기안 금액을 확인해주세요.';end if;
   if p_payload ? 'lines' then
    if jsonb_typeof(p_payload->'lines') is distinct from 'array' then raise exception '기안 항목 형식을 확인해주세요.';end if;
    select coalesce(sum(coalesce((l->>'supplyAmount')::numeric,0)+coalesce((l->>'vatAmount')::numeric,0)),0) into lines_total from jsonb_array_elements(p_payload->'lines')l;
    if jsonb_array_length(p_payload->'lines')>0 and lines_total<>amount_value then raise exception '세부항목 합계와 기안 총액이 일치하지 않습니다.';end if;
    -- Existing line IDs are retained by ordinal; callers cannot reassign a foreign ID.
    for line,idx in select value,ordinality::integer from jsonb_array_elements(p_payload->'lines') with ordinality loop
     if line ? 'id' and not exists(select 1 from approval.document_lines where document_id=p_id and id=(line->>'id')::uuid and line_no=idx) then raise exception '다른 기안 또는 순번의 항목 ID입니다.';end if;
     insert into approval.document_lines(document_id,line_no,partner_name,account_subject_name,budget_item,supply_amount,vat_amount,description) values(p_id,idx,coalesce(line->>'partnerName',''),coalesce(line->>'accountSubjectName',''),nullif(line->>'budgetItem',''),coalesce((line->>'supplyAmount')::numeric,0),coalesce((line->>'vatAmount')::numeric,0),coalesce(line->>'description','')) on conflict(document_id,line_no) do update set partner_name=excluded.partner_name,account_subject_name=excluded.account_subject_name,budget_item=excluded.budget_item,supply_amount=excluded.supply_amount,vat_amount=excluded.vat_amount,description=excluded.description;
    end loop;
    delete from approval.document_lines where document_id=p_id and line_no>jsonb_array_length(p_payload->'lines');
   elsif exists(select 1 from approval.document_lines where document_id=p_id) and (select sum(total_amount) from approval.document_lines where document_id=p_id)<>amount_value then raise exception '금액 변경 시 세부항목 합계도 확인해주세요.';end if;
   update approval.documents set title=coalesce(nullif(trim(changes->>'title'),''),title),body=coalesce(changes->>'body',body),purpose=coalesce(changes->>'purpose',purpose),amount=amount_value,counterparty_name=case when changes ? 'counterpartyName' then nullif(changes->>'counterpartyName','') else counterparty_name end,budget_item=case when changes ? 'budgetItem' then nullif(changes->>'budgetItem','') else budget_item end,project_name=coalesce(changes->>'projectName',project_name),updated_at=now() where id=p_id;
  end if;
  if p_command in ('SUBMIT','RESUBMIT') then
   select * into d from approval.documents where id=p_id;
   if coalesce(trim(d.title),'')='' or coalesce(trim(d.drafter_label),'')='' or coalesce(trim(d.department_label),'')='' or coalesce(trim(d.purpose),'')='' then raise exception '상신할 제목·기안자·부서·목적을 확인해주세요.';end if;
   if d.document_type in ('EXPENSE','CONTRACT') and d.amount<=0 then raise exception '지출·계약 기안은 금액이 필요합니다.';end if;
   if (p_command='SUBMIT' and d.approval_status<>'DRAFT') or (p_command='RESUBMIT' and d.approval_status not in ('REJECTED','REVISION_REQUESTED')) then raise exception '상신 가능한 기안 상태가 아닙니다.';end if;
   select count(*) into count_steps from approval.approval_steps where document_id=p_id;if count_steps=0 then raise exception '결재선이 필요합니다.';end if;
   for target in select * from approval.approval_steps where document_id=p_id order by step_order loop
    select s into step from jsonb_array_elements(b.steps)s where (s->>'order')::integer=target.step_order;
    if step->>'user_id' is null or step->'legacy_step' is distinct from jsonb_build_object('step_id',target.id,'approver_label',target.approver_label,'approver_role',target.approver_role) then raise exception '기안 결재자 UUID 연결을 확인해주세요.';end if;
    perform finance.workflow_actor(p_org,(step->>'user_id')::uuid);
    if not exists(select 1 from finance.reimbursement_members where organization_id=p_org and user_id=(step->>'user_id')::uuid and active and permissions&&array['ADMIN','APPROVE']) then raise exception '조직의 결재자 계정 권한을 확인해주세요.';end if;
   end loop;
   update approval.budget_reservations set status='RELEASED',released_amount=amount,release_reason='반려 문서 재상신',updated_at=now() where document_id=p_id and status='ACTIVE';
   update approval.approval_steps set status=case when step_order=(select min(step_order) from approval.approval_steps where document_id=p_id) then 'PENDING' else 'WAITING' end,comment=null,acted_at=null where document_id=p_id;
   update approval.documents set approval_status='SUBMITTED',execution_status='NOT_LINKED',reserved_amount=0,submitted_at=now(),approved_at=null,rejected_at=null,updated_at=now() where id=p_id;
  elsif p_command in ('APPROVE','REJECT','REVISION_REQUEST') then
   if not m.permissions&&array['ADMIN','APPROVE'] then raise exception '현재 결재 실행 권한이 필요합니다.';end if;
   if d.approval_status not in ('SUBMITTED','IN_REVIEW') then raise exception '결재 가능한 기안이 아닙니다.';end if;
   if (select count(*) from approval.approval_steps where document_id=p_id and status='PENDING')<>1 then raise exception '현재 결재 단계를 확인해주세요.';end if;
   select * into current_step from approval.approval_steps where document_id=p_id and status='PENDING' for update;
   if exists(select 1 from approval.approval_steps where document_id=p_id and step_order<current_step.step_order and status not in ('APPROVED','SKIPPED')) then raise exception '이전 결재 단계가 완료되지 않았습니다.';end if;
   select s into step from jsonb_array_elements(b.steps)s where (s->>'order')::integer=current_step.step_order;
   if step->>'user_id' is distinct from p_actor::text or step->'legacy_step' is distinct from jsonb_build_object('step_id',current_step.id,'approver_label',current_step.approver_label,'approver_role',current_step.approver_role) then raise exception '현재 연결된 UUID 결재자만 처리할 수 있습니다.';end if;
   if p_command<>'APPROVE' and coalesce(trim(p_payload->>'comment'),'')='' then raise exception '반려 또는 보완요청 사유가 필요합니다.';end if;
   update approval.approval_steps set status=case when p_command='APPROVE' then 'APPROVED' else 'REJECTED' end,comment=p_payload->>'comment',acted_at=now() where id=current_step.id;
   if p_command='APPROVE' then
    select * into target from approval.approval_steps where document_id=p_id and step_order>current_step.step_order and status='WAITING' order by step_order limit 1;
    if found then update approval.approval_steps set status='PENDING' where id=target.id;v_status:='IN_REVIEW';else v_status:='APPROVED';end if;
   elsif p_command='REJECT' then v_status:='REJECTED';else v_status:='REVISION_REQUESTED';end if;
   amount_value:=0;
   if v_status='APPROVED' and d.document_type in ('EXPENSE','CONTRACT') and not d.is_out_of_budget then
    if d.budget_item is null or (select count(*) from approval.budgets where organization_id=p_org and fiscal_year=approval.document_fiscal_year(d) and budget_item=d.budget_item)<>1 then raise exception '최종 승인할 조직·연도 예산을 확인해주세요.';end if;
    select * into budget from approval.budgets where organization_id=p_org and fiscal_year=approval.document_fiscal_year(d) and budget_item=d.budget_item;
    if exists(select 1 from approval.budget_reservations where document_id=p_id and status='ACTIVE') then raise exception '기존 활성 예산예약을 확인해주세요.';end if;
    insert into approval.budget_reservations(document_id,budget_id,amount) values(p_id,budget.id,d.amount);amount_value:=d.amount;
   end if;
   update approval.documents set approval_status=v_status,reserved_amount=amount_value,execution_status=case when v_status='APPROVED' and amount_value>0 and meeting_status='NOT_REQUIRED' and not is_out_of_budget then 'BUDGET_RESERVED' else 'NOT_LINKED' end,approved_at=case when v_status='APPROVED' then now() else null end,rejected_at=case when v_status in ('REJECTED','REVISION_REQUESTED') then now() else null end,updated_at=now() where id=p_id;
  elsif p_command='CLOSE' then
   v_status:=p_payload->>'action';
   if v_status not in ('WITHDRAWN','CANCELLED') or coalesce(trim(p_payload->>'reason'),'')='' then raise exception '종료 종류와 사유가 필요합니다.';end if;
   if (v_status='WITHDRAWN' and b.drafter_user_id is distinct from p_actor) or (v_status='CANCELLED' and not admin) then raise exception '기안 회수·취소 권한이 없습니다.';end if;
   if out_link or d.approval_status in ('WITHDRAWN','CANCELLED') then raise exception '집행 연결 또는 이미 종료된 기안은 원본을 취소할 수 없습니다.';end if;
   update approval.budget_reservations set status='RELEASED',released_amount=amount,release_reason=p_payload->>'reason',updated_at=now() where document_id=p_id and status='ACTIVE';
   update approval.documents set approval_status=v_status,reserved_amount=0,execution_status='NOT_LINKED',updated_at=now() where id=p_id;
  end if;
 end if;
 select jsonb_build_object('id',d2.id,'version',b2.version,'approval_status',d2.approval_status) into result from approval.documents d2 join approval.document_authorization_bindings b2 on b2.document_id=d2.id where d2.id=p_id;
 insert into approval.audit_logs(document_id,action_type,actor_label,auth_actor_id,comment,before_data,after_data) values(p_id,'AUTH:'||p_command,m.display_name,p_actor,coalesce(p_payload->>'comment',p_payload->>'reason'),before_value,result||jsonb_build_object('binding',(select to_jsonb(a) from approval.document_authorization_bindings a where document_id=p_id),'steps',(select coalesce(jsonb_agg(to_jsonb(s) order by step_order),'[]') from approval.approval_steps s where document_id=p_id)));
 insert into approval.document_operations(organization_id,operation_key,actor_id,command,input_hash,result) values(p_org,p_key,p_actor,p_command,h,result);
 perform set_config('approval.document_command_org','',true);perform set_config('approval.document_command_id','',true);
 return result;
end $$;

notify pgrst,'reload schema';
