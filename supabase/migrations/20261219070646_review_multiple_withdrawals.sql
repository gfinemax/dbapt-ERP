-- The original single-withdrawal snapshot stays wire-compatible. Multiple
-- withdrawals are returned in a stable order and verified as a complete set.
create or replace function finance.review_bank_context(src finance.expense_resolutions)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  ids uuid[];
  links jsonb:=src.resolution_data->'bankTransactions';
  items jsonb:=src.resolution_data->'expenseItems';
  batch boolean:=src.resolution_data->>'resolutionType'='BATCH';
  snapshots jsonb;
  n integer;
begin
  if src.expense_kind is distinct from 'BANK_POST_APPROVAL' then return null; end if;
  ids:=array(select finance.vat_bank_ids(src) order by 1);
  n:=cardinality(ids);
  if n=0 or (select count(*) from finance.bank_transactions t where t.organization_id=src.organization_id
      and t.id=any(ids) and t.deleted_at is null and t.withdrawal_amount>0
      and t.classification_status in ('UNREVIEWED','RECOMMENDED','CONFIRMED'))<>n
    or (select sum(t.withdrawal_amount) from finance.bank_transactions t
      where t.organization_id=src.organization_id and t.id=any(ids)) is distinct from src.total_payment_amount then
    return jsonb_build_object('blockedReason','연결된 출금 건수와 금액, 분류 상태를 확인해 주세요.');
  end if;
  if finance.accounting_resolution_managed(src.organization_id,src.id) or finance.expense_vat_locked(src)
    or exists(select 1 from finance.vouchers where organization_id=src.organization_id and deleted_at is null
      and (bank_transaction_id=any(ids) or expense_resolution_id=src.id)) then
    return jsonb_build_object('blockedReason','전표가 있거나 마감·신고 잠금 또는 통합 회계 관리 대상인 거래입니다.');
  end if;
  if exists(select 1 from finance.expense_resolutions r where r.organization_id=src.organization_id
      and r.deleted_at is null and r.id<>src.id and ids && array(select finance.vat_bank_ids(r)))
    or exists(select 1 from finance.expense_resolution_bank_transactions l
      join finance.expense_resolutions r on r.id=l.resolution_id and r.deleted_at is null
      where l.bank_transaction_id=any(ids) and l.resolution_id<>src.id)
    or exists(select 1 from finance.expense_resolution_bank_transactions l
      where l.resolution_id=src.id and (l.organization_id<>src.organization_id or not (l.bank_transaction_id=any(ids)))) then
    return jsonb_build_object('blockedReason','다른 결의서나 출금에도 연결돼 있습니다. 연결 내역을 먼저 확인해 주세요.');
  end if;

  if n>1 then
    -- Verify the persisted association, original amount and calendar date for
    -- every item. Equality of the grand total alone cannot catch swapped rows.
    if jsonb_array_length(links) is distinct from n
      or (select count(distinct x->>'id') from jsonb_array_elements(links) x)<>n
      or (select count(*) from jsonb_array_elements(links) x
        join finance.expense_resolution_bank_transactions l on l.resolution_id=src.id
          and l.organization_id=src.organization_id and l.bank_transaction_id::text=x->>'id'
        join finance.bank_transactions t on t.id=l.bank_transaction_id and t.organization_id=l.organization_id
        where t.id=any(ids) and l.amount=t.withdrawal_amount and l.amount=(x->>'amount')::numeric
          and l.transaction_date=(x->>'transactionDate')::date
          and l.transaction_date=coalesce(nullif(t.raw_payload->>'transaction_date','')::date,
            (t.transacted_at at time zone 'Asia/Seoul')::date)
          and l.item_id is not distinct from nullif(x->>'itemId',''))<>n then
      return jsonb_build_object('blockedReason','출금별 연결 정보와 거래일, 금액이 일치하지 않습니다.');
    end if;
    if batch and (jsonb_array_length(items) is distinct from n
      or (select count(*) from finance.expense_resolution_items ri where ri.resolution_id=src.id and ri.item_kind='BATCH')<>n
      or (select count(distinct l.bank_transaction_id) from jsonb_array_elements(items) i
        join finance.expense_resolution_bank_transactions l on l.resolution_id=src.id
          and l.organization_id=src.organization_id and l.bank_transaction_id::text=i->>'bankTransactionId'
          and l.item_id=i->>'id' and l.amount=(i->>'totalAmount')::numeric and l.transaction_date=(i->>'expenseDate')::date
        join finance.expense_resolution_items ri on ri.resolution_id=src.id and ri.item_kind='BATCH'
          and ri.id=l.item_id and ri.total_amount=l.amount
        where ri.item_data->>'accountTitle'=i->>'accountTitle'
          and ri.item_data->>'budgetItem' is not distinct from i->>'budgetItem'
          and ri.item_data->>'bankTransactionId'=i->>'bankTransactionId')<>n) then
      return jsonb_build_object('blockedReason','지출 항목별 출금 연결과 배분 금액을 확인해 주세요.');
    end if;
  end if;

  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',t.id,'amount',t.withdrawal_amount,
    'accountId',t.confirmed_account_subject_id,'name',coalesce(s.name,'미연결'),
    'status',t.classification_status,'stamp',extract(epoch from t.classified_at)::text,
    'transactionDate',case when n>1 then l.transaction_date end,'itemId',case when n>1 then l.item_id end))
    order by l.transaction_date,t.id) into snapshots
  from finance.bank_transactions t left join finance.account_subjects s
    on s.organization_id=t.organization_id and s.id=t.confirmed_account_subject_id
  left join finance.expense_resolution_bank_transactions l on l.organization_id=t.organization_id
    and l.resolution_id=src.id and l.bank_transaction_id=t.id
  where t.organization_id=src.organization_id and t.id=any(ids);
  return case when n=1 then snapshots->0 else snapshots end;
