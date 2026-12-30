-- One organization-scoped snapshot. Keep unassigned candidates out of actual balances.
create function finance.resolution_budget_ledger(p_org uuid,p_budget uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with b as (
  select *, approved_amount+approval.budget_adjustment_net(id,null) as annual_limit
  from approval.budgets where id=p_budget and organization_id=p_org and mapping_status='CONFIRMED'
), entries as materialized (
  select e.* from finance.annual_budget_entries(p_org) e where e.budget_id=p_budget
), lines as (
  select e.source_kind kind,e.source_id id,e.title,e.month,e.amount,e.state,
    br.document_id as linked
  from entries e left join approval.budget_reservations br
    on e.source_kind='RESERVATION' and br.budget_id=p_budget and br.id::text=e.source_id
  union all
  select 'RESOLUTION',r.id,r.subject,date_trunc('month',coalesce(r.budget_month,r.actual_expense_date,r.accounting_date))::date,
    r.total_payment_amount,case when r.budget_id is null then 'UNLINKED' else 'DRAFT' end,r.approval_document_id
  from finance.expense_resolutions r join b on b.organization_id=r.organization_id
  where r.deleted_at is null and r.approval_status='작성중'
    and extract(year from coalesce(r.budget_month,r.actual_expense_date,r.accounting_date))=b.fiscal_year
    and (r.budget_id=p_budget or (r.budget_id is null and
      btrim(split_part(regexp_replace(r.resolution_data->>'budgetItem','^.*>',''),'(',1))=b.budget_item))
    and not exists(select 1 from entries e where e.source_kind='RESOLUTION' and e.source_id=r.id)
), enriched as (
  select l.*,r.resolution_no as number,r.actual_expense_date as spent,r.author_label as author,
    coalesce(nullif(r.resolution_data->>'vendorName',''),r.resolution_data->>'representativeVendorName') vendor,
    r.resolution_data->'usageDetails' as usage,r.updated_at as version,r.expense_kind as expense_kind
  from lines l left join finance.expense_resolutions r
    on l.kind='RESOLUTION' and r.id=l.id and r.organization_id=p_org and r.deleted_at is null
)
select jsonb_build_object('year',b.fiscal_year,'name',b.budget_item,'limit',b.annual_limit,
  'monthly',b.monthly_amount,'rows',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(x))
    order by coalesce(x.spent,x.month) desc nulls last,x.id) from enriched x),'[]'::jsonb),
  'pendingChange',(select adjustment_no from approval.budget_adjustments a
    where a.organization_id=p_org and a.target_budget_id=p_budget and a.status in ('DRAFT','SUBMITTED') limit 1))
from b
$$;

-- Calculate only the current saved draft's shortfall. Existing reservations are credited once.
create function finance.resolution_incidental_basis(p_org uuid,p_budget uuid,p_month date,p_id text)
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
    select d.*,coalesce(sum(e.amount),0) as committed,
      coalesce(sum(e.amount) filter(where e.state='RESERVED' and br.document_id=d.approval_document_id),0) as credit
    from d left join finance.annual_budget_entries(p_org) e on e.budget_id=p_budget
    left join approval.budget_reservations br on e.source_kind='RESERVATION'
      and br.id::text=e.source_id and br.budget_id=p_budget
    group by d.id,d.resolution_no,d.updated_at,d.total_payment_amount,d.approval_document_id,d.annual_limit
    having count(*) filter(where e.source_kind='RESOLUTION' and e.source_id=d.id)=0
  )
  select jsonb_build_object('id',id,'number',resolution_no,'updatedAt',extract(epoch from updated_at),'amount',total_payment_amount,
    'shortage',total_payment_amount-greatest(0,annual_limit-committed+credit))
  from usage where annual_limit>=committed and total_payment_amount>annual_limit-committed+credit
$$;

create or replace function finance.check_incidental_funding(
  p_org uuid, p_actor uuid, p_budget uuid, p_month date, p_amount numeric,
  p_context jsonb, p_id uuid
) returns void language plpgsql security invoker set search_path='' as $$
declare
  summary jsonb := finance.incidental_funding_summary(p_org);
  other_amount numeric := (p_context->>'external')::numeric;
  preview jsonb;
  shortage jsonb;
  documents jsonb;
