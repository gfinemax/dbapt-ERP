-- Targets are advisory, versioned independently of the approved appropriation.
create table finance.project_budget_targets (
  organization_id uuid not null references core.organizations(id)
    check(organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83'),
  fiscal_year integer not null check(fiscal_year=2026),
  project_name text not null check(length(btrim(project_name)) between 1 and 100),
  revision integer not null check(revision>0),
  amount bigint check(amount between 0 and 1000000000),
  note text not null check(length(note)<=300),
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,fiscal_year,project_name,revision)
);
alter table finance.project_budget_targets enable row level security;
revoke all on finance.project_budget_targets from public,anon,authenticated;
grant select,insert on finance.project_budget_targets to service_role;

create function finance.save_project_budget_target(p_org uuid,p_actor uuid,p_project text,p_revision integer,p_amount numeric,p_note text)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  last_revision integer;
  name text := btrim(p_project);
begin
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  if p_org is distinct from '9641e5ba-4640-4db1-bf18-23aa7acadf83'::uuid
    or name is null or length(name) not between 1 and 100 or name ~ '[[:cntrl:]]'
    or name ~ '^([0-9]{4}년?[[:space:]]*)?(일반운영|조합 일반운영|사무국 운영관리|사무국 비품 구입)$'
    or name ~ '(토지|사업부지|부지[[:space:]]*매입|금융[[:space:]]*(비용|수수료)|대출[[:space:]]*(이자|수수료)|이자비용|지급이자|차입금|공사비|건축비|시공비)'
    or length(coalesce(p_note,''))>300
    or (p_amount is not null and (p_amount<>trunc(p_amount) or p_amount not between 0 and 1000000000))
    then raise exception '목표예산 입력값을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select coalesce(max(t.revision),0) into last_revision from finance.project_budget_targets t
    where t.organization_id=p_org and t.fiscal_year=2026 and t.project_name=name;
  if p_revision is distinct from last_revision or (p_amount is null and last_revision=0) then
    raise exception '목표예산이 변경되었습니다. 새로고침한 뒤 확인해 주세요.';
  end if;
  insert into finance.project_budget_targets(organization_id,fiscal_year,project_name,revision,amount,note,changed_by)
    values(p_org,2026,name,last_revision+1,p_amount,btrim(coalesce(p_note,'')),p_actor);
  return last_revision+1;
end $$;

-- Meeting candidates are suggestions. Recheck the same predicates inside the write transaction.
create function finance.meeting_draft_candidates(p_org uuid)
returns table(id text,version int,suggestion text)
language sql stable security invoker set search_path='' as $$
  with facts as materialized (select * from finance.expense_payment_facts(p_org))
  select r.id,b.version::integer,case
    when hint.value ~ '임시[[:space:]]*총회' then '2026년 임시총회'
    when hint.value ~ '정기[[:space:]]*총회' then '2026년 정기총회'
    when r.actual_expense_date between date '2026-04-18'-30 and date '2026-04-18'+30 then '2026년 정기총회'
  end
  from finance.expense_resolutions r
  join finance.expense_authorization_bindings b on b.organization_id=r.organization_id and b.resolution_id=r.id
  join facts f on f.id=r.id and f.paid_at is not null and f.issue is null and f.returned=0
  cross join lateral (select concat_ws(' ',r.subject,r.resolution_data->>'reason',
    r.resolution_data->>'representativeAccountTitle',r.resolution_data->>'budgetItem') as value) hint
  where p_org='9641e5ba-4640-4db1-bf18-23aa7acadf83' and r.organization_id=p_org and r.deleted_at is null
    and r.actual_expense_date between '2026-01-01' and '2026-12-31'
    and (r.budget_month is null or extract(year from r.budget_month)=2026)
    and r.expense_kind='BANK_POST_APPROVAL' and r.approval_status='작성중' and r.total_payment_amount>0
    and r.resolution_data->>'resolutionType'='SINGLE' and r.approval_document_id is null
    and r.voucher_no is null and r.disbursed_at is null and r.payment_status='지급전'
    and finance.project_expense_source(r) is null
    and hint.value ~ '총회' and not (hint.value ~ '임시[[:space:]]*총회' and hint.value ~ '정기[[:space:]]*총회') and hint.value !~ '(상환|차용금|차입금|금융|대출|토지|건축비|공사비|시공비|사업부지|이자|환불|환급)'
    and not finance.accounting_resolution_managed(p_org,r.id)
    and not exists(select 1 from finance.expense_workflow_audit_logs l where l.resolution_id=r.id and l.action='AUTH:APPROVAL')
    and not exists(select from finance.reimbursement_periods m where m.organization_id=p_org and m.status='CLOSED'
      and m.month in (finance.expense_review_budget_month(r),date_trunc('month',r.accounting_date)::date,
        date_trunc('month',r.actual_expense_date)::date))
