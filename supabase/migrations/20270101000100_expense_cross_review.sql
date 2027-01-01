-- Keep an immutable settings history. Authorizations already in progress retain their bindings.
create table finance.expense_route_settings (
  organization_id uuid not null references core.organizations(id),
  revision integer not null check (revision>0),
  primary_writer uuid not null,
  alternate_writer uuid not null,
  chair uuid not null,
  allow_bank_substitute boolean not null default false,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  primary key (organization_id,revision),
  check (primary_writer<>alternate_writer and primary_writer<>chair and alternate_writer<>chair)
);
alter table finance.expense_route_settings enable row level security;
revoke all on finance.expense_route_settings from public,anon,authenticated;
grant select,insert on finance.expense_route_settings to service_role;

-- Bootstrap only organizations with a unique, active match for each of the three roles.
insert into finance.expense_route_settings(organization_id,revision,primary_writer,alternate_writer,chair)
select organization_id,1,
  (array_agg(user_id) filter(where display_name='오학동'))[1],
  (array_agg(user_id) filter(where display_name='장현제'))[1],
  (array_agg(user_id) filter(where display_name='안동연'))[1]
from finance.reimbursement_members
where active and display_name in ('오학동','장현제','안동연')
group by organization_id
having count(*)=3 and count(distinct display_name)=3 and
  bool_and(permissions && array['ADMIN','ACCOUNTING'] or display_name='안동연' and 'APPROVE'=any(permissions));

