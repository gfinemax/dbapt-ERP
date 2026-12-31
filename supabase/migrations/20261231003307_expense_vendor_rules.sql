-- Merchant defaults are scoped to a single organization and budget year.
create table finance.expense_vendor_rules (
  organization_id uuid not null,
  fiscal_year integer not null check (fiscal_year between 1900 and 9999),
  vendor text not null check (length(btrim(vendor)) between 1 and 200),
  account_title text not null,
  detail_id uuid not null,
  changed_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key(organization_id,fiscal_year,vendor)
);
alter table finance.expense_vendor_rules enable row level security;
revoke all on finance.expense_vendor_rules from public,anon,authenticated;
grant select,insert,update,delete on finance.expense_vendor_rules to service_role;

create function finance.expense_vendor_context(p_org uuid,p_year integer,p_actor uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with history as (
    select coalesce(nullif(btrim(resolution_data->>'vendorName'),''),btrim(resolution_data->>'representativeVendorName')) as vendor,
      coalesce(nullif(btrim(resolution_data#>>'{accountAllocations,0,accountTitle}'),''),
        btrim(resolution_data->>'representativeAccountTitle')) as account,
      expense_detail_id as detail,
      case when approval_status='승인완료' or voucher_status='전표확정' then 'confirmed' else 'draft' end as kind
    from finance.expense_resolutions r
    where organization_id=p_org and deleted_at is null
      and coalesce(actual_expense_date,accounting_date) between make_date(p_year,1,1) and make_date(p_year,12,31)
      and (approval_status='승인완료' or voucher_status='전표확정'
        or (approval_status='작성중' and exists(select 1 from finance.expense_authorization_bindings b
          where b.organization_id=p_org and b.resolution_id=r.id and b.author_user_id=p_actor)))
      and resolution_data->>'resolutionType'='SINGLE'
      and jsonb_array_length(coalesce(nullif(resolution_data->'accountAllocations','null'),'[]'))<=1
    union
    select vendor,account_title,detail_id,'rule' from finance.expense_vendor_rules
      where organization_id=p_org and fiscal_year=p_year
  )
  select jsonb_build_object('year',p_year,
    'choices',coalesce((select jsonb_agg(jsonb_build_object('accountTitle',c.account_name,
      'detailId',c.detail_id,'name',c.detail_name,'budgetId',c.budget_id,'budgetItem',c.budget_name,'code',d.code)
      order by c.account_name,c.budget_name,c.detail_name)
      from finance.expense_review_classification_choices(jsonb_populate_record(null::finance.expense_resolutions,
        jsonb_build_object('organization_id',p_org,'actual_expense_date',make_date(p_year,1,1)))) c
      join finance.expense_detail_items d on d.id=c.detail_id),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('vendor',vendor,'accountTitle',account,'detailId',detail,'kind',kind))
      from history where nullif(vendor,'') is not null and (detail is not null or coalesce(account,'') not in ('','-','운영비','미지정','미분류'))),'[]'))
$$;

create function finance.classify_vendor_drafts(p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_excluded text[])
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
    if nullif(vendor,'') is null or vendor is distinct from rec.expected->>'vendor'
      or nullif(doc->>'currentApprover','') is not null
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'approvalLine','null'),'[]')) step
        where nullif(step->>'signedAt','') is not null or nullif(step->>'signature','') is not null)
      or nullif(doc->>'budgetId','') is not null or nullif(doc->>'expenseDetailId','') is not null
      or coalesce(btrim(doc#>>'{accountAllocations,0,accountTitle}'),'') not in ('','-','미분류','미지정','운영비',choice.account_name)
      or coalesce(btrim(doc->>'representativeAccountTitle'),'') not in ('','-','미분류','미지정','운영비',choice.account_name)
      or coalesce(btrim(doc->>'operationExpenseDetail'),'') not in ('','-','미분류','미지정','운영비',choice.account_name,choice.detail_name)
      or coalesce(btrim(doc->>'budgetItem'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||choice.account_name)
      or coalesce(btrim(doc#>>'{accountAllocations,0,budgetItem}'),'') not in ('','미지정','운영비',choice.budget_name,'예산 미편성 > '||choice.account_name)
      or coalesce(nullif(doc->>'correctedAccountSubjectId',''),choice.account_id::text)<>choice.account_id::text
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'history','null'),'[]')) h
        where coalesce(h->>'actionType','') not in ('CREATED','UPDATED','SAVED_DRAFT'))
      or not exists(select 1 from finance.bank_transactions t where t.organization_id=p_org and t.id=src.bank_transaction_id
        and t.deleted_at is null and (t.confirmed_account_subject_id is null or t.confirmed_account_subject_id=choice.account_id))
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

revoke all on function finance.expense_vendor_context(uuid,integer,uuid),
  finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[]) from public,anon,authenticated;
grant execute on function finance.expense_vendor_context(uuid,integer,uuid),
  finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[]) to service_role;
-- The current withdrawal editor records both CREATED and SAVED_DRAFT.
-- Keep the deployed policy and project validation of the existing supplement command.
do $migration$
declare
  definition text := pg_get_functiondef('finance.supplement_bank_drafts(uuid,uuid,date,date,text[],jsonb,jsonb)'::regprocedure);
  old_check constant text := $check$coalesce(h->>'actionType','') not in ('CREATED','UPDATED')$check$;
  new_check constant text := $check$coalesce(h->>'actionType','') not in ('CREATED','UPDATED','SAVED_DRAFT')$check$;
begin
  if strpos(definition,old_check)>0 then
    execute replace(definition,old_check,new_check);
  elsif strpos(definition,new_check)=0 then
    raise exception '일괄 보완 이력 검증 조건을 확인해 주세요.';
  end if;
end $migration$;
notify pgrst,'reload schema';
