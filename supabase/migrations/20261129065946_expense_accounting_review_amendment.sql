create function finance.assert_expense_accounting_reviewer(source finance.expense_resolutions, p_actor uuid)
returns integer language plpgsql stable security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  binding finance.expense_authorization_bindings;
  line jsonb := source.resolution_data->'approvalLine';
  current_step jsonb;
  step_order integer;
begin
  member := finance.workflow_actor(source.organization_id,p_actor);
  if not (member.permissions && array['ADMIN','APPROVE','PAY'])
    or source.approval_status is distinct from '승인대기'
    or source.resolution_data->>'approvalStatus' is distinct from '승인대기'
    or source.payment_status is distinct from '지급전'
    or source.voucher_no is not null or source.voucher_status is not null
    or source.disbursed_at is not null or coalesce(source.actual_paid_amount,0)<>0
    or source.expense_kind='PETTY_CASH_BATCH' or source.resolution_data->>'expenseKind'='PETTY_CASH_BATCH'
    or source.resolution_data->>'creationSource'='SMALL_EXPENSE'
    or source.resolution_data->>'approvalSkipReason'='소액경비 일괄결의' then
    raise exception '회계검토 중 보완할 수 있는 승인대기 문서가 아니야.';
  end if;
  select * into binding from finance.expense_authorization_bindings
    where organization_id=source.organization_id and resolution_id=source.id;
  select value, ordinality::integer into current_step, step_order
    from jsonb_array_elements(line) with ordinality where value->>'status'='결재대기';
  if binding.author_user_id is null or binding.author_user_id=p_actor or step_order is null
    or (select count(*) from jsonb_array_elements(line) s where s->>'status'='결재대기')<>1
    or not exists(select 1 from jsonb_array_elements(line) with ordinality s(value,ord)
      where s.ord>step_order and s.value->>'role'='최종결재' and s.value->>'status'='대기')
    or coalesce(current_step->>'role','') not in ('회계검토','검토')
    or not exists(select 1 from jsonb_array_elements(binding.steps) b
      where b->>'order'=step_order::text and b->>'approver_user_id'=p_actor::text
        and b->'legacy_step'=current_step-'status'-'processedAt') then
    raise exception '현재 차례에 연결된 회계검토자만 보완할 수 있어.';
  end if;
  return binding.version;
end $$;

create function finance.expense_review_budget_month(source finance.expense_resolutions)
returns date language sql immutable security invoker set search_path='' as $$
  select coalesce(source.budget_month,date_trunc('month',coalesce(source.actual_expense_date,source.accounting_date)::timestamp)::date)
$$;

create function finance.expense_review_classification_choices(p_source finance.expense_resolutions)
returns table(account_id uuid,account_name text,budget_id uuid,budget_name text,detail_id uuid,detail_name text)
language sql stable security invoker set search_path='' as $$
  select s.id,s.name,b.id,b.budget_item,d.id,d.name
  from finance.account_subject_budget_links l
  join finance.account_subjects s on s.id=l.account_subject_id and s.organization_id=l.organization_id
  join approval.budgets b on b.id=l.budget_id and b.organization_id=l.organization_id
  join finance.expense_detail_items d on d.budget_id=b.id
  where l.organization_id=p_source.organization_id and l.status='ACTIVE'
    and s.is_active and s.subject_type='지출' and s.normal_balance='차변'
    and d.is_active and d.status='CONFIRMED' and b.mapping_status='CONFIRMED'
    and b.fiscal_year=extract(year from finance.expense_review_budget_month(p_source))
    and (p_source.approval_document_id is null or b.id=p_source.budget_id)
$$;

create function finance.expense_review_classification_block(source finance.expense_resolutions)
returns text language plpgsql stable security invoker set search_path='' as $$
declare
  month_start date := finance.expense_review_budget_month(source);
  items jsonb := coalesce(nullif(source.resolution_data->'expenseItems','null'),'[]');