begin
  if summary is null or extract(year from p_month) is distinct from 2026
    or other_amount is null or other_amount<>trunc(other_amount) or other_amount<0
    or p_amount is null or p_amount<=0 or p_amount<>trunc(p_amount)
    or (p_context->>'from')::date < date '2026-01-01' or (p_context->>'through')::date > date '2026-12-31'
    or not exists (select 1 from approval.budgets where organization_id=p_org
      and id=p_budget and fiscal_year=2026 and mapping_status='CONFIRMED') then
    raise exception '부대비용 신청 대상과 금액을 확인해 주세요.';
  end if;
  -- For a transition the current row is already counted in pending.
  if (p_id is null and other_amount<coalesce((summary->>'external')::numeric,0))
    or greatest(other_amount,(summary->>'external')::numeric)
      + (summary->>'approved')::numeric + (summary->>'pending')::numeric
      + (case when p_id is null then p_amount else 0 end) > (summary->>'ceiling')::numeric then
    raise exception '부대비용 가용액 또는 기존 배정액을 다시 확인해 주세요.';
  end if;
  if exists (select 1 from approval.budget_adjustments where organization_id=p_org
    and target_budget_id=p_budget and status in ('DRAFT','SUBMITTED') and id is distinct from p_id) then
    raise exception '같은 항목에 진행 중인 예산변경이 있습니다.';
  end if;
  if p_context->>'source'='RESOLUTION' then
    documents:=finance.resolution_incidental_basis(p_org,p_budget,p_month,p_context#>>'{documents,0,id}');
    if documents is null or documents is distinct from p_context#>'{documents,0}'
      or (documents->>'shortage')::numeric is distinct from p_amount then
      raise exception '결의서나 부족액이 바뀌었습니다. 다시 확인해 주세요.';
    end if;
    return;
  end if;
  preview:=finance.bank_draft_budget_preview(p_org,p_actor,(p_context->>'from')::date,
    (p_context->>'through')::date,null,array(select jsonb_array_elements_text(p_context->'excluded')));
  select value into shortage from jsonb_array_elements(preview->'shortages')
    where value->>'budgetId'=p_budget::text and value->>'month'=p_month::text;
  select jsonb_agg(jsonb_build_object('id',r->'id','version',r->'version','updatedAt',r->'updatedAt',
    'number',r->'number','amount',r#>'{reviewDetail,amount}') order by ord)
    into documents from jsonb_array_elements(preview->'rows') with ordinality as t(r,ord)
    where r->>'state'='BUDGET_SHORTAGE' and r#>>'{budget,id}'=p_budget::text;
  if (shortage->>'annualShortage')::numeric is distinct from p_amount
    or coalesce((shortage->>'additional')::numeric,0)<p_amount
    or documents is null or documents is distinct from p_context->'documents' then
    raise exception '선출금 초안 또는 연간 부족액이 변경되었습니다. 다시 검증해 주세요.';
  end if;
end $$;

create function finance.create_resolution_incidental_adjustment(
  p_org uuid,p_actor uuid,p_id text,p_version timestamptz,p_budget uuid,p_month date,
  p_amount numeric,p_reason text,p_authority text,p_external numeric
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  result jsonb;
  context_data jsonb;
  basis jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  if p_reason is null or p_authority is null or nullif(btrim(p_reason),'') is null or nullif(btrim(p_authority),'') is null
    or length(p_reason)>500 or length(p_authority)>500 then
    raise exception '부대비용 사용 사유와 구체적인 승인 근거가 필요합니다.';
  end if;
  perform 1 from finance.expense_resolutions where organization_id=p_org and id=p_id and updated_at=p_version for update;
  if not found then raise exception '저장된 결의서가 변경되었습니다. 새로 확인해 주세요.'; end if;
  basis:=finance.resolution_incidental_basis(p_org,p_budget,p_month,p_id);
  context_data:=jsonb_build_object('source','RESOLUTION','from',p_month,'through',p_month,
    'external',p_external,'documents',jsonb_build_array(basis));
  perform finance.check_incidental_funding(p_org,p_actor,p_budget,p_month,p_amount,context_data,null);
  result:=approval.budget_governance_command(p_org,p_actor,'CREATE_ADJUSTMENT',jsonb_build_object(
    'fiscal_year',2026,'effective_month',p_month,'adjustment_type','SUPPLEMENT',
    'target_budget_id',p_budget,'amount',p_amount,'reason','[사업비 > 부대비용] '||btrim(p_reason),
    'authority_reference',p_authority));
  update approval.budget_adjustments set incidental_context=context_data
    where id=(result->>'id')::uuid and organization_id=p_org and status='DRAFT';
  if not found then raise exception '부대비용 사용 근거를 저장하지 못했습니다.'; end if;
  return jsonb_build_object('adjustment_no',result->>'adjustment_no');
end $$;

revoke all on function finance.resolution_budget_ledger(uuid,uuid),
  finance.resolution_incidental_basis(uuid,uuid,date,text),
  finance.create_resolution_incidental_adjustment(uuid,uuid,text,timestamptz,uuid,date,numeric,text,text,numeric) from public,anon,authenticated;
grant execute on function finance.resolution_budget_ledger(uuid,uuid),
  finance.resolution_incidental_basis(uuid,uuid,date,text),
  finance.create_resolution_incidental_adjustment(uuid,uuid,text,timestamptz,uuid,date,numeric,text,text,numeric) to service_role;
notify pgrst,'reload schema';
