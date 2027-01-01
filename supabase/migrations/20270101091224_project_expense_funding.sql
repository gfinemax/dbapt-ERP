-- A project changes the source of funds, never the debit account, the evidence or approval history.
create function finance.project_expense_source(r finance.expense_resolutions)
returns text language plpgsql stable security invoker set search_path='' as $$
declare
  project text := btrim(coalesce(nullif(r.project_name,''),r.resolution_data->>'projectName',''));
  purpose text := regexp_replace(concat_ws(' ',r.subject,r.resolution_data->>'reason'),'(정기|임시)[[:space:]]+총회','\1총회','g');
  yr text := left(coalesce(r.actual_expense_date::text,nullif(r.resolution_data->>'plannedPaymentDate',''),
    nullif(r.resolution_data->>'createdAt',''),r.budget_month::text),4);
begin
  if r.organization_id is distinct from '9641e5ba-4640-4db1-bf18-23aa7acadf83'::uuid
     or r.deleted_at is not null or yr is distinct from '2026'
     or (r.budget_month is not null and extract(year from r.budget_month)<>2026) then return null; end if;
  if project='' then
    -- Only the same unambiguous assembly/board defaults shown by the editor qualify.
    if r.resolution_data->>'expenseType' is distinct from '운영비' or purpose like '%비정기총회%'
       or ((purpose like '%정기총회%')::int + (purpose like '%임시총회%')::int + (purpose like '%이사회%')::int)<>1
       then return null; end if;
  elsif project ~ '^([0-9]{4}년?[[:space:]]*)?(일반운영|조합 일반운영|사무국 운영관리|사무국 비품 구입)$' then
    return null;
  end if;
  if concat_ws(' ',project,purpose,r.resolution_data->>'budgetItem',r.resolution_data->>'representativeAccountTitle')
     ~ '(사업부지|토지|부지[[:space:]]*매입|금융[[:space:]]*(비용|수수료)|대출[[:space:]]*(이자|수수료)|이자비용|지급이자|차입금|건축비|공사비|시공비)' then return 'REVIEW'; end if;
  return 'INCIDENTAL';
end $$;