begin
  if month_start is null or coalesce(source.total_payment_amount,0)<=0 then
    return '회계 귀속월과 결의 금액을 작성자와 확인해줘.';
  end if;
  if jsonb_array_length(coalesce(nullif(source.resolution_data->'accountAllocations','null'),'[]'))>1
    or (select count(*) from finance.expense_account_allocations where resolution_id=source.id)>1
    or (source.resolution_data->>'resolutionType'='BATCH' and (
      (select count(distinct (i->>'accountTitle',i->>'budgetItem')) from jsonb_array_elements(items) i)>1
      or (select coalesce(sum((i->>'totalAmount')::numeric),0) from jsonb_array_elements(items) i)<>source.total_payment_amount
    )) then
    return '계정·예산이 여러 항목으로 나뉜 결의서는 작성자가 배분을 확인한 뒤 다시 상신해줘.';
  end if;
  if exists(select 1 from finance.reimbursement_periods p where p.organization_id=source.organization_id
    and p.status='CLOSED' and p.month in (month_start,date_trunc('month',source.accounting_date)::date)) then
    return '마감된 월의 계정·예산은 월 예산·마감에서 검토해줘.';
  end if;
  if exists(select 1 from finance.budget_source_assignments a where a.organization_id=source.organization_id
    and a.source_kind='RESOLUTION' and a.source_id=source.id) then
    return '별도 배정이 적용된 예산은 월 예산·마감에서 검토해줘.';
  end if;
  if source.approval_document_id is not null and (source.budget_id is null or not exists(
    select 1 from approval.documents d where d.id=source.approval_document_id and d.organization_id=source.organization_id
      and d.deleted_at is null and d.approval_status='APPROVED' and d.amount>=source.total_payment_amount
  ) or exists(select 1 from approval.budget_reservations r
    where r.document_id=source.approval_document_id and r.status not in ('RELEASED','CONSUMED')
      and r.status is not null and r.budget_id is distinct from source.budget_id)) then
    return '연결 기안의 승인 예산과 집행 범위를 작성자와 확인해줘.';
  end if;
  return null;
end $$;

create function finance.expense_accounting_review_options(p_org uuid,p_actor uuid,p_id text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  source finance.expense_resolutions;
  blocked text;
begin
  select * into source from finance.expense_resolutions
    where id=p_id and organization_id=p_org and deleted_at is null;
  if not found then raise exception '지출결의서를 찾을 수 없어.'; end if;
  perform finance.assert_expense_accounting_reviewer(source,p_actor);
  blocked := finance.expense_review_classification_block(source);
  return jsonb_strip_nulls(jsonb_build_object('blockedReason',blocked,'options',coalesce((
    select jsonb_agg(jsonb_build_object('accountId',c.account_id,'accountName',c.account_name,
      'budgetId',c.budget_id,'budgetName',c.budget_name,'detailId',c.detail_id,'detailName',c.detail_name)
      order by c.account_name,c.budget_name,c.detail_name,c.detail_id)
    from finance.expense_review_classification_choices(source) c where blocked is null
  ),'[]')));
end $$;

create function finance.amend_expense_accounting_review(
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
  annual_load numeric;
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
    select coalesce(sum(e.amount),0) into annual_load from finance.budget_effective_entries(p_org) e
      where e.budget_id=classification.budget_id and e.state in ('USED','RESERVED','PENDING');
    if budget_row is null then raise exception '보완 후 공식 예산 집계를 확인하지 못했어.'; end if;
    used_amount := (budget_row->>'quick_amount')::numeric+(budget_row->>'personal_amount')::numeric
      +(budget_row->>'resolution_amount')::numeric+(budget_row->>'manual_amount')::numeric;
    expected_amount := used_amount+(budget_row->>'reserved_amount')::numeric+(budget_row->>'pending_amount')::numeric;
    remaining_amount := (budget_row->>'monthly_amount')::numeric-expected_amount;
    if remaining_amount<0 or annual_load>(budget_row->>'approved_amount')::numeric then
      raise exception '변경 후 월 또는 연간 예산을 초과해. 작성자와 확인한 뒤 다시 상신해줘.';
    end if;
    usage_rate := coalesce(round(100*expected_amount/nullif((budget_row->>'monthly_amount')::numeric,0),1),0);
    after_data := after_data || jsonb_build_object('budgetSnapshot',jsonb_build_object(
      'budgetId',classification.budget_id,'budgetPeriod',to_char(month_start,'YYYY-MM'),'calculationBasis',classification.budget_name,
      'budgetCheckStatus',case when usage_rate>=90 then '주의' else '정상' end,
      'currentRequestAmount',source.total_payment_amount,'currentAnnualBudgetAmount',budget_row->'approved_amount',
      'monthlyBudgetAmount',budget_row->'monthly_amount','paymentWaitingAmount',budget_row->'reserved_amount',
      'pendingApprovalAmount',budget_row->'pending_amount','previousAnnualBudgetAmount',0,'usedAmount',used_amount,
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

revoke all on function finance.assert_expense_accounting_reviewer(finance.expense_resolutions,uuid),
  finance.expense_review_budget_month(finance.expense_resolutions),
  finance.expense_review_classification_choices(finance.expense_resolutions),
  finance.expense_review_classification_block(finance.expense_resolutions),
  finance.expense_accounting_review_options(uuid,uuid,text),
  finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text) from public,anon,authenticated;
grant execute on function finance.assert_expense_accounting_reviewer(finance.expense_resolutions,uuid),
  finance.expense_review_budget_month(finance.expense_resolutions),
  finance.expense_review_classification_choices(finance.expense_resolutions),
  finance.expense_review_classification_block(finance.expense_resolutions),
  finance.expense_accounting_review_options(uuid,uuid,text),
  finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text) to service_role;
notify pgrst, 'reload schema';
