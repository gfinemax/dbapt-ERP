-- Existing budgets are the legal spending envelopes. Keep their IDs and the original
-- plan intact. The 23 presentation rows map to 22 envelopes, in both directions.
create function finance.operating_chart_2026()
returns table(pos int, code text, section text, account text, detail text, amount int)
language sql immutable security invoker set search_path='' as $$
  values
    (1,'LABOR-CHAIR','인건비','급여','조합장',51600000),
    (2,'LABOR-EXEC','인건비','급여','상근임원(사무장)',42000000),
    (3,'LABOR-STAFF','인건비','급여','직원',34800000),
    (4,'LABOR-BONUS','인건비','상여금','-',41600004),
    (5,'LABOR-RETIREMENT','인건비','퇴직금','-',9800004),
    (6,'LABOR-STATUTORY','인건비','기타인건비','4대보험(조합부담)',11154960),
    (7,'OPERATING-WELFARE','운영비','복리후생비','-',7800000),
    (8,'PROMOTION-BUSINESS','운영비','업무추진비','-',7200000),
    (9,'PROMOTION-MEETING','운영비','회의비','이사회의비(임·대의원)',4500000),
    (10,'PROMOTION-AUDIT','운영비','회의비','감사비',600000),
    (11,'OPERATING-RENT','운영비','지급임차료','사무실 임차료',15600000),
    (12,'OPERATING-REGISTRATION','운영비','지급임차료','복사기 임차',1200000),
    (13,'OPERATING-PRINT','운영비','도서인쇄비','-',2400000),
    (14,'OPERATING-SUPPLIES','운영비','소모품비','사무용품+소모품',2400000),
    (14,'OPERATING-CONSUMABLE','운영비','소모품비','사무용품+소모품',1200000),
    (15,'OPERATING-REGISTRATION','운영비','소모품비','문구류 등',1200000),
    (16,'OPERATING-REPAIR','운영비','수선비','-',1200000),
    (17,'OPERATING-COMM','운영비','통신비','전화·팩스·인터넷',1200000),
    (18,'OPERATING-REGISTRATION','운영비','통신비','회선료',1200000),
    (19,'OPERATING-TRAVEL','운영비','여비교통비','-',3600000),
    (20,'OPERATING-UTILITY','운영비','수도광열비','-',2400000),
    (21,'OPERATING-FEE','운영비','지급수수료','-',2400000),
    (22,'OPERATING-ADVERTISING','운영비','광고선전비','-',1200000),
    (23,'OPERATING-RESERVE','예비비','예비비','-',3600000)
$$;

create table finance.operating_decision_2026 (
  organization_id uuid primary key references core.organizations,
  plan_id uuid not null references approval.budget_plan_versions,
  proposal jsonb not null,
  status text not null default 'PENDING' check(status in ('PENDING','APPROVED','REJECTED')),
  proposed_at timestamptz not null default now(),
  proposed_by uuid references auth.users,
  -- The initial pending proposal can be imported by the deployment migration.
  -- Only interactive administrator commands can record a decision or activation.
  proposal_source text not null default 'ADMIN',
  check ((proposal_source='ADMIN' and proposed_by is not null)
    or (proposal_source='DEPLOYMENT' and proposed_by is null)),
  decided_at timestamptz,
  decided_by uuid references auth.users,
  minutes_url text, decision_no text, meeting_date date,
  activated_at timestamptz, activated_by uuid references auth.users,
  check ((status='PENDING' and decided_at is null and decided_by is null and meeting_date is null)
    or (status in ('APPROVED','REJECTED') and decided_at is not null and decided_by is not null
      and meeting_date is not distinct from date '2026-12-26'
      and (decided_at at time zone 'Asia/Seoul')::date>=date '2026-12-26'
      and minutes_url is not null and decision_no is not null)),
  check ((activated_at is null and activated_by is null)
    or (status='APPROVED' and activated_at is not null and activated_by is not null))
);
create table finance.operating_mapping_2026 (
  organization_id uuid not null references finance.operating_decision_2026,
  budget_id uuid not null references approval.budgets,
  pos int not null,
  account_id uuid not null references finance.account_subjects,
  detail_id uuid unique not null references finance.expense_detail_items,
  primary key(organization_id,budget_id,pos)
);
alter table finance.operating_decision_2026 enable row level security;
alter table finance.operating_mapping_2026 enable row level security;
revoke all on finance.operating_decision_2026,finance.operating_mapping_2026 from public,anon,authenticated;
grant select,insert,update on finance.operating_decision_2026 to service_role;
grant select,insert on finance.operating_mapping_2026 to service_role;