-- No default zero. A recorded confirmation is required, including for a confirmed zero.
create table finance.project_funding_confirmations (
  organization_id uuid not null references core.organizations(id)
    check (organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83'),
  revision integer not null check(revision>0),
  external_amount bigint not null check (external_amount between 0 and 1000000000),
  basis text not null check(length(btrim(basis)) between 1 and 500),
  confirmed_by uuid not null, confirmed_at timestamptz not null default clock_timestamp(),
  primary key(organization_id,revision)
);
alter table finance.project_funding_confirmations enable row level security;
revoke all on finance.project_funding_confirmations from public,anon,authenticated;
grant select,insert on finance.project_funding_confirmations to service_role;

-- One charge per resolution, even for split accounts. Paid drafts and recovered amounts
-- follow the same verified payment facts as the operating ledger.
create function finance.project_expense_entries(p_org uuid)
returns table(id text,source text,state text,amount numeric)
language sql stable security invoker set search_path='' as $$
  with projects as materialized (
    select r.id, finance.project_expense_source(r) as source,r.approval_status,r.total_payment_amount
    from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null
  ), facts as materialized (
    select f.id,f.returned from finance.expense_payment_facts(p_org) f where f.issue is null and f.paid_at is not null
  )
  select p.id,p.source,
    case when p.approval_status='승인완료' then 'APPROVED'
         when p.approval_status='승인대기' or f.id is not null then 'PENDING' else 'DRAFT' end,
    greatest(0,p.total_payment_amount-coalesce(f.returned,0))
  from projects p left join facts f on f.id=p.id
  where p.source is not null and (p.approval_status in ('작성중','승인대기','승인완료') or f.id is not null)
$$;

create or replace function finance.incidental_funding_summary(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with adjustments as (
    select max((incidental_context->>'external')::bigint) as floor_amount,
      coalesce(sum(amount) filter(where status in ('DRAFT','SUBMITTED')),0) as pending,
      coalesce(sum(amount) filter(where status='APPROVED'),0) as approved
    from approval.budget_adjustments where organization_id=p_org and fiscal_year=2026
      and incidental_context is not null and status in ('DRAFT','SUBMITTED','APPROVED')
  ), projects as (
    select coalesce(sum(amount) filter(where source='INCIDENTAL' and state='PENDING'),0) as pending,
      coalesce(sum(amount) filter(where source='INCIDENTAL' and state='APPROVED'),0) as approved,
      count(*) filter(where source='INCIDENTAL' and state<>'DRAFT' and amount>0) as charged,
      count(*) filter(where source='REVIEW') as review
    from finance.project_expense_entries(p_org)
  )
  select jsonb_build_object('ceiling',1000000000,
    'external',case when c.revision is not null then greatest(c.external_amount,a.floor_amount) end,
    'externalFloor',coalesce(a.floor_amount,0),'revision',coalesce(c.revision,0),'confirmedAt',c.confirmed_at,
    'projectPending',p.pending,'projectApproved',p.approved,'projectCount',p.charged,'reviewCount',p.review,
    'pending',a.pending+p.pending,'approved',a.approved+p.approved)
  from adjustments a cross join projects p left join lateral (
    select * from finance.project_funding_confirmations where organization_id=p_org order by revision desc limit 1
  ) c on true
  where p_org='9641e5ba-4640-4db1-bf18-23aa7acadf83'
$$;

create function finance.confirm_project_external_amount(p_org uuid,p_actor uuid,p_revision integer,p_amount numeric,p_basis text)
returns integer language plpgsql security invoker set search_path='' as $$
declare summary jsonb;
begin
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  summary:=finance.incidental_funding_summary(p_org);
  if summary is null or (summary->>'revision')::integer is distinct from p_revision
      or p_amount is null or p_amount<>trunc(p_amount) or p_amount not between 0 and 1000000000
      or p_amount<(summary->>'externalFloor')::numeric or nullif(btrim(p_basis),'') is null
      or length(p_basis)>500 then raise exception '기존 배정·사용액과 확인 근거를 다시 확인해 주세요.'; end if;
  insert into finance.project_funding_confirmations(organization_id,revision,external_amount,basis,confirmed_by)
    values(p_org,p_revision+1,p_amount,btrim(p_basis),p_actor);
  return p_revision+1;
end $$;

-- Preserve all existing reservation offsets, refund and duplicate-payment checks.
-- Remove project rows only at the final operating projection and suppress draft re-addition.
do $migration$
declare
  fn regprocedure;
  src text;
  patch record;
  first_def text;
begin
  for fn in select unnest(array[
    'finance.expense_review_checks(uuid,text[])'::regprocedure,
    'finance.budget_effective_entries(uuid)'::regprocedure,
    'finance.resolution_budget_ledger(uuid,uuid)'::regprocedure,
    'finance.resolution_incidental_basis(uuid,uuid,date,text)'::regprocedure,
    'finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[])'::regprocedure,
    'finance.check_incidental_funding(uuid,uuid,uuid,date,numeric,jsonb,uuid)'::regprocedure
  ]) loop
    first_def:=pg_get_functiondef(fn);
    src:=first_def;
    for patch in select * from (values
      ('expense_review_checks',
       $a$or c.committed is null then '예산 연결 확인'$a$,
       $a$or (c.committed is null and finance.project_expense_source(r) is null) then '예산 연결 확인'$a$),
      ('expense_review_checks',
       $a$when c.committed>b.approved_amount$a$,
       $a$when finance.project_expense_source(r)='REVIEW' then '사업비 세부 항목 확인 필요'
       when finance.project_expense_source(r) is null and c.committed>b.approved_amount$a$),
      ('budget_effective_entries',
       $a$where n.source_kind<>'RESERVATION' and n.state<>'CANCELLED'$a$,
       $a$where n.source_kind<>'RESERVATION' and n.state<>'CANCELLED'
        and not (n.source_kind='RESOLUTION' and exists (
          select 1 from finance.expense_resolutions x where x.organization_id=p_org and x.id=n.source_id
            and finance.project_expense_source(x) is not null))$a$),
      ('resolution_budget_ledger',
       $a$where r.deleted_at is null and r.approval_status='작성중'$a$,
       $a$where r.deleted_at is null and r.approval_status='작성중' and finance.project_expense_source(r) is null$a$),
      ('resolution_incidental_basis',
       $a$where r.id=p_id and r.organization_id=p_org and r.deleted_at is null$a$,
       $a$where r.id=p_id and r.organization_id=p_org and r.deleted_at is null and finance.project_expense_source(r) is null$a$),
      ('bank_draft_budget_preview',
       $a$v as row_data, choice.budget_id as target_id$a$,
       $a$finance.project_expense_source(r) as project_fund, v as row_data, choice.budget_id as target_id$a$),
      ('bank_draft_budget_preview',
       $a$from reviewed d where d.review is null and not d.excluded$a$,
       $a$from reviewed d where d.review is null and not d.excluded and d.project_fund is null$a$),
      ('bank_draft_budget_preview',
       $a$) change on true where b.year_after<0$a$,
       $a$) change on true where b.year_after<0 and b.draft_count>0$a$),
      ('bank_draft_budget_preview',
       $a$left join shortage s on s.id=b.id and s.month_start=b.month_start$a$,
       $a$left join shortage s on d.project_fund is null and s.id=b.id and s.month_start=b.month_start$a$),
      ('bank_draft_budget_preview',
       $a$'id',d.target_id,'name',d.budget_name,$a$,
       $a$'id',d.target_id,'name',d.budget_name,'projectFund',d.project_fund,$a$),
      ('check_incidental_funding',
       $a$if summary is null or extract(year from p_month)$a$,
       $a$if summary is null or other_amount < (summary->>'externalFloor')::numeric or extract(year from p_month)$a$)
    ) as changes(name,needle,replacement) where name=(select proname from pg_proc where oid=fn)
    loop
      if array_length(string_to_array(src,patch.needle),1) is distinct from 2 then
        raise exception 'Unexpected project funding dependency %: %',fn,patch.needle;
      end if;
      src:=replace(src,patch.needle,patch.replacement);
    end loop;
    if first_def=src then raise exception 'Missing project funding change for %',fn; end if;
    execute src;
  end loop;
