-- The form starts with 운영비 / 기타. Only a blank operating draft may replace that default.
create function finance.vendor_draft_has_default_detail(doc jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(doc->>'expenseType'='운영비' and doc->>'resolutionType'='SINGLE'
    and btrim(doc->>'operationExpenseDetail')='기타'
    and coalesce(btrim(doc#>>'{accountAllocations,0,accountTitle}'),'') in ('','-','미분류','미지정','운영비')
    and coalesce(btrim(doc->>'representativeAccountTitle'),'') in ('','-','미분류','미지정','운영비')
    and coalesce(btrim(doc->>'budgetItem'),'') in ('','미지정','운영비')
    and coalesce(btrim(doc#>>'{accountAllocations,0,budgetItem}'),'') in ('','미지정','운영비')
    and nullif(doc->>'correctedAccountSubjectId','') is null
    and nullif(doc->>'budgetId','') is null and nullif(doc->>'expenseDetailId','') is null
    and nullif(doc#>>'{accountAllocations,0,expenseDetailId}','') is null
    and nullif(doc#>>'{accountAllocations,0,budgetId}','') is null
    and nullif(doc#>>'{budgetSnapshot,budgetId}','') is null, false)
$$;

-- A single review and budget calculation in the normal path. Keep conflicts out of the
-- write set. An exception during the final budget link rolls back this subtransaction.
create function finance.classify_vendor_draft_batch(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_excluded text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  rec record;
  src finance.expense_resolutions;
  choice record;
  doc jsonb;
  allocation jsonb;
  changed_at timestamptz;
  after_doc jsonb;
  matches integer;
  ready jsonb;
  vendor text;
  source_title text;
  seen text[] := '{}';
  accepted jsonb := '[]';
  rejected jsonb := '[]';
  reason text;
  actor finance.reimbursement_members := finance.workflow_actor(p_org,p_actor);
begin
  if jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected) not between 1 and 500
    or exists(select 1 from jsonb_array_elements(p_expected) e group by e->>'id' having e->>'id' is null or count(*)>1)
    or exists(select 1 from jsonb_array_elements(p_expected) e where e->>'remember'='true'
      group by lower(btrim(normalize(e->>'vendor',NFKC))) having count(distinct (e->>'accountTitle',e->>'detailId'))>1)
  then raise exception '분류 대상을 다시 선택해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  preview := finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,null,p_excluded);
  for rec in
    select r as src,b.version,e as expected
    from jsonb_array_elements(p_expected) e
    join jsonb_array_elements(preview->'rows') v on v->>'id'=e->>'id'
    join finance.expense_resolutions r on r.id=v->>'id' and r.organization_id=p_org
    join finance.expense_authorization_bindings b on b.organization_id=p_org and b.resolution_id=r.id
    where v->>'state' in ('BUDGET_REVIEW','CLASSIFICATION_REVIEW')
      and not (r.id=any(coalesce(p_excluded,array[]::text[])))
      and preview->>'date'=e->>'referenceDate' and r.updated_at=(e->>'updatedAt')::timestamptz
      and r.updated_at=(v->>'updatedAt')::timestamptz and b.version=(v->>'version')::integer
      and b.author_user_id=p_actor and b.version=(e->>'version')::integer
      and r.deleted_at is null and r.approval_status='작성중' and r.payment_status='지급전'
      and r.expense_kind='BANK_POST_APPROVAL' and r.creation_source='DIRECT'
      and r.approval_document_id is null and r.current_approver_label is null
      and r.voucher_no is null and r.voucher_status is null
      and r.budget_id is null and r.expense_detail_id is null
      and r.bank_transaction_id is not null and (select count(*) from finance.vat_bank_ids(r))=1
      and not exists(select 1 from finance.expense_workflow_audit_logs l where l.resolution_id=r.id and l.action='AUTH:APPROVAL')
    order by r.id for update of r,b
  loop
    src := rec.src;
    doc := src.resolution_data;
    vendor := coalesce(nullif(btrim(doc->>'vendorName'),''),btrim(doc->>'representativeVendorName'));

    seen:=array_append(seen,src.id);
    select c.*,count(*) over() as n into choice from finance.expense_review_classification_choices(src) c
      where c.account_name=rec.expected->>'accountTitle' and c.detail_id::text=rec.expected->>'detailId'
        and c.budget_id::text=rec.expected->>'budgetId' limit 1;
    source_title := choice.account_name;
    if choice.account_name='복리후생비' and choice.budget_name='복리후생비'
      and doc->>'expenseType'='운영비' and doc->>'resolutionType'='SINGLE'
      and doc#>>'{accountAllocations,0,accountTitle}'='복리후생비(식대)'
      and exists(select 1 from finance.expense_detail_items d where d.id=choice.detail_id and d.code='WELFARE-MEAL')
    then source_title := '복리후생비(식대)'; end if;


    reason:=case
      when choice.n is distinct from 1 then '공식 계정과 예산 연결이 변경되었습니다. 분류를 다시 선택해 주세요.'
      when nullif(vendor,'') is null or vendor is distinct from rec.expected->>'vendor' then '거래처가 변경되었습니다.'
      when nullif(doc->>'currentApprover','') is not null
        or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'approvalLine','null'),'[]')) step
          where nullif(step->>'signedAt','') is not null or nullif(step->>'signature','') is not null)
        or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'history','null'),'[]')) h
          where coalesce(h->>'actionType','') not in ('CREATED','UPDATED','SAVED_DRAFT'))
        then '결재 또는 처리 이력이 있어 개별 검토가 필요합니다.'
      when nullif(doc->>'budgetId','') is not null or nullif(doc->>'expenseDetailId','') is not null
        or coalesce(btrim(doc->>'budgetItem'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||source_title,'예산 미편성 > '||choice.account_name)
        or coalesce(btrim(doc#>>'{accountAllocations,0,budgetItem}'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||source_title,'예산 미편성 > '||choice.account_name)
        then '기존 예산 귀속을 확인해 주세요.'
      when coalesce(btrim(doc#>>'{accountAllocations,0,accountTitle}'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name)
        or coalesce(btrim(doc->>'representativeAccountTitle'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name)
        or coalesce(nullif(doc->>'correctedAccountSubjectId',''),choice.account_id::text)<>choice.account_id::text
        then '결의서의 기존 계정과 선택한 계정이 다릅니다.'
      when coalesce(btrim(doc->>'operationExpenseDetail'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name,choice.detail_name)
        and not finance.vendor_draft_has_default_detail(doc)
        then '기존 세부항목과 다릅니다. 결의서에서 용도를 확인해 주세요.'
      when not exists(select 1 from finance.bank_transactions t where t.organization_id=p_org and t.id=src.bank_transaction_id
        and t.deleted_at is null and (t.confirmed_account_subject_id is null or t.confirmed_account_subject_id=choice.account_id
          or (source_title<>choice.account_name and t.classification_status='CONFIRMED'
            and exists(select 1 from finance.account_subjects s where s.id=t.confirmed_account_subject_id
              and s.organization_id=p_org and s.is_active and s.subject_type='지출'
              and s.normal_balance='차변' and s.name=source_title))))
        then '통장 원본이 없거나 확정 계정과 다릅니다. 원본을 확인해 주세요.'
    end;
    if reason is not null then
      rejected:=rejected||jsonb_build_array(jsonb_build_object('id',src.id,'reason',reason));
      continue;
    end if;

    changed_at := clock_timestamp();
    allocation := (doc#>'{accountAllocations,0}') || jsonb_build_object('accountTitle',choice.account_name);
    after_doc := doc || jsonb_build_object('accountAllocations',jsonb_build_array(allocation),
      'representativeAccountTitle',choice.account_name,'correctedAccountSubjectId',choice.account_id,
      'operationExpenseDetail',choice.detail_name,'history',coalesce(nullif(doc->'history','null'),'[]') ||
        jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','거래처 일괄 분류',
          'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
          'actorName',actor.display_name,'actorTitle','','comment',concat_ws(' · ',vendor,choice.account_name,choice.detail_name))));
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',src.id,true);
    update finance.expense_account_allocations set account_title=choice.account_name,allocation_data=allocation,updated_at=changed_at
      where resolution_id=src.id and id=allocation->>'id' and amount=src.total_payment_amount;
    if not found then raise exception using errcode='PV001',message='계정 배분이 변경되었습니다.'; end if;
    update finance.expense_resolutions set resolution_data=after_doc,updated_at=changed_at where organization_id=p_org and id=src.id;
    update finance.expense_authorization_bindings set version=version+1 where organization_id=p_org and resolution_id=src.id;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
      values(src.id,'AUTH:SUBMISSION_PREPARE',actor.display_name,p_actor,doc,after_doc);
    perform set_config('finance.legacy_expense_command_org','',true);
    perform set_config('finance.legacy_expense_command_id','',true);
    accepted:=accepted||jsonb_build_array(rec.expected);
  end loop;
  -- Never look up a document outside the caller's preview to explain a rejection.
  select rejected||coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','reason',case v->>'state'
      when 'BANK_REVIEW' then '통장 원본 연결과 금액을 확인해 주세요.'
      when 'ACCOUNT_REVIEW' then '결재선과 담당자 권한을 확인해 주세요.'
      when 'MONTH_REVIEW' then '마감된 회계 기간입니다.'
      when 'ALLOCATION_REVIEW' then '계정 배분 금액을 확인해 주세요.'
      when 'EVIDENCE_REVIEW' then '증빙을 확인해 주세요.'
      else '문서 상태나 검토 대상이 변경되었습니다. 다시 검증해 주세요.' end)),'[]'::jsonb)
    into rejected from jsonb_array_elements(p_expected) e
    left join jsonb_array_elements(preview->'rows') v on v->>'id'=e->>'id'
    where not (e->>'id'=any(seen));
  if jsonb_array_length(accepted)=0 then return rejected; end if;

  -- Recompute the entire scope together. Leave shortages unlinked for adjustment review.
  preview := finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,null,p_excluded);
  select count(*),jsonb_agg(jsonb_build_object('id',v->>'id','version',v->'version','updatedAt',v->>'updatedAt',
      'referenceDate',preview->>'date','budgetId',e->>'budgetId','detailId',e->>'detailId','budgetMonth',v#>>'{budget,month}'))
      filter(where v->>'state'='PREPARE')
    into matches,ready
    from jsonb_array_elements(accepted) e join jsonb_array_elements(preview->'rows') v on v->>'id'=e->>'id'
    where v->>'state' in ('PREPARE','BUDGET_SHORTAGE') and v#>>'{budget,id}'=e->>'budgetId'
      and v#>>'{budget,detailId}'=e->>'detailId';
  if matches<>jsonb_array_length(accepted) then
    raise exception using errcode='PV001',message='공식 예산과 계정을 다시 확인해 주세요.';
  end if;
  if ready is not null then
    begin
      perform finance.prepare_bank_draft_budget_workflow(p_org,p_actor,p_from,p_through,ready,null,p_excluded);
    exception when raise_exception then
      if sqlerrm not in ('결의서, 계정 연결 또는 예산이 변경됐어. 준비 대상을 다시 조회해줘.',
        '결의서 계정 배분이 변경됐어. 준비 대상을 다시 조회해줘.','결의서 상태가 변경됐어. 준비 대상을 다시 조회해줘.',
        '공식 예산 또는 결재선이 변경됐어. 준비 대상을 다시 조회해줘.',
        '결의서 또는 계정 연결이 변경됐어. 준비 대상을 다시 조회해줘.','결의서가 변경됐어. 준비 대상을 다시 조회해줘.',
        '계정 연결이 변경됐어. 준비 대상을 다시 조회해줘.','선택한 초안의 상태가 변경됐어. 준비 대상을 다시 조회해줘.')
        then raise;
      end if;
      raise exception using errcode='PV001',message='공식 예산 또는 결재선이 변경되었습니다. 다시 검증해 주세요.';
    end;
  end if;
  return rejected;
exception when sqlstate 'PV001' then
  -- Isolate late business conflicts only. Infrastructure, authorization and unexpected errors abort.
  if jsonb_array_length(p_expected)=1 then
    return jsonb_build_array(jsonb_build_object('id',p_expected#>>'{0,id}','reason',sqlerrm));
  end if;
  select jsonb_agg(item order by i) filter(where i<=jsonb_array_length(p_expected)/2),
         jsonb_agg(item order by i) filter(where i>jsonb_array_length(p_expected)/2)
    into accepted,ready from jsonb_array_elements(p_expected) with ordinality as selected(item,i);
  rejected:=finance.classify_vendor_draft_batch(p_org,p_actor,p_from,p_through,accepted,p_excluded);
  return rejected||finance.classify_vendor_draft_batch(p_org,p_actor,p_from,p_through,ready,p_excluded);
end $$;

create function finance.classify_vendor_drafts_checked(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_excluded text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  issues jsonb;
  skipped_rules integer;
begin
  issues:=finance.classify_vendor_draft_batch(p_org,p_actor,p_from,p_through,p_expected,p_excluded);
  -- A common rule is safe only if the entire vendor group succeeded with one choice.
  with requested as (
    select lower(btrim(normalize(e->>'vendor',NFKC))) as vendor,e,
      exists(select from jsonb_array_elements(issues) x where x->>'id'=e->>'id') as blocked
    from jsonb_array_elements(p_expected) e
  ), vendors as (
    select vendor,bool_or(blocked) or count(distinct (e->>'accountTitle',e->>'detailId'))<>1 as skip
    from requested group by vendor having bool_or(e->>'remember'='true')
  ), remembered as (
    insert into finance.expense_vendor_rules(organization_id,fiscal_year,vendor,account_title,detail_id,changed_by,updated_at)
    select distinct p_org,extract(year from r.actual_expense_date),v.vendor,q.e->>'accountTitle',
      (q.e->>'detailId')::uuid,p_actor,statement_timestamp()
    from requested q join vendors v using(vendor)
    join finance.expense_resolutions r on r.organization_id=p_org and r.id=q.e->>'id'
    where not v.skip and q.e->>'remember'='true'
    on conflict on constraint expense_vendor_rules_pkey do update set account_title=excluded.account_title,
      detail_id=excluded.detail_id,changed_by=excluded.changed_by,updated_at=excluded.updated_at
  )
  select count(*) into skipped_rules from vendors where skip;
  return jsonb_build_object('count',jsonb_array_length(p_expected)-jsonb_array_length(issues),
    'issues',issues,'skippedRules',skipped_rules);
end $$;

-- Older callers expect one integer or an atomic failure, never a partial commit.
create or replace function finance.classify_vendor_drafts(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_excluded text[]
) returns integer language plpgsql security invoker set search_path='' as $$
declare
  result jsonb;
begin
  result:=finance.classify_vendor_drafts_checked(p_org,p_actor,p_from,p_through,p_expected,p_excluded);
  if jsonb_array_length(result->'issues')>0 then raise exception '%',result#>>'{issues,0,reason}'; end if;
  return (result->>'count')::integer;
end $$;

revoke all on function finance.vendor_draft_has_default_detail(jsonb),
  finance.classify_vendor_draft_batch(uuid,uuid,date,date,jsonb,text[]),
  finance.classify_vendor_drafts_checked(uuid,uuid,date,date,jsonb,text[]),
  finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[]) from public,anon,authenticated;
grant execute on function finance.vendor_draft_has_default_detail(jsonb),
  finance.classify_vendor_draft_batch(uuid,uuid,date,date,jsonb,text[]),
  finance.classify_vendor_drafts_checked(uuid,uuid,date,date,jsonb,text[]),
  finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[]) to service_role;
notify pgrst,'reload schema';
