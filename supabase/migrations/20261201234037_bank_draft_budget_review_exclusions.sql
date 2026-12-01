-- Exclusions are scoped to the requested preview. Existing budget entries remain in capacity.
create function finance.bank_draft_budget_preview(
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
    select e.* from finance.budget_effective_entries(p_org) e where e.state in ('PENDING','RESERVED','USED')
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
    select b.*,greatest(-month_after,-year_after,0) as amount,
      change.id as adjustment_id,change.adjustment_no,change.status as adjustment_status
    from balances b left join lateral (
      select a.id,a.adjustment_no,a.status from approval.budget_adjustments a
      where a.organization_id=p_org and a.target_budget_id=b.id
        and (a.status in ('DRAFT','SUBMITTED') or (a.effective_month=b.month_start and a.status='REJECTED'))
      order by (a.status in ('DRAFT','SUBMITTED')) desc,a.updated_at desc,a.id limit 1
    ) change on true where b.month_after<0 or b.year_after<0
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
        'allocationId',d.allocation_id,'remaining',b.month_after,
        'monthlyLimit',b.monthly_limit,'annualLimit',b.annual_limit,
        'monthlyUsed',b.monthly_used,'monthlyReserved',b.monthly_reserved,'monthlyPending',b.monthly_pending,
        'monthlyAdditional',b.month_additional,
        'linkNeeded',d.budget_id is distinct from d.target_id or d.expense_detail_id is distinct from d.detail_id
          or d.budget_month is distinct from d.month_start) end)
      order by d.row_data->>'date',d.row_data->>'number',d.id)
      from reviewed d left join balances b on b.id=d.target_id and b.month_start=d.month_start
      left join shortage s on s.id=b.id and s.month_start=b.month_start),'[]'),
    'shortages',coalesce((select jsonb_agg(jsonb_build_object('budgetId',s.id,'budgetName',s.budget_item,
      'month',s.month_start,'amount',s.amount,'monthlyShortage',greatest(0,-s.month_after),
      'annualShortage',greatest(0,-s.year_after),'draftCount',s.draft_count,
      'monthlyLimit',s.monthly_limit,'monthlyLoad',s.monthly_load,'additional',s.month_additional,
      'adjustmentId',s.adjustment_id,'adjustmentNumber',s.adjustment_no,'adjustmentStatus',s.adjustment_status,
      'reflected',coalesce((select jsonb_agg(jsonb_build_object('id',e.source_kind||':'||e.source_id,
        'resolutionId',r.id,'number',r.resolution_no,'title',coalesce(r.subject,e.title),'amount',e.amount,'state',e.state)
        order by e.amount desc,e.source_kind,e.source_id)
        from entries e left join finance.expense_resolutions r on e.source_kind='RESOLUTION'
          and r.id=e.source_id and r.organization_id=p_org
        where e.budget_id=s.id and e.month=s.month_start),'[]'),
      'sources',funding.sources) order by s.month_start,s.budget_item,s.id)
      from shortage s cross join lateral (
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
        where donor.month_available>=s.amount and donor.year_available>=s.amount
      ) funding),'[]')) into result;
  return result;
end $$;

