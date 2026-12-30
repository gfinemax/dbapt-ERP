-- 2026-04-18 regular assembly, 사업비 > 부대비용. Keep the source out of
-- operating totals. Only an APPROVED supplement credits the target budget.
alter table approval.budget_adjustments add column incidental_context jsonb,
  add constraint incidental_source_2026 check (incidental_context is null or (
    organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83' and fiscal_year=2026
    and adjustment_type='SUPPLEMENT' and jsonb_typeof(incidental_context)='object'
  ));

create function finance.incidental_funding_summary(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'ceiling',1000000000,
    'external',max((incidental_context->>'external')::bigint),
    'pending',coalesce(sum(amount) filter (where status in ('DRAFT','SUBMITTED')),0),
    'approved',coalesce(sum(amount) filter (where status='APPROVED'),0))
  from approval.budget_adjustments
  where organization_id=p_org and fiscal_year=2026 and incidental_context is not null
    and status in ('DRAFT','SUBMITTED','APPROVED')
  having p_org='9641e5ba-4640-4db1-bf18-23aa7acadf83'
$$;

-- The caller holds the same organization lock as budget_governance_command.
-- Rebuild the paid-bank preview at creation, submission and approval. Do not
-- rely on client-provided amounts, draft membership or reviewed versions.
create function finance.check_incidental_funding(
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

create function finance.create_bank_incidental_adjustment(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_budget uuid,p_month date,
  p_amount numeric,p_reason text,p_authority text,p_excluded text[],p_external numeric,p_documents jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  result jsonb;
  context_data jsonb := jsonb_build_object('from',p_from,'through',p_through,
    'excluded',coalesce(p_excluded,'{}'::text[]),'external',p_external,'documents',p_documents);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  if nullif(btrim(p_reason),'') is null or nullif(btrim(p_authority),'') is null
    or length(p_reason)>500 or length(p_authority)>500 then
    raise exception '부대비용 사용 사유와 구체적인 승인 근거가 필요합니다.';
  end if;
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

create function approval.guard_incidental_adjustment()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.incidental_context is distinct from old.incidental_context or new.amount<>old.amount
    or new.target_budget_id is distinct from old.target_budget_id or new.effective_month<>old.effective_month
    or new.requested_by<>old.requested_by or new.reason<>old.reason
    or new.authority_reference<>old.authority_reference then
    raise exception '부대비용 신청 내역은 변경할 수 없습니다.';
  end if;
  if new.status is distinct from old.status and new.status in ('SUBMITTED','APPROVED') then
    perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
    perform finance.check_incidental_funding(new.organization_id,new.requested_by,new.target_budget_id,
      new.effective_month,new.amount,new.incidental_context,new.id);
  end if;
  return new;
end $$;

create trigger guard_incidental_adjustment before update on approval.budget_adjustments
  for each row when (old.incidental_context is not null) execute function approval.guard_incidental_adjustment();

revoke all on function approval.guard_incidental_adjustment() from public,anon,authenticated;
revoke all on function finance.incidental_funding_summary(uuid),
  finance.check_incidental_funding(uuid,uuid,uuid,date,numeric,jsonb,uuid),
  finance.create_bank_incidental_adjustment(uuid,uuid,date,date,uuid,date,numeric,text,text,text[],numeric,jsonb)
  from public,anon,authenticated;
grant execute on function finance.incidental_funding_summary(uuid),
  finance.check_incidental_funding(uuid,uuid,uuid,date,numeric,jsonb,uuid),
  finance.create_bank_incidental_adjustment(uuid,uuid,date,date,uuid,date,numeric,text,text,text[],numeric,jsonb)
  to service_role;
notify pgrst,'reload schema';