end $$;
revoke all on function finance.review_bank_context(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.review_bank_context(finance.expense_resolutions) to service_role;


-- Only update generated labels. A manual title in the form still wins.
create or replace function finance.review_item_names(src finance.expense_resolutions, new_title text)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select case when src.expense_kind='BANK_POST_APPROVAL' and src.resolution_data->>'resolutionType'='BATCH'
    and jsonb_array_length(src.resolution_data->'bankTransactions')>1 then (
    select coalesce(jsonb_object_agg(i->>'id',concat_ws(' ',i->>'expenseDate',i->>'vendorName',new_title)), '{}')
    from jsonb_array_elements(src.resolution_data->'expenseItems') i
    where nullif(i->>'id','') is not null and i->>'accountTitle'<>new_title
      and i->>'itemTitle'=(i->>'expenseDate')||' '||(i->>'vendorName')||' '||(i->>'accountTitle')
  ) else (
  with original as (
    select coalesce(nullif(src.resolution_data#>>'{accountAllocations,0,accountTitle}',''),
      src.resolution_data->>'representativeAccountTitle') as title
  )
  select coalesce(jsonb_object_agg(it->>'id',new_title||substr(it->>'itemName',length(o.title)+1)), '{}')
    from original o cross join jsonb_array_elements(nullif(src.resolution_data->'singleItems','null')) it
    where src.expense_kind='BANK_POST_APPROVAL' and src.resolution_data->>'resolutionType'='SINGLE'
      and nullif(it->>'id','') is not null and nullif(o.title,'') is not null and new_title<>o.title
      and (it->>'itemName'=o.title or starts_with(it->>'itemName',o.title||' / '))
  ) end
$$;
revoke all on function finance.review_item_names(finance.expense_resolutions,text) from public,anon,authenticated;
grant execute on function finance.review_item_names(finance.expense_resolutions,text) to service_role;

create or replace function finance.expense_accounting_review_options(p_org uuid,p_actor uuid,p_id text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  source finance.expense_resolutions;
  blocked text;
  bank jsonb;
begin
  select * into source from finance.expense_resolutions
    where id=p_id and organization_id=p_org and deleted_at is null;
  if not found then raise exception '지출결의서를 찾을 수 없어.'; end if;
  perform finance.assert_expense_accounting_reviewer(source,p_actor);
  blocked := finance.expense_review_classification_block(source);
  if blocked is null then
    bank:=finance.review_bank_context(source);
    blocked:=bank->>'blockedReason';
    if bank is not null and blocked is null and not ('ADMIN'=any((finance.workflow_actor(p_org,p_actor)).permissions)) then
      blocked:='통장 계정을 함께 변경하려면 관리자 권한이 있는 회계검토자가 필요합니다.';
    end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('bank',case when blocked is null and jsonb_typeof(bank)='object' then bank end,
    'banks',case when blocked is null and jsonb_typeof(bank)='array' then bank end,
    'blockedReason',blocked,'options',coalesce((
    select jsonb_agg(jsonb_build_object('accountId',c.account_id,'accountName',c.account_name,
      'budgetId',c.budget_id,'budgetName',c.budget_name,'detailId',c.detail_id,'detailName',c.detail_name,
      'itemNames',nullif(finance.review_item_names(source,c.account_name),'{}'::jsonb))
      order by c.account_name,c.budget_name,c.detail_name,c.detail_id)
    from finance.review_debit_choices(source) c where blocked is null
  ),'[]')));
end
$$;

create or replace function finance.amend_expense_accounting_review(
  p_org uuid,p_actor uuid,p_id text,p_version integer,p_reason text,p_patch jsonb,p_key text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  source finance.expense_resolutions;
  prior finance.expense_authorization_operations;
  classification record;
  bank jsonb;
  bank_row finance.bank_transactions;
  snapshot jsonb;
  bank_index integer:=0;
  saved_bank record;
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
    or p_patch - array['subject','reason','memo','itemNames','itemPurposes','classification','bank','banks'] <> '{}' then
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
  if p_patch ?| array['bank','banks'] and (not (p_patch ? 'classification') or source.expense_kind is distinct from 'BANK_POST_APPROVAL') then
    raise exception '통장거래의 계정 변경 대상을 확인해 주세요.';
  end if;
  if p_patch ? 'classification' then
    if jsonb_typeof(p_patch->'classification') is distinct from 'object'
      or (p_patch->'classification') - array['accountId','budgetId','detailId'] <> '{}' then
      raise exception '계정과목과 예산 세부항목만 변경할 수 있어.';
    end if;
    blocked := finance.expense_review_classification_block(source);
    if blocked is not null then raise exception '%',blocked; end if;
    select * into classification from finance.review_debit_choices(source) c
      where c.account_id::text=p_patch#>>'{classification,accountId}' and c.budget_id::text=p_patch#>>'{classification,budgetId}'
        and c.detail_id::text=p_patch#>>'{classification,detailId}';
    if not found then raise exception '유효한 계정과목과 연결된 공식 예산 세부항목을 선택해줘.'; end if;
    if source.expense_kind='BANK_POST_APPROVAL' then
      perform finance.workflow_actor(p_org,p_actor,'ADMIN');
      -- Lock the complete set in deterministic order before checking the preview.
      perform 1 from finance.bank_transactions t where t.organization_id=p_org
        and t.id in (select finance.vat_bank_ids(source)) order by t.id for update;
      perform 1 from finance.expense_resolution_bank_transactions l
        where l.organization_id=p_org and l.resolution_id=p_id order by l.bank_transaction_id for update;
      perform 1 from finance.expense_resolution_items i where i.resolution_id=p_id order by i.id for update;
      bank := finance.review_bank_context(source);
      if bank ? 'blockedReason' then raise exception '%',bank->>'blockedReason'; end if;
      if bank is null or (p_patch ? 'bank' and p_patch ? 'banks')
        or bank is distinct from (case when jsonb_typeof(bank)='array' then p_patch->'banks' else p_patch->'bank' end) then
        raise exception '통장거래가 변경되었습니다. 결의서를 다시 열고 계정을 확인해 주세요.';
      end if;
      -- A user-entered item name takes precedence over a generated name.
      p_patch:=jsonb_set(p_patch,'{itemNames}',finance.review_item_names(source,classification.account_name)
        || coalesce(p_patch->'itemNames','{}'::jsonb));
    end if;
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
    for snapshot in select value from jsonb_array_elements(case
      when bank is null then '[]'::jsonb when jsonb_typeof(bank)='array' then bank else jsonb_build_array(bank) end)
    loop
      bank_index:=bank_index+1;
      select * into strict bank_row from finance.bank_transactions t
        where t.organization_id=p_org and t.id=(snapshot->>'id')::uuid and t.deleted_at is null;
      if bank_row.confirmed_account_subject_id=classification.account_id and bank_row.classification_status='CONFIRMED' then
        continue;
      end if;
      select * into strict saved_bank from finance.save_bank_transaction_review(
        p_org,p_actor,bank_row.id,classification.account_id,bank_row.classification_note,'CONFIRM');
      if saved_bank.transaction_id is distinct from bank_row.id
        or saved_bank.account_subject_id is distinct from classification.account_id
        or saved_bank.classification_status is distinct from 'CONFIRMED' then
        raise exception '통장 계정을 변경하지 못했습니다. 보완 내용을 저장하지 않았습니다.';
      end if;
      changes:=changes||jsonb_build_array(jsonb_build_object('label',
        case when jsonb_typeof(bank)='array' then format('출금 %s · %s · %s원',bank_index,
          snapshot->>'transactionDate',to_char(bank_row.withdrawal_amount,'FM999,999,999,999,999,990'))
        else '통장 계정 · 최종 승인 시 전표 차변' end,
        'before',snapshot->>'name','after',classification.account_name));
    end loop;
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
end
$$;

revoke all on function finance.expense_accounting_review_options(uuid,uuid,text),
  finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)
  from public,anon,authenticated;
grant execute on function finance.expense_accounting_review_options(uuid,uuid,text),
  finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text) to service_role;

notify pgrst,'reload schema';