create function finance.set_expense_route(p_org uuid,p_actor uuid,p_revision integer,p_primary uuid,
  p_alternate uuid,p_chair uuid,p_substitute boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare latest integer;
begin
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  select coalesce(max(revision),0) into latest from finance.expense_route_settings where organization_id=p_org;
  if latest is distinct from p_revision then raise exception '결재 설정이 변경되었습니다. 새로고침해 주세요.'; end if;
  if (select count(distinct btrim(m.display_name)) from finance.reimbursement_members m
      where m.organization_id=p_org and m.active and btrim(m.display_name)<>''
      and m.user_id in (p_primary,p_alternate,p_chair)
      and (m.permissions && array['ADMIN','ACCOUNTING'] or m.user_id=p_chair and 'APPROVE'=any(m.permissions))
      and not exists(select 1 from finance.reimbursement_members other where other.organization_id=p_org
        and other.active and other.user_id<>m.user_id and btrim(other.display_name)=btrim(m.display_name)))<>3
    then raise exception '권한이 있는 서로 다른 활성 계정 세 명을 선택해 주세요.'; end if;
  insert into finance.expense_route_settings(organization_id,revision,primary_writer,alternate_writer,chair,allow_bank_substitute,changed_by)
    values(p_org,latest+1,p_primary,p_alternate,p_chair,p_substitute,p_actor);
  return latest+1;
end $$;

-- PostgREST computed field on the authenticated membership. Do not expose other users' UUIDs in documents.
create function finance.expense_writer_route(m finance.reimbursement_members)
returns jsonb language sql stable security invoker set search_path='' as $$
  with cfg as (select * from finance.expense_route_settings where organization_id=m.organization_id order by revision desc limit 1)
  select jsonb_build_object('revision',s.revision,'primaryName',a.display_name,
    'alternateName',b.display_name,'chairName',c.display_name,
    'route',case when m.user_id=s.primary_writer then 'SECRETARY_CHAIR' else 'DIRECTOR_FULL' end)
  from cfg s
  join finance.reimbursement_members a on a.organization_id=s.organization_id and a.user_id=s.primary_writer
  join finance.reimbursement_members b on b.organization_id=s.organization_id and b.user_id=s.alternate_writer
  join finance.reimbursement_members c on c.organization_id=s.organization_id and c.user_id=s.chair
  where m.active and m.user_id in (s.primary_writer,s.alternate_writer)
    and a.active and b.active and c.active
    and a.permissions && array['ADMIN','ACCOUNTING'] and b.permissions && array['ADMIN','ACCOUNTING']
    and c.permissions && array['ADMIN','ACCOUNTING','APPROVE']
$$;

-- Enforce current assignments on new requests, including batch submission and resubmission.
create function finance.guard_expense_cross_review() returns trigger
language plpgsql security invoker set search_path='' as $$
declare cfg finance.expense_route_settings; binding finance.expense_authorization_bindings; staff jsonb; reviewer uuid;
begin
  if new.approval_status is distinct from '승인대기' or old.approval_status not in ('작성중','반려')
    or new.resolution_data#>>'{approvalPolicy,kind}'='HISTORICAL'
    or new.expense_kind='PETTY_CASH_BATCH' or new.resolution_data->>'creationSource'='SMALL_EXPENSE' then return new; end if;
  select * into cfg from finance.expense_route_settings where organization_id=new.organization_id order by revision desc limit 1;
  if not found then return new; end if;
  select * into strict binding from finance.expense_authorization_bindings
    where organization_id=new.organization_id and resolution_id=new.id;
  select finance.expense_writer_route(m) into staff from finance.reimbursement_members m
    where m.organization_id=new.organization_id and m.user_id=binding.author_user_id;
  reviewer:=case when binding.author_user_id=cfg.primary_writer then cfg.alternate_writer else cfg.primary_writer end;
  if staff is null or jsonb_array_length(binding.steps) is distinct from 2
    or jsonb_array_length(new.resolution_data->'approvalLine') is distinct from 2
    or not (binding.steps @> jsonb_build_array(jsonb_build_object('order',1,'approver_user_id',reviewer),
      jsonb_build_object('order',2,'approver_user_id',cfg.chair)))
    or new.resolution_data#>>'{approvalLine,0,role}' is distinct from
      (case when reviewer=cfg.primary_writer then '검토' else '회계검토' end)
    or new.resolution_data#>>'{approvalLine,1,role}' is distinct from '최종결재'
    or new.resolution_data#>>'{approvalLine,1,approver}' is distinct from staff->>'chairName'
    or new.resolution_data#>>'{approvalLine,0,approver}' is distinct from
      (case when reviewer=cfg.primary_writer then staff->>'primaryName' else staff->>'alternateName' end)
  then raise exception '현재 작성자·교차검토자·최종결재 계정을 확인한 후 다시 상신해 주세요.'; end if;
  return new;
end $$;
create trigger expense_cross_review before update of approval_status on finance.expense_resolutions
for each row execute function finance.guard_expense_cross_review();

revoke all on function finance.expense_writer_route(finance.reimbursement_members),
  finance.set_expense_route(uuid,uuid,integer,uuid,uuid,uuid,boolean),finance.guard_expense_cross_review() from public,anon,authenticated;
grant execute on function finance.expense_writer_route(finance.reimbursement_members),
  finance.set_expense_route(uuid,uuid,integer,uuid,uuid,uuid,boolean),finance.guard_expense_cross_review() to service_role;

-- Prepare the established author/reviewer/chair route without issuing an approval request.
create or replace function finance.prepare_bank_draft_submissions(
  p_org uuid, p_actor uuid, p_from date, p_through date, p_expected jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  source finance.expense_resolutions;
  binding finance.expense_authorization_bindings;
  entry record;
  reviewer uuid;
  final_approver uuid;
  cfg finance.expense_route_settings;
  staff jsonb;
  review_label text;
  review_role text;
  today date := (now() at time zone 'Asia/Seoul')::date;
  policy jsonb;
  line jsonb;
  participants jsonb;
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
  if p_expected is not null then perform pg_advisory_xact_lock(hashtextextended(p_org::text,739)); end if;
  member := finance.workflow_actor(p_org,p_actor);
  staff := finance.expense_writer_route(member);
  if staff is null or not exists(select 1 from core.organizations where id=p_org and status='active')
    then raise exception '등록된 작성자 계정과 검토 권한을 확인해 주세요.'; end if;
  select * into strict cfg from finance.expense_route_settings where organization_id=p_org and revision=(staff->>'revision')::integer;
  final_approver:=cfg.chair;
  if p_actor=cfg.primary_writer then
    reviewer:=cfg.alternate_writer;
    review_label:=staff->>'alternateName';
    review_role:='회계검토';
  else
    reviewer:=cfg.primary_writer;
    review_label:=staff->>'primaryName';
    review_role:='검토';
  end if;
  line:=jsonb_build_array(
    jsonb_build_object('order',1,'approver',review_label,'role',review_role,'status','대기'),
    jsonb_build_object('order',2,'approver',staff->>'chairName','role','최종결재','status','대기'));
  participants:=jsonb_build_array(
    jsonb_build_object('name',staff->>'alternateName','title','이사') ||
      case when p_actor=cfg.primary_writer then jsonb_build_object('action','회계검토','approvalOrder',1) else '{"action":"작성"}'::jsonb end,
    jsonb_build_object('name',staff->>'primaryName','title','사무국장') ||
      case when p_actor=cfg.primary_writer then '{"action":"작성"}'::jsonb else jsonb_build_object('action','검토','approvalOrder',1) end,
    jsonb_build_object('name',staff->>'chairName','title','조합장','action','최종결재','approvalOrder',2));
  if p_from is null or p_through is null or p_from>p_through or p_through>today or p_through-p_from>366 then
    raise exception '실제 지출일 범위를 1년 이내로 확인해줘.';
  end if;
  if today<date '2026-07-01' then raise exception '장현제 회계검토 권한 적용일을 확인해줘.'; end if;
  policy := jsonb_build_object('staff',staff,'kind','CURRENT','referenceDate',to_char(today,'YYYY-MM-DD'),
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
        or not (coalesce(before_doc->>'author','')=member.display_name or starts_with(coalesce(before_doc->>'author',''),member.display_name||' '))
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
      when before_doc->>'approvalRoute'=(staff->>'route') and before_doc->'approvalPolicy'=policy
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
          'actorName',member.display_name,'actorTitle','','comment',concat_ws(' · ',member.display_name||' 작성',review_label||' '||review_role,(staff->>'chairName')||' 최종결재'));
        after_doc := (before_doc-'currentApprover')||jsonb_build_object('approvalRoute',(staff->>'route'),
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


-- Preserve the existing budget, exclusion, date, concurrency and bank checks.
-- Only substitute the route constants and the actor of the audit entries.
do $patch$
declare
  signature regprocedure;
  body text;
  route_fields constant text := $fields$declare
  draft_member finance.reimbursement_members := finance.workflow_actor(p_org,p_actor);
  staff_config jsonb := finance.expense_writer_route(draft_member);
  selected_route text := staff_config->>'route';
  review_name text := case when selected_route='SECRETARY_CHAIR' then staff_config->>'alternateName' else staff_config->>'primaryName' end;
  review_step text := case when selected_route='SECRETARY_CHAIR' then '회계검토' else '검토' end;
  final_name text := staff_config->>'chairName';
$fields$;
begin
  foreach signature in array array[
    'finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[])'::regprocedure,
    'finance.cleanup_bank_drafts(uuid,uuid,date,date,jsonb)'::regprocedure,
    'finance.prepare_bank_draft_budget_workflow(uuid,uuid,date,date,jsonb,text,text[])'::regprocedure,
    'finance.supplement_bank_drafts(uuid,uuid,date,date,text[],jsonb,jsonb)'::regprocedure,
    'finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[])'::regprocedure
  ] loop
    body:=pg_get_functiondef(signature);
    if position('declare' in body)=0 then raise exception 'Unexpected draft function %',signature; end if;
    if signature='finance.cleanup_bank_drafts(uuid,uuid,date,date,jsonb)'::regprocedure then
      body:=regexp_replace(body,'new_line constant jsonb := [^;]+;', $line$new_line jsonb := jsonb_build_array(
        jsonb_build_object('approver',review_name,'role',review_step,'order',1,'status','대기'),
        jsonb_build_object('approver',final_name,'role','최종결재','order',2,'status','대기'));$line$);
      body:=regexp_replace(body,'old_line constant jsonb := [^;]+;', $line$old_line jsonb := jsonb_build_array(
        jsonb_build_object('approver',final_name,'role','최종결재','order',1,'status','결재대기'));$line$);
    end if;
    body:=replace(body,'''오학동''','(finance.workflow_actor(p_org,p_actor)).display_name');
    if body like '%SECRETARY_CHAIR%' then
      body:=replace(body,'''SECRETARY_CHAIR''','selected_route');
      body:=replace(body,'''장현제''','review_name');
      body:=replace(body,'''안동연''','final_name');
      body:=replace(body,'''회계검토''','review_step');
      body:=replace(body,$p$array['ADMIN','APPROVE']$p$,$p$array['ADMIN','ACCOUNTING','APPROVE']$p$);
      if position('장현제' in body)>0 or position('안동연' in body)>0 then raise exception 'Unexpected route in %',signature; end if;
      body:=regexp_replace(body,'declare',route_fields);
    end if;
    execute body;
  end loop;
end $patch$;
notify pgrst, 'reload schema';