$$;

create function finance.classify_meeting_drafts(p_org uuid,p_actor uuid,p_project text,p_expected jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  actor finance.reimbursement_members;
  doc jsonb;
  after_doc jsonb;
  rec record;
  saved integer:=0;
  changed_at timestamptz;
begin
  actor:=finance.workflow_actor(p_org,p_actor,'ADMIN');
  if p_org is distinct from '9641e5ba-4640-4db1-bf18-23aa7acadf83'::uuid
    or p_project is null or p_project not in ('2026년 정기총회','2026년 임시총회')
    or jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected) not between 1 and 100
    or (select count(distinct e->>'id') from jsonb_array_elements(p_expected) e)<>jsonb_array_length(p_expected)
    then raise exception '선택한 문서를 다시 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  for rec in
    select r.id,r.resolution_data,b.version from jsonb_array_elements(p_expected) e
    join finance.expense_resolutions r on r.organization_id=p_org and r.id=e->>'id'
    join finance.expense_authorization_bindings b on b.organization_id=p_org and b.resolution_id=r.id
    join finance.meeting_draft_candidates(p_org) c on c.id=r.id
    where b.version=(e->>'version')::integer and r.updated_at=(e->>'updatedAt')::timestamptz
      and r.total_payment_amount=(e->>'amount')::numeric and r.approval_status='작성중'
    order by r.id for update of r,b
  loop
    doc:=rec.resolution_data;
    changed_at:=clock_timestamp();
    after_doc:=doc||jsonb_build_object('projectName',p_project,'history',coalesce(doc->'history','[]')||
      jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED',
      'actionLabel','총회 프로젝트 지정','actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
      'actorName',actor.display_name,'actorTitle','','comment',p_project||' · 사업비 부대비용')));
    update finance.expense_resolutions set project_name=p_project,resolution_data=after_doc,updated_at=changed_at
      where id=rec.id and organization_id=p_org;
    if not exists(select from finance.expense_resolutions r where r.id=rec.id and r.organization_id=p_org
      and finance.project_expense_source(r)='INCIDENTAL') then raise exception '사업비 항목을 다시 확인해 주세요.'; end if;
    update finance.expense_authorization_bindings set version=version+1 where organization_id=p_org
      and resolution_id=rec.id and version=rec.version;
    if not found then raise exception '결재선이 변경되었습니다.'; end if;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_id,actor_label,before_data,after_data)
      values(rec.id,'AUTH:MEETING_PROJECT',p_actor,actor.display_name,doc,after_doc);
    saved:=saved+1;
  end loop;
  if saved<>jsonb_array_length(p_expected) then raise exception '문서가 변경되었습니다. 다시 검토해 주세요.'; end if;
  return saved;
end $$;

