-- Prepare the established author/reviewer/chair route without issuing an approval request.
create function finance.prepare_bank_draft_submissions(
  p_org uuid, p_actor uuid, p_from date, p_through date, p_expected jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  source finance.expense_resolutions;
  binding finance.expense_authorization_bindings;
  entry record;
  reviewer uuid;
  final_approver uuid;
  reviewer_count integer;
  final_count integer;
  today date := (now() at time zone 'Asia/Seoul')::date;
  policy jsonb;
  line jsonb := '[{"approver":"장현제","order":1,"role":"회계검토","status":"대기"},{"approver":"안동연","order":2,"role":"최종결재","status":"대기"}]';
  participants jsonb := '[{"action":"회계검토","approvalOrder":1,"name":"장현제","title":"이사"},{"action":"작성","name":"오학동","title":"사무국장"},{"action":"최종결재","approvalOrder":2,"name":"안동연","title":"조합장"}]';
  expected_steps jsonb;
  before_doc jsonb;
  after_doc jsonb;
  selected jsonb;
  reason_code text;
  history_item jsonb;
  results jsonb := '[]';
  changed_count integer := 0;
  changed_at timestamptz;
begin
  member := finance.workflow_actor(p_org,p_actor,'ADMIN');
  if btrim(member.display_name) is distinct from '오학동' or not exists(
    select 1 from core.organizations where id=p_org and status='active'
  ) then raise exception '연결된 작성자 오학동 관리자 계정에서 상신 준비를 할 수 있어.'; end if;
  if p_from is null or p_through is null or p_from>p_through or p_through>today or p_through-p_from>366 then
    raise exception '실제 지출일 범위를 1년 이내로 확인해줘.';
  end if;
  if today<date '2026-07-01' then raise exception '장현제 회계검토 권한 적용일을 확인해줘.'; end if;
  select count(*) filter(where display_name='장현제'),count(*) filter(where display_name='안동연'),
    (array_agg(user_id) filter(where display_name='장현제'))[1],(array_agg(user_id) filter(where display_name='안동연'))[1]
  into reviewer_count,final_count,reviewer,final_approver
  from finance.reimbursement_members
  where organization_id=p_org and active and display_name in ('장현제','안동연') and permissions && array['ADMIN','APPROVE','PAY'];
  if reviewer_count<>1 or final_count<>1 or p_actor in (reviewer,final_approver) or reviewer=final_approver then
    raise exception '장현제와 안동연의 활성 결재 계정을 먼저 확인해줘.';
  end if;
  policy := jsonb_build_object('kind','CURRENT','referenceDate',to_char(today,'YYYY-MM-DD'),
    'version','organization-approval-2026-07-v1','directorHiredOn','2026-06-22','directorApprovalFrom','2026-07-01');
  expected_steps := jsonb_build_array(
    jsonb_build_object('order',1,'approver_user_id',reviewer,'legacy_step',(line->0)-'status'),
    jsonb_build_object('order',2,'approver_user_id',final_approver,'legacy_step',(line->1)-'status')
  );
  if p_expected is not null then
    if jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected)=0
      or exists(select 1 from jsonb_array_elements(p_expected) v group by v->>'id' having v->>'id' is null or count(*)>1) then
      raise exception '상신 준비 대상을 다시 조회해줘.';
    end if;
    -- Serialize against draft saving, binding changes, and approval commands.
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  end if;

  for entry in
    select r as resolution, b as authorization, a.id as official_budget
    from finance.expense_resolutions r
    join finance.expense_authorization_bindings b on b.resolution_id=r.id and b.organization_id=r.organization_id
    left join approval.budgets a on a.id=r.budget_id and a.organization_id=r.organization_id
      and a.fiscal_year=extract(year from r.budget_month) and a.mapping_status='CONFIRMED'
    where r.organization_id=p_org and b.author_user_id=p_actor and r.deleted_at is null
      and r.expense_kind='BANK_POST_APPROVAL' and r.approval_status='작성중'
      and r.actual_expense_date between p_from and p_through
    order by r.actual_expense_date,r.resolution_no,r.id
  loop
    source := entry.resolution;
    binding := entry.authorization;
    before_doc := source.resolution_data;
    reason_code := case
      when before_doc->>'approvalStatus' is distinct from '작성중'
        or before_doc->>'paymentStatus' is distinct from '지급전' or source.payment_status is distinct from '지급전'
        or coalesce(before_doc->>'author','') !~ '^오학동([[:space:]]|$)'
        or source.voucher_no is not null or source.voucher_status is not null or source.approved_at is not null
        or source.disbursed_at is not null or coalesce(source.actual_paid_amount,0)>0
        or nullif(before_doc->>'voucherNo','') is not null or nullif(before_doc->>'voucherStatus','') is not null
        or coalesce((before_doc->>'voucherGenerated')::boolean,false)
        or nullif(before_doc->>'paidAt','') is not null or nullif(before_doc->>'disbursedAt','') is not null
        or nullif(before_doc->>'approvedAt','') is not null or coalesce((before_doc->>'actualPaidAmount')::numeric,0)>0
        or before_doc#>>'{approvalPolicy,kind}'='HISTORICAL'
        or exists(select 1 from jsonb_array_elements(coalesce(nullif(before_doc->'history','null'),'[]')) h where h->>'actionType'='APPROVED')
        or exists(select 1 from jsonb_array_elements(coalesce(nullif(before_doc->'approvalLine','null'),'[]')) l where l->>'status'='승인완료')
        then 'RECORD_REVIEW'
      when entry.official_budget is null or source.budget_month is null
        or before_doc#>>'{budgetSnapshot,budgetPeriod}' is distinct from to_char(source.budget_month,'YYYY-MM')
        or before_doc->>'budgetId' is distinct from source.budget_id::text
        then 'BUDGET_REVIEW'
      when not exists(select 1 from finance.bank_transactions bt
        where bt.organization_id=p_org and bt.deleted_at is null and bt.withdrawal_amount>0 and coalesce(bt.deposit_amount,0)=0
          and (bt.id=source.bank_transaction_id or exists(select 1 from finance.expense_resolution_bank_transactions l
            where l.resolution_id=source.id and l.bank_transaction_id=bt.id)))
        then 'BANK_REVIEW'
      when exists(select 1 from jsonb_array_elements(binding.steps) b
        where b->>'approver_user_id' is not null and b->>'approver_user_id' not in (reviewer::text,final_approver::text))
        then 'ACCOUNT_REVIEW'
      when before_doc->>'approvalRoute'='SECRETARY_CHAIR' and before_doc->'approvalPolicy'=policy
        and before_doc->'approvalParticipants'=participants and before_doc->'approvalLine'=line and binding.steps=expected_steps
        and coalesce(before_doc->>'currentApprover','')='' and source.current_approver_label is null
        then 'READY'
      else 'PREPARE'
    end;

    if p_expected is not null then
      select value into selected from jsonb_array_elements(p_expected) where value->>'id'=source.id;
      if found then
        if reason_code<>'PREPARE' or (selected->>'referenceDate')::date is distinct from today
          or (selected->>'version')::integer is distinct from binding.version
          or (selected->>'updatedAt')::timestamptz is distinct from source.updated_at then
          raise exception '결의서 또는 계정 연결이 변경됐어. 준비 대상을 다시 조회해줘.';
        end if;
        changed_at := clock_timestamp();
        history_item := jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','상신 준비',
          'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
          'actorName',member.display_name,'actorTitle','','comment','오학동 작성 · 장현제 회계검토 · 안동연 최종결재 계정 및 상신 기준일 확인');
        after_doc := (before_doc-'currentApprover')||jsonb_build_object('approvalRoute','SECRETARY_CHAIR',
          'approvalPolicy',policy,'approvalParticipants',participants,'approvalLine',line,
          'history',coalesce(nullif(before_doc->'history','null'),'[]')||jsonb_build_array(history_item));
        perform set_config('finance.legacy_expense_command_org',p_org::text,true);
        perform set_config('finance.legacy_expense_command_id',source.id,true);
        update finance.expense_resolutions set resolution_data=after_doc,current_approver_label=null,updated_at=changed_at
          where organization_id=p_org and id=source.id and approval_status='작성중' and updated_at is not distinct from source.updated_at;
        if not found then raise exception '결의서가 변경됐어. 준비 대상을 다시 조회해줘.'; end if;
        update finance.expense_authorization_bindings set steps=expected_steps,
          version=version+1,bound_by=p_actor,bound_at=changed_at,binding_reason=history_item->>'comment'
          where organization_id=p_org and resolution_id=source.id and author_user_id=p_actor and version=binding.version;
        if not found then raise exception '계정 연결이 변경됐어. 준비 대상을 다시 조회해줘.'; end if;
        insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
          values(source.id,'AUTH:SUBMISSION_PREPARE',member.display_name,p_actor,
            before_doc||jsonb_build_object('authorizationSteps',binding.steps),after_doc||jsonb_build_object('authorizationSteps',expected_steps));
        perform set_config('finance.legacy_expense_command_org','',true);
        perform set_config('finance.legacy_expense_command_id','',true);
        changed_count := changed_count+1;
        reason_code := 'READY';
        binding.version := binding.version+1;
        source.updated_at := changed_at;
      end if;
    end if;
    results := results||jsonb_build_array(jsonb_build_object('id',source.id,'number',source.resolution_no,
      'date',source.actual_expense_date,'subject',source.subject,'state',reason_code,'version',binding.version,'updatedAt',source.updated_at));
  end loop;
  if p_expected is not null and changed_count<>jsonb_array_length(p_expected) then
    raise exception '선택한 초안의 상태가 변경됐어. 준비 대상을 다시 조회해줘.';
  end if;
  return jsonb_build_object('date',today,'rows',results,'prepared',changed_count);
end $$;

revoke all on function finance.prepare_bank_draft_submissions(uuid,uuid,date,date,jsonb) from public,anon,authenticated;
grant execute on function finance.prepare_bank_draft_submissions(uuid,uuid,date,date,jsonb) to service_role;
notify pgrst, 'reload schema';
