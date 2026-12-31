-- A confirmed meal subaccount on an older withdrawal and the official meal
-- detail describe the same expense. Keep the original bank posting intact.
create or replace function finance.classify_vendor_drafts(p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_excluded text[])
returns integer language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  rec record;
  src finance.expense_resolutions;
  choice record;
  doc jsonb;
  allocation jsonb;
  changed_at timestamptz;
  after_doc jsonb;
  saved integer := 0;
  matches integer;
  ready jsonb;
  vendor text;
  source_title text;
begin
  if jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected) not between 1 and 500
    or exists(select 1 from jsonb_array_elements(p_expected) e group by e->>'id' having count(*)>1)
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
    select * into strict choice from finance.expense_review_classification_choices(src) c
      where c.account_name=rec.expected->>'accountTitle' and c.detail_id=(rec.expected->>'detailId')::uuid
        and c.budget_id=(rec.expected->>'budgetId')::uuid;
    source_title := choice.account_name;
    if choice.account_name='복리후생비' and choice.budget_name='복리후생비'
      and doc->>'expenseType'='운영비' and doc->>'resolutionType'='SINGLE'
      and doc#>>'{accountAllocations,0,accountTitle}'='복리후생비(식대)'
      and exists(select 1 from finance.expense_detail_items d where d.id=choice.detail_id and d.code='WELFARE-MEAL')
    then source_title := '복리후생비(식대)'; end if;

    if nullif(vendor,'') is null or vendor is distinct from rec.expected->>'vendor'
      or nullif(doc->>'currentApprover','') is not null
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'approvalLine','null'),'[]')) step
        where nullif(step->>'signedAt','') is not null or nullif(step->>'signature','') is not null)
      or nullif(doc->>'budgetId','') is not null or nullif(doc->>'expenseDetailId','') is not null
      or coalesce(btrim(doc#>>'{accountAllocations,0,accountTitle}'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name)
      or coalesce(btrim(doc->>'representativeAccountTitle'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name)
      or coalesce(btrim(doc->>'operationExpenseDetail'),'') not in ('','-','미분류','미지정','운영비',source_title,choice.account_name,choice.detail_name)
      or coalesce(btrim(doc->>'budgetItem'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||source_title,'예산 미편성 > '||choice.account_name)
      or coalesce(btrim(doc#>>'{accountAllocations,0,budgetItem}'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||source_title,'예산 미편성 > '||choice.account_name)
      or coalesce(nullif(doc->>'correctedAccountSubjectId',''),choice.account_id::text)<>choice.account_id::text
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'history','null'),'[]')) h
        where coalesce(h->>'actionType','') not in ('CREATED','UPDATED','SAVED_DRAFT'))
      or not exists(select 1 from finance.bank_transactions t where t.organization_id=p_org and t.id=src.bank_transaction_id
        and t.deleted_at is null and (t.confirmed_account_subject_id is null or t.confirmed_account_subject_id=choice.account_id
          or (source_title<>choice.account_name and t.classification_status='CONFIRMED'
            and exists(select 1 from finance.account_subjects s where s.id=t.confirmed_account_subject_id
              and s.organization_id=p_org and s.is_active and s.subject_type='지출'
              and s.normal_balance='차변' and s.name=source_title))))
    then raise exception '기존 분류와 일치하지 않습니다.'; end if;

    changed_at := clock_timestamp();
    allocation := (doc#>'{accountAllocations,0}') || jsonb_build_object('accountTitle',choice.account_name);
    after_doc := doc || jsonb_build_object('accountAllocations',jsonb_build_array(allocation),
      'representativeAccountTitle',choice.account_name,'correctedAccountSubjectId',choice.account_id,
      'operationExpenseDetail',choice.detail_name,'history',coalesce(nullif(doc->'history','null'),'[]') ||
        jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','거래처 일괄 분류',
          'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
          'actorName','오학동','actorTitle','','comment',concat_ws(' · ',vendor,choice.account_name,choice.detail_name))));
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',src.id,true);
    update finance.expense_account_allocations set account_title=choice.account_name,allocation_data=allocation,updated_at=changed_at
      where resolution_id=src.id and id=allocation->>'id' and amount=src.total_payment_amount;
    if not found then raise exception '계정 배분이 변경되었습니다.'; end if;
    update finance.expense_resolutions set resolution_data=after_doc,updated_at=changed_at where organization_id=p_org and id=src.id;
    update finance.expense_authorization_bindings set version=version+1 where organization_id=p_org and resolution_id=src.id;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
      values(src.id,'AUTH:SUBMISSION_PREPARE','오학동',p_actor,doc,after_doc);
    perform set_config('finance.legacy_expense_command_org','',true);
    perform set_config('finance.legacy_expense_command_id','',true);
    if rec.expected->>'remember'='true' then
      insert into finance.expense_vendor_rules(organization_id,fiscal_year,vendor,account_title,detail_id,changed_by,updated_at)
        values(p_org,extract(year from src.actual_expense_date),lower(btrim(normalize(vendor,NFKC))),choice.account_name,choice.detail_id,p_actor,changed_at)
        on conflict on constraint expense_vendor_rules_pkey do update set account_title=excluded.account_title,
          detail_id=excluded.detail_id,changed_by=excluded.changed_by,updated_at=excluded.updated_at;
    end if;
    saved := saved+1;
  end loop;
  if saved<>jsonb_array_length(p_expected) then raise exception '분류 대상이 변경되었습니다.'; end if;
  -- Recompute the entire scope together. Leave shortages unlinked for adjustment review.
  preview := finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,null,p_excluded);
  select count(*),jsonb_agg(jsonb_build_object('id',v->>'id','version',v->'version','updatedAt',v->>'updatedAt',
      'referenceDate',preview->>'date','budgetId',e->>'budgetId','detailId',e->>'detailId','budgetMonth',v#>>'{budget,month}'))
      filter(where v->>'state'='PREPARE')
    into matches,ready
    from jsonb_array_elements(p_expected) e join jsonb_array_elements(preview->'rows') v on v->>'id'=e->>'id'
    where v->>'state' in ('PREPARE','BUDGET_SHORTAGE') and v#>>'{budget,id}'=e->>'budgetId'
      and v#>>'{budget,detailId}'=e->>'detailId';
  if matches<>saved then raise exception '공식 예산과 계정을 다시 확인해 주세요.'; end if;
  if ready is not null then
    perform finance.prepare_bank_draft_budget_workflow(p_org,p_actor,p_from,p_through,ready,null,p_excluded);
  end if;
  return saved;
end $$;