create function finance.prepare_bank_draft_budget_workflow(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb,p_only text,p_excluded text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  selected jsonb;
  chosen jsonb;
  draft finance.expense_resolutions;
  budget jsonb;
  allocation jsonb;
  document jsonb;
  changed_at timestamptz;
  route_preview jsonb;
  route_selection jsonb;
begin
  if p_expected is null then return finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,p_only,p_excluded); end if;
  if jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected)=0
    or exists(select 1 from jsonb_array_elements(p_expected) v group by v->>'id' having v->>'id' is null or count(*)>1) then
    raise exception '상신 준비 대상을 다시 조회해줘.';
  end if;
  -- Expense commands take the workflow lock before the shared budget lock.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  preview:=finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,p_only,p_excluded);
  for selected in select value from jsonb_array_elements(p_expected) loop
    select value into chosen from jsonb_array_elements(preview->'rows') where value->>'id'=selected->>'id';
    if chosen->>'state' is distinct from 'PREPARE' or selected->>'referenceDate' is distinct from preview->>'date'
      or chosen->>'version' is distinct from selected->>'version' or chosen->>'updatedAt' is distinct from selected->>'updatedAt'
      or chosen#>>'{budget,id}' is distinct from selected->>'budgetId'
      or chosen#>>'{budget,detailId}' is distinct from selected->>'detailId'
      or chosen#>>'{budget,month}' is distinct from selected->>'budgetMonth' then
      raise exception '결의서, 계정 연결 또는 예산이 변경됐어. 준비 대상을 다시 조회해줘.';
    end if;
    budget:=chosen->'budget';
    select * into strict draft from finance.expense_resolutions where id=chosen->>'id' and organization_id=p_org for update;
    if not (budget->>'linkNeeded')::boolean and draft.resolution_data#>>'{budgetSnapshot,budgetPeriod}'=left(budget->>'month',7)
      and draft.resolution_data->>'budgetId'=budget->>'id' then continue; end if;
    changed_at:=clock_timestamp();
    allocation:=draft.resolution_data#>'{accountAllocations,0}'||jsonb_build_object('budgetItem',budget->>'name');
    document:=draft.resolution_data||jsonb_build_object('budgetId',budget->'id','budgetMonth',budget->'month',
      'budgetItem',budget->'name','expenseDetailId',budget->'detailId','operationExpenseDetail',budget->'detailName',
      'correctedAccountSubjectId',budget->'accountId','accountAllocations',jsonb_build_array(allocation),
      'budgetSnapshot',coalesce(nullif(draft.resolution_data->'budgetSnapshot','null'),'{}')||jsonb_build_object(
        'budgetId',budget->'id','budgetPeriod',left(budget->>'month',7),'currentRequestAmount',draft.total_payment_amount,
        'monthlyBudgetAmount',budget->'monthlyLimit','currentAnnualBudgetAmount',budget->'annualLimit',
        'usedAmount',budget->'monthlyUsed','reservedAmount',budget->'monthlyReserved','paymentWaitingAmount',budget->'monthlyReserved',
        'pendingApprovalAmount',(budget->>'monthlyPending')::numeric+(budget->>'monthlyAdditional')::numeric,
        'remainingBudgetAmount',budget->'remaining','expectedUsedAmount',(budget->>'monthlyLimit')::numeric-(budget->>'remaining')::numeric,
        'budgetUsageRate',coalesce(round(100-100*(budget->>'remaining')::numeric/nullif((budget->>'monthlyLimit')::numeric,0),1),0),
        'budgetCheckStatus',case when (budget->>'remaining')::numeric*10<=(budget->>'monthlyLimit')::numeric then '주의' else '정상' end),
      'history',coalesce(nullif(draft.resolution_data->'history','null'),'[]')||jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'actionType','UPDATED','actionLabel','공식 예산 자동 연결',
        'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
        'actorName','오학동','actorTitle','','comment',concat(budget->>'name',' · ',budget->>'detailName',' · ',left(budget->>'month',7)))));
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',draft.id,true);
    update finance.expense_account_allocations set budget_item=budget->>'name',allocation_data=allocation,updated_at=changed_at
      where resolution_id=draft.id and id=budget->>'allocationId';
    if not found then raise exception '결의서 계정 배분이 변경됐어. 준비 대상을 다시 조회해줘.'; end if;
    update finance.expense_resolutions set budget_id=(budget->>'id')::uuid,budget_month=(budget->>'month')::date,
      expense_detail_id=(budget->>'detailId')::uuid,resolution_data=document,updated_at=changed_at
      where organization_id=p_org and id=draft.id and approval_status='작성중';
    if not found then raise exception '결의서 상태가 변경됐어. 준비 대상을 다시 조회해줘.'; end if;
    update finance.expense_authorization_bindings set version=version+1 where organization_id=p_org and resolution_id=draft.id;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
      values(draft.id,'AUTH:BUDGET_PREPARE','오학동',p_actor,draft.resolution_data,document);
    perform set_config('finance.legacy_expense_command_org','',true);
    perform set_config('finance.legacy_expense_command_id','',true);
  end loop;

  route_preview:=finance.prepare_bank_draft_submissions(p_org,p_actor,p_from,p_through);
  select jsonb_agg(r||jsonb_build_object('referenceDate',preview->>'date')) into route_selection
    from jsonb_array_elements(route_preview->'rows') r join jsonb_array_elements(p_expected) s on s->>'id'=r->>'id'
    where r->>'state'='PREPARE';
  if route_selection is not null then
    perform finance.prepare_bank_draft_submissions(p_org,p_actor,p_from,p_through,route_selection);
  end if;
  preview:=finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,p_only,p_excluded);
  if (select count(*) from jsonb_array_elements(preview->'rows') r join jsonb_array_elements(p_expected) s on s->>'id'=r->>'id'
    where r->>'state'='READY')<>jsonb_array_length(p_expected) then
    raise exception '공식 예산 또는 결재선이 변경됐어. 준비 대상을 다시 조회해줘.';
  end if;
  return preview||jsonb_build_object('prepared',jsonb_array_length(p_expected));