end $migration$;

-- All approval paths (including batches) serialize with funding adjustments. On an AFTER
-- trigger the current document is already in the aggregate, so never add its amount twice.
create function finance.guard_project_expense_funding()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  route text;
  prior text;
  summary jsonb;
  target uuid;
begin
  if new.organization_id<>'9641e5ba-4640-4db1-bf18-23aa7acadf83' or new.deleted_at is not null then return new; end if;
  route:=finance.project_expense_source(new);
  if tg_op='UPDATE' then prior:=finance.project_expense_source(old); end if;
  if route is null and prior is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
  if route is null then
    if new.approval_status in ('승인대기','승인완료') then
      for target in select distinct e.budget_id from finance.annual_budget_entries(new.organization_id) e
         where e.source_kind='RESOLUTION' and e.source_id=new.id
      loop perform finance.assert_annual_budget_capacity(new.organization_id,target); end loop;
    end if;
    return new;
  end if;
  if new.approval_status<>'승인완료' or (tg_op='UPDATE' and old.approval_status='승인완료'
     and prior=route and old.total_payment_amount=new.total_payment_amount) then return new; end if;
  if route='REVIEW' then
    raise exception '사업비 세부 항목 확인이 필요합니다. 토지·금융·건축비는 부대비용으로 자동 처리할 수 없습니다.';
  end if;
  summary:=finance.incidental_funding_summary(new.organization_id);
  if summary->>'external' is null then
    raise exception '사업비 부대비용의 ERP 외 배정·사용액을 관리자가 확인한 후 최종결재할 수 있습니다.';
  end if;
  if (summary->>'external')::numeric+(summary->>'approved')::numeric+(summary->>'pending')::numeric > (summary->>'ceiling')::numeric then
    raise exception '사업비 부대비용 한도가 부족합니다. 배정 현황을 확인해 주세요.';
  end if;
  return new;
end $$;
create trigger annual_project_funding_guard after insert or update on finance.expense_resolutions
  for each row execute function finance.guard_project_expense_funding();

revoke all on function finance.project_expense_source(finance.expense_resolutions),finance.project_expense_entries(uuid),
  finance.confirm_project_external_amount(uuid,uuid,integer,numeric,text),finance.guard_project_expense_funding()
  from public,anon,authenticated;
grant execute on function finance.project_expense_source(finance.expense_resolutions),finance.project_expense_entries(uuid),
  finance.confirm_project_external_amount(uuid,uuid,integer,numeric,text) to service_role;
notify pgrst,'reload schema';