create function finance.operating_2026(p_org uuid,p_actor uuid,p_command text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  decision finance.operating_decision_2026;
  base_id uuid;
  chart jsonb;
  mismatch boolean;
  total numeric;
  minutes text:=btrim(p_data->>'minutes');
  ref text:=btrim(p_data->>'reference');
  line record;
  adj jsonb;
  sid uuid;
  did uuid;
  previous jsonb;
begin
  perform finance.workflow_actor(p_org,p_actor,'ADMIN');
  if not exists(select 1 from core.organizations where id=p_org and status='active') then
    raise exception '활성 조합에서만 이용할 수 있습니다.';
  end if;
  if p_command is distinct from 'READ' then
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
    perform 1 from approval.budgets where organization_id=p_org and fiscal_year=2026 order by id for update;
  end if;
  select id into base_id from approval.budget_plan_versions
    where organization_id=p_org and fiscal_year=2026 and status='ACTIVE';
  select * into decision from finance.operating_decision_2026 where organization_id=p_org;
  previous:=to_jsonb(decision);
  select jsonb_agg(to_jsonb(c)||jsonb_build_object('budget',b.budget_item,'budgetId',b.id) order by pos,code)
    into chart from finance.operating_chart_2026() c left join approval.budgets b
      on b.organization_id=p_org and b.fiscal_year=2026 and b.budget_code=c.code;
  select sum(approved_amount+approval.budget_adjustment_net(id,null)) into total
    from approval.budgets where organization_id=p_org and fiscal_year=2026;
  select base_id is null or (select count(*) from approval.budgets where organization_id=p_org and fiscal_year=2026)<>22
    or exists (
      select 1 from (select code,sum(amount)-case code when 'LABOR-STAFF' then 7200000
        when 'LABOR-BONUS' then 2400000 else 0 end annual from finance.operating_chart_2026() group by code) c
      left join approval.budgets b on b.organization_id=p_org and b.fiscal_year=2026 and b.budget_code=c.code
      where b.id is null or b.approved_amount is distinct from c.annual
        or (c.code in ('LABOR-STAFF','LABOR-BONUS') and b.monthly_amount*12 is distinct from c.annual)
    ) or (decision.plan_id is not null and (decision.plan_id<>base_id or decision.proposal<>chart))
    into mismatch;
  if p_command='READ' then
    return jsonb_build_object('chart',chart,'decision',coalesce(previous-'proposal','{}'),'total',total,'mismatch',mismatch,
      'meetingReached',(now() at time zone 'Asia/Seoul')::date>=date '2026-12-26');
  end if;
  if p_command='PREPARE' then
    if mismatch or total is distinct from 242254968 or decision.organization_id is not null then
      raise exception '기존 예산과 등록된 변경안을 확인해 주세요.';
    end if;
    insert into finance.operating_decision_2026(organization_id,plan_id,proposal,proposed_by)
      values(p_org,base_id,chart,p_actor);
  elsif p_command in ('APPROVE','REJECT') then
    if decision.status is distinct from 'PENDING' or p_data->>'confirmed' is distinct from 'true'
      or (now() at time zone 'Asia/Seoul')::date < date '2026-12-26'
      or coalesce(minutes,'') !~ '^https://[^/[:space:]]+/[^[:space:]]+$' or length(minutes)>1500
      or coalesce(length(ref),0) not between 2 and 160 then
      raise exception '12월 26일 총회 이후 의결 결과, 의결번호와 의사록 HTTPS 링크를 확인해 주세요.';
    end if;
    if p_command='APPROVE' then
      if mismatch or total is distinct from 242254968 or exists(
        select 1 from approval.budget_adjustments where organization_id=p_org and fiscal_year=2026
          and status in ('APPROVED','SUBMITTED','DRAFT'))
        or exists(select 1 from finance.reimbursement_periods where organization_id=p_org and status='CLOSED'
          and month between date '2026-01-01' and date '2026-12-01') then
        raise exception '기존 예산, 진행 중인 예산변경 또는 마감월을 먼저 확인해 주세요.';
      end if;
      -- Bonus is an average monthly budget, not an instruction to pay a bonus each month.
      for line in select b.id,b.budget_code,m,
        case b.budget_code when 'LABOR-STAFF' then 1200000 else 200000 end delta
        from approval.budgets b cross join generate_series(1,12) m
        where b.organization_id=p_org and b.fiscal_year=2026
          and (b.budget_code='LABOR-BONUS' or (b.budget_code='LABOR-STAFF' and m>=7))
        order by b.budget_code,m
      loop
        adj:=approval.budget_governance_command(p_org,p_actor,'CREATE_ADJUSTMENT',jsonb_build_object(
          'fiscal_year',2026,'target_budget_id',line.id,'adjustment_type','SUPPLEMENT',
          'amount',line.delta,'effective_month',make_date(2026,line.m,1),
          'reason',case line.budget_code when 'LABOR-STAFF' then '7월 이후 직원 급여 증액' else '상여금 연간 증액 월평균 배분' end,
          'authority_reference','2026-12-26 임시총회 제11호 · '||ref||' · '||minutes));
        perform approval.budget_governance_command(p_org,p_actor,'SUBMIT_ADJUSTMENT',jsonb_build_object('id',adj->>'id'));
        perform approval.budget_governance_command(p_org,p_actor,'APPROVE_ADJUSTMENT',jsonb_build_object('id',adj->>'id'));
      end loop;
      if (select sum(approved_amount+approval.budget_adjustment_net(id,null)) from approval.budgets
        where organization_id=p_org and fiscal_year=2026) is distinct from 251854968::numeric then
        raise exception '변경 예산 합계가 일치하지 않습니다.';
      end if;
    end if;
    update finance.operating_decision_2026 set status=case p_command when 'APPROVE' then 'APPROVED' else 'REJECTED' end,
      minutes_url=minutes,decision_no=ref,meeting_date=date '2026-12-26',decided_at=now(),decided_by=p_actor
      where organization_id=p_org;
  elsif p_command='ACTIVATE' then
    if mismatch or total is distinct from 251854968 or decision.status is distinct from 'APPROVED'
      or decision.activated_at is not null or p_data->>'confirmed' is distinct from 'true' then
      raise exception '가결된 변경 예산과 계정별 배분을 확인해 주세요.';
    end if;
    for line in select c.*,b.id bid from finance.operating_chart_2026() c join approval.budgets b
      on b.organization_id=p_org and b.fiscal_year=2026 and b.budget_code=c.code order by pos,code
    loop
      select id into sid from finance.account_subjects where organization_id=p_org and is_active
        and subject_type='지출' and normal_balance='차변' and name=line.account;
      if (select count(*) from finance.account_subjects where organization_id=p_org and is_active
        and subject_type='지출' and normal_balance='차변' and name=line.account)>1 then
        raise exception '중복 계정 확인 필요: %', line.account;
      end if;
      if sid is null then
        select id into strict sid from finance.manage_account_subject(p_org,p_actor,null,jsonb_build_object(
          'code','OP26-'||lpad(line.pos::text,2,'0'),'name',line.account,'subject_type','지출',
          'normal_balance','차변','business_category',line.section,'sort_order',line.pos));
      end if;
      insert into finance.account_subject_budget_links(organization_id,account_subject_id,budget_id,confirmed_by)
        values(p_org,sid,line.bid,p_actor)
        on conflict(organization_id,account_subject_id,budget_id) do update
          set status='ACTIVE',confirmed_by=p_actor,confirmed_at=now();
      insert into finance.expense_detail_items(budget_id,code,group_name,name,status,sort_order,quick_expense_eligible)
        values(line.bid,'OP26-'||line.pos,line.section||' > '||line.account,case when line.detail='-' then line.account else line.detail end,
          'CONFIRMED',line.pos,exists(select 1 from finance.expense_detail_items d
            where d.budget_id=line.bid and d.is_active and d.quick_expense_eligible and d.status='CONFIRMED'))
        returning id into did;
      insert into finance.operating_mapping_2026 values(p_org,line.bid,line.pos,sid,did);
    end loop;
    update approval.budgets b set mapping_status='CONFIRMED',mapping_note='2026년 계정 배분 확인 완료',
      updated_at=now() where organization_id=p_org and fiscal_year=2026 and mapping_status='POLICY_REVIEW';
    update finance.operating_decision_2026 set activated_at=now(),activated_by=p_actor where organization_id=p_org;
  else
    raise exception '지원하지 않는 예산 처리입니다.';
  end if;
  insert into finance.reimbursement_audit(organization_id,actor_id,action,reason,before_data,after_data)
    select p_org,p_actor,'OPERATING_2026_'||p_command,'2026년 임시총회 제11호',previous,to_jsonb(d)
    from finance.operating_decision_2026 d where organization_id=p_org;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function finance.operating_chart_2026(), finance.operating_2026(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function finance.operating_chart_2026(), finance.operating_2026(uuid,uuid,text,jsonb) to service_role;

-- A single envelope (사무등록비) has three different accounts. Avoid exposing
-- all nine account/detail combinations in the existing accounting review UI.
create or replace function finance.expense_review_classification_choices(p_source finance.expense_resolutions)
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
    and (not exists(select 1 from finance.operating_mapping_2026 m where m.organization_id=l.organization_id and m.budget_id=b.id)
      or exists(select 1 from finance.operating_mapping_2026 m where m.organization_id=l.organization_id
        and m.budget_id=b.id and m.account_id=s.id and m.detail_id=d.id))
$$;
revoke all on function finance.expense_review_classification_choices(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.expense_review_classification_choices(finance.expense_resolutions) to service_role;

-- The historical approved-document correction package is optional in some installations.
do $migration$
begin
  if to_regprocedure('finance.expense_correction_account_choices(finance.expense_resolutions)') is not null then
    execute $ddl$
      create or replace function finance.expense_correction_account_choices(p_source finance.expense_resolutions)
      returns table(account_id uuid,account_name text,budget_id uuid,budget_name text,detail_id uuid,detail_name text)
      language sql stable security invoker set search_path='' as $$
        select * from finance.expense_review_classification_choices(p_source)
        order by account_name,budget_name,detail_name,detail_id
      $$
    $ddl$;
  end if;
end $migration$;

-- Calculate all twelve months in one statement at print time. If the envelope
-- behind the provisional three-way split changes, print its actual balance once.
create function finance.operating_print_2026(p_org uuid,p_actor uuid)
returns table(label text,basis text,annual numeric,months numeric[])
language plpgsql stable security invoker set search_path='' as $$
declare member finance.reimbursement_members;
begin
  member:=finance.workflow_actor(p_org,p_actor);
  if not (member.permissions && array['ADMIN','APPROVE','PAY','EXPENSE_EDIT']) then raise exception '조회 권한이 없습니다.'; end if;
  return query
  with items as materialized (
    select b.*,b.approved_amount+approval.budget_adjustment_net(b.id,null) effective,
      exists(select 1 from finance.operating_mapping_2026 m where m.organization_id=p_org and m.budget_id=b.id)
      and (b.budget_code<>'OPERATING-REGISTRATION' or (b.approved_amount=3600000 and b.monthly_amount=300000
        and not exists(select 1 from approval.budget_adjustments a where a.organization_id=p_org
          and a.status='APPROVED' and b.id in (a.source_budget_id,a.target_budget_id)))) mapped
    from approval.budgets b where b.organization_id=p_org and b.fiscal_year=2026
  ), monthly as (
    select c.pos,coalesce(c.section||' > '||c.account||coalesce(' > '||nullif(c.detail,'-'),''),b.budget_item) item,
      mm, string_agg(b.budget_item,' + ' order by b.budget_code) original,
      sum(case when c.code='OPERATING-REGISTRATION' then c.amount else b.effective end) year_amount,
      sum(case when c.code='OPERATING-REGISTRATION' then c.amount/12
        else b.monthly_amount+approval.budget_adjustment_net(b.id,make_date(2026,mm,1)) end) month_amount
    from items b cross join generate_series(1,12) mm
    left join finance.operating_chart_2026() c on b.mapped and b.budget_code=c.code
    group by 1,2,3
  )
  select item,original,year_amount,array_agg(month_amount order by mm) from monthly
    group by pos,item,original,year_amount order by pos,item;
end $$;
revoke all on function finance.operating_print_2026(uuid,uuid) from public,anon,authenticated;
grant execute on function finance.operating_print_2026(uuid,uuid) to service_role;
notify pgrst,'reload schema';