end $$;

create function finance.create_bank_draft_budget_adjustment(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_budget uuid,p_month date,
  p_source uuid,p_amount numeric,p_reason text,p_authority text,p_excluded text[]
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  shortage jsonb;
  donor jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  preview:=finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,null,p_excluded);
  select value into shortage from jsonb_array_elements(preview->'shortages')
    where value->>'budgetId'=p_budget::text and value->>'month'=p_month::text;
  if shortage->>'adjustmentStatus' in ('DRAFT','SUBMITTED') then
    raise exception '이 예산과 귀속월에 진행 중인 예산변경이 있어. 기존 예산변경을 확인해줘.';
  end if;
  select value into donor from jsonb_array_elements(shortage->'sources') where value->>'id'=p_source::text;
  if shortage is null or donor is null or (shortage->>'amount')::numeric is distinct from p_amount then
    raise exception '부족액 또는 차감 가능 잔액이 바뀌었어. 준비 대상을 다시 조회해줘.';
  end if;
  return approval.budget_governance_command(p_org,p_actor,'CREATE_ADJUSTMENT',jsonb_build_object(
    'fiscal_year',extract(year from p_month),'effective_month',p_month,'adjustment_type',donor->>'type',
    'source_budget_id',p_source,'target_budget_id',p_budget,'amount',p_amount,'reason',p_reason,'authority_reference',p_authority));
end $$;

-- Keep earlier app versions on the same calculation with an empty review selection.
create or replace function finance.bank_draft_budget_preview(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_only text default null
) returns jsonb language sql security invoker set search_path='' as $$
  select finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,p_only,array[]::text[]);
$$;

create or replace function finance.prepare_bank_draft_budget_workflow(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_expected jsonb default null,p_only text default null
) returns jsonb language sql security invoker set search_path='' as $$
  select finance.prepare_bank_draft_budget_workflow(p_org,p_actor,p_from,p_through,p_expected,p_only,array[]::text[]);
$$;

create or replace function finance.create_bank_draft_budget_adjustment(
  p_org uuid,p_actor uuid,p_from date,p_through date,p_budget uuid,p_month date,
  p_source uuid,p_amount numeric,p_reason text,p_authority text
) returns jsonb language sql security invoker set search_path='' as $$
  select finance.create_bank_draft_budget_adjustment(p_org,p_actor,p_from,p_through,p_budget,p_month,
    p_source,p_amount,p_reason,p_authority,array[]::text[]);
$$;

revoke all on function finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[]),
  finance.prepare_bank_draft_budget_workflow(uuid,uuid,date,date,jsonb,text,text[]),
  finance.create_bank_draft_budget_adjustment(uuid,uuid,date,date,uuid,date,uuid,numeric,text,text,text[]) from public,anon,authenticated;
grant execute on function finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[]),
  finance.prepare_bank_draft_budget_workflow(uuid,uuid,date,date,jsonb,text,text[]),
  finance.create_bank_draft_budget_adjustment(uuid,uuid,date,date,uuid,date,uuid,numeric,text,text,text[]) to service_role;
notify pgrst,'reload schema';