-- One MVCC snapshot for the budget, the drill-down, targets and source checks.
create function finance.project_budget_report(p_org uuid,p_actor uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  detailed boolean;
  admin boolean;
  result jsonb;
begin
  member:=finance.workflow_actor(p_org,p_actor);
  if p_org is distinct from '9641e5ba-4640-4db1-bf18-23aa7acadf83'::uuid or not coalesce(member.permissions &&
      array['ADMIN','CLOSE','PAY','APPROVE','SENIOR']::text[],false) then raise exception '사업비 조회 권한이 없습니다.'; end if;
  detailed:=member.permissions && array['ADMIN','ACCOUNTING','PAY','APPROVE','EXPENSE_EDIT']::text[];
  admin:='ADMIN'=any(member.permissions);
  with facts as materialized (select * from finance.expense_payment_facts(p_org)),
  entries as materialized (
    select e.id,e.amount,e.source,e.state,null::integer as version,null::text as suggestion
      from finance.project_expense_entries(p_org) e
    union all
    select c.id,r.total_payment_amount,'CANDIDATE','DRAFT',c.version,c.suggestion
      from finance.meeting_draft_candidates(p_org) c
      join finance.expense_resolutions r on r.id=c.id and r.organization_id=p_org
  ), documents as (
    select r.actual_expense_date as spent, r.resolution_no as number,
      jsonb_build_object(
        'id',case when detailed then r.id end,'number',case when detailed then r.resolution_no end,
        'date',coalesce(r.actual_expense_date::text,nullif(r.resolution_data->>'plannedPaymentDate',''),r.budget_month::text),
        'project',coalesce(nullif(btrim(r.project_name),''),nullif(btrim(r.resolution_data->>'projectName'),''),
            case when e.source='CANDIDATE' then '미지정'
            when concat_ws(' ',r.subject,r.resolution_data->>'reason') ~ '임시[[:space:]]*총회' then '2026년 임시총회'
            when concat_ws(' ',r.subject,r.resolution_data->>'reason') ~ '정기[[:space:]]*총회' then '2026년 정기총회'
            else '2026년 이사회' end),
        'account',coalesce(nullif(r.resolution_data->>'budgetItem',''),nullif(r.resolution_data->>'representativeAccountTitle',''),'계정 확인 필요'),
        'vendor',case when detailed then coalesce(nullif(r.resolution_data->>'vendorName',''),r.resolution_data->>'representativeVendorName') end,
        'subject',case when detailed then r.subject end,'approval',r.approval_status,
        'paid',f.paid_at is not null and f.issue is null,'issue',f.issue,
        'returned',case when f.issue is null and f.paid_at is not null then coalesce(f.returned,0) else 0 end,
        'gross',r.total_payment_amount,'amount',e.amount,'source',e.source,'state',e.state,
        'evidence',exists(select from finance.expense_resolution_evidence ev where ev.resolution_id=r.id),
        'version',case when admin then e.version end,'updatedAt',case when admin and e.version is not null then r.updated_at end,
        'suggestion',e.suggestion) as item
    from entries e join finance.expense_resolutions r on r.organization_id=p_org and r.id=e.id
    left join facts f on f.id=r.id
  ), changes as (
    select t.changed_at as at,'TARGET' as kind,t.project_name as label,t.amount,t.revision,
        case when admin then t.note end as note,t.changed_by as actor,null::text as operator
      from finance.project_budget_targets t where t.organization_id=p_org and fiscal_year=2026
    union all
    select confirmed_at,'EXTERNAL','ERP 외 배정·사용액',external_amount,revision,
        case when admin then basis end,confirmed_by,null
      from finance.project_funding_confirmations where organization_id=p_org
    union all
    select a.updated_at,'ADJUSTMENT',concat_ws(' · ',a.adjustment_no,b.budget_item),a.amount,null,a.status,null,null
      from approval.budget_adjustments a left join approval.budgets b on b.id=a.target_budget_id and b.organization_id=p_org
      where a.organization_id=p_org and a.fiscal_year=2026 and a.incidental_context is not null
    union all
    select l.created_at,'CLASSIFY',l.after_data->>'projectName',(l.after_data->>'totalPaymentAmount')::numeric,
        null,case when detailed then r.resolution_no end,l.actor_id,l.actor_label
      from finance.expense_workflow_audit_logs l join finance.expense_resolutions r on r.id=l.resolution_id
      where r.organization_id=p_org and l.action='AUTH:MEETING_PROJECT'
  )
  select jsonb_build_object('asOf',statement_timestamp(),'summary',finance.incidental_funding_summary(p_org),
    'documents',coalesce((select jsonb_agg(item order by spent desc nulls last,number) from documents),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('at',c.at,'kind',c.kind,'label',c.label,
        'amount',c.amount,'revision',c.revision,'note',c.note,
        'by',case when admin then coalesce(c.operator,m.display_name) end) order by c.at desc,c.revision desc)
      from changes c left join finance.reimbursement_members m on m.organization_id=p_org and m.user_id=c.actor),'[]'))
    into result;
  return result;
end $$;

revoke all on function finance.meeting_draft_candidates(uuid),finance.classify_meeting_drafts(uuid,uuid,text,jsonb),
  finance.save_project_budget_target(uuid,uuid,text,integer,numeric,text),finance.project_budget_report(uuid,uuid)
  from public,anon,authenticated;
grant execute on function finance.meeting_draft_candidates(uuid),finance.classify_meeting_drafts(uuid,uuid,text,jsonb),
  finance.save_project_budget_target(uuid,uuid,text,integer,numeric,text),finance.project_budget_report(uuid,uuid)
  to service_role;
notify pgrst,'reload schema';
