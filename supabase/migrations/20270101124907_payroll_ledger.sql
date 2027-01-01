-- Payroll does not post journal entries or debit budgets. Existing ERP approvals own both.
create table finance.payroll_people (
  organization_id uuid not null references core.organizations,
  id uuid not null default gen_random_uuid(), name text not null check (length(btrim(name)) between 1 and 40),
  title text not null check (length(btrim(title)) between 1 and 40),
  aliases text not null default '' check(length(aliases)<=150),
  member_id uuid, active boolean not null default true,
  primary key(organization_id,id), unique(organization_id,member_id), unique(organization_id,name)
);
create table finance.payroll_rates (
  organization_id uuid not null, person uuid not null, effective date not null check(extract(day from effective)=1),
  code text not null check (code in ('LABOR-CHAIR','LABOR-EXEC','LABOR-STAFF')),
  gross bigint not null check(gross between 1 and 99999999999),
  basis text not null check(length(btrim(basis)) between 1 and 200),
  primary key(organization_id,person,effective),
  foreign key(organization_id,person) references finance.payroll_people
);
create table finance.payroll_entries (
  organization_id uuid not null, id uuid not null default gen_random_uuid(), person uuid not null,
  period date not null check(extract(day from period)=1),
  kind text not null check(kind in ('salary','bonus','insurance','reserve','severance')),
  installment int not null default 1 check(installment between 1 and 4 and (kind='bonus' or installment=1)),
  budget_code text not null, gross bigint not null check(gross between 1 and 99999999999),
  tax bigint not null default 0 check(tax>=0), insurance bigint not null default 0 check(insurance>=0),
  other bigint not null default 0 check(other>=0), prior_ref text not null default '' check(length(prior_ref)<=100),
  note text not null default '' check(length(note)<=200),
  check(gross>tax+insurance+other and (kind not in ('insurance','reserve') or tax+insurance+other=0)),
  primary key(organization_id,id), foreign key(organization_id,person) references finance.payroll_people,
  unique(organization_id,person,period,kind,installment)
);
create unique index payroll_bonus_round on finance.payroll_entries
  (organization_id,person,(extract(year from period)),installment) where kind='bonus';
create table finance.payroll_matches (
  organization_id uuid not null, bank_id uuid not null references finance.bank_transactions(id),
  entry_id uuid not null, amount bigint not null check(amount>0), linked_by uuid not null,
  checked_by uuid, checked_at timestamptz, source_stamp text not null,
  primary key(organization_id,bank_id,entry_id),
  foreign key(organization_id,entry_id) references finance.payroll_entries
);
create index payroll_matching_entry on finance.payroll_matches(organization_id,entry_id);
create table finance.payroll_log (
  organization_id uuid not null references core.organizations, revision bigint generated always as identity,
  actor uuid not null, action text not null, target uuid, request jsonb not null,
  created_at timestamptz not null default now(), primary key(organization_id,revision)
);
alter table finance.payroll_people enable row level security;
alter table finance.payroll_rates enable row level security;
alter table finance.payroll_entries enable row level security;
alter table finance.payroll_matches enable row level security;
alter table finance.payroll_log enable row level security;
revoke all on finance.payroll_people,finance.payroll_rates,finance.payroll_entries,finance.payroll_matches,finance.payroll_log from public,anon,authenticated,service_role;
grant select,insert,update on finance.payroll_people,finance.payroll_rates,finance.payroll_entries,finance.payroll_matches to service_role;
grant delete on finance.payroll_matches,finance.payroll_entries to service_role;
grant select,insert on finance.payroll_log to service_role;

-- Only seed the three existing, uniquely identified login accounts. A budget is not a signed pay agreement.
insert into finance.payroll_people(organization_id,member_id,name,title,aliases)
select organization_id,user_id,display_name,
 case display_name when '안동연' then '조합장' when '오학동' then '사무국장' else '이사' end,
 case display_name when '장현제' then '장이사' else '' end
from (select m.*, count(*) over(partition by m.organization_id,m.display_name) n
 from finance.reimbursement_members m where active and organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83'
 and display_name in ('안동연','오학동','장현제')) s where n=1;

-- Confirmed person-to-item assignment. Suggested monthly values only, never accrued or posted on install.
insert into finance.payroll_rates(organization_id,person,effective,code,gross,basis)
select p.organization_id,p.id,x.start_date,x.code,x.amount,'2026년 인건비 예산안 기준 · 실제 지급액은 급여대장에서 확인'
from finance.payroll_people p join (values
  ('안동연',date '2026-01-01','LABOR-CHAIR',4300000),
  ('오학동',date '2026-01-01','LABOR-EXEC',3500000),
  ('장현제',date '2026-01-01','LABOR-STAFF',2300000),
  ('장현제',date '2026-07-01','LABOR-STAFF',3500000)
) x(name,start_date,code,amount) on x.name=p.name
where p.organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83';

create function finance.payroll_authorize(p_org uuid,p_actor uuid) returns void
language plpgsql stable security invoker set search_path='' as $$
begin
 if not exists(select from finance.reimbursement_members where organization_id=p_org and user_id=p_actor and active and 'ADMIN'=any(permissions))
 then raise exception '급여 관리 권한이 필요합니다.'; end if;
end $$;

-- Use only transaction fields required for reconciliation. Never expose the bank account or raw payload.
create function finance.payroll_stamp(b finance.bank_transactions) returns text
language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_array(b.description,b.counterparty,b.withdrawal_amount,b.deposit_amount,extract(epoch from b.transacted_at),
  b.raw_payload->>'transaction_date',b.confirmed_account_subject_id,b.deleted_at,b.classification_status)::text)
$$;

create function finance.payroll_snapshot(p_org uuid,p_actor uuid,p_year integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare first_day date:=make_date(p_year,1,1); last_day date:=make_date(p_year+1,1,1);
begin
 perform finance.payroll_authorize(p_org,p_actor);
 if p_year not between 2000 and 2100 then raise exception '조회연도를 확인해 주세요.'; end if;
 return jsonb_build_object(
  'revision',coalesce((select max(revision) from finance.payroll_log where organization_id=p_org),0),
  'people',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'title',title,'aliases',aliases,'active',active,'self',coalesce(member_id=p_actor,false)) order by case title when '조합장' then 0 when '사무국장' then 1 else 2 end,name) from finance.payroll_people where organization_id=p_org),'[]'),
  'rates',coalesce((select jsonb_agg(to_jsonb(r)-'organization_id' order by effective desc) from finance.payroll_rates r where organization_id=p_org),'[]'),
  'entries',coalesce((select jsonb_agg(to_jsonb(e)-'organization_id' order by period desc,person,kind,installment)
     from finance.payroll_entries e where organization_id=p_org),'[]'),
  'budgets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',budget_code,'amount',approved_amount,'used',executed_amount,'status',mapping_status))
    from approval.budgets where organization_id=p_org and fiscal_year=p_year and budget_code like 'LABOR-%'),'[]'),
  'proposal',case when p_year=2026 then (select jsonb_build_object('status',d.status,'lines',
     (select jsonb_object_agg(x->>'code',x->'amount') from jsonb_array_elements(d.proposal) x where x->>'section'='인건비'))
     from finance.operating_decision_2026 d where d.organization_id=p_org) end,
  'bank',coalesce((
   with sources as (
    select b.id, b.withdrawal_amount amount, b.description, b.counterparty, b.confirmed_account_subject_id,
     b.deleted_at is null and b.classification_status is distinct from 'EXCLUDED' and b.deposit_amount=0 and b.withdrawal_amount>0 valid,
     finance.payroll_stamp(b) stamp,
     left(coalesce(nullif(b.raw_payload->>'transaction_date',''),to_char(b.transacted_at at time zone 'Asia/Seoul','YYYY-MM-DD')),10) as dt
    from finance.bank_transactions b
    where b.organization_id=p_org and (
     (b.transacted_at >= first_day::timestamp at time zone 'Asia/Seoul' and b.transacted_at < last_day::timestamp at time zone 'Asia/Seoul'
      and b.deleted_at is null and b.withdrawal_amount>0 and b.deposit_amount=0 and b.classification_status is distinct from 'EXCLUDED'
      and (regexp_replace(concat_ws(' ',b.description,b.counterparty),'[[:space:]]','','g') ~ '급여|월급|상여|보너스|국민연금|건강보험|고용보험|산재보험|4대보험|퇴직'
       or exists(select from finance.expense_resolutions r where r.organization_id=p_org and r.bank_transaction_id=b.id and r.deleted_at is null
        and concat_ws(' ',r.subject,r.resolution_data->>'representativeAccountTitle') ~ '급여|월급|상여|4대보험|퇴직')))
     or exists(select from finance.payroll_matches m where m.organization_id=p_org and m.bank_id=b.id))
   )
   select jsonb_agg(jsonb_build_object('id',b.id,'date',b.dt,'amount',b.amount,'description',b.description,'recipient',b.counterparty,
    'stamp',b.stamp,'valid',b.valid,'account',s.name,'documents',coalesce(d.docs,'[]'),
    'links',coalesce((select jsonb_agg(jsonb_build_object('entry',m.entry_id,'amount',m.amount,'checked',m.checked_by is not null,
      'mine',m.linked_by=p_actor,'changed',m.source_stamp<>b.stamp)) from finance.payroll_matches m where m.organization_id=p_org and m.bank_id=b.id),'[]'))
    order by b.dt desc,b.id)
   from sources b left join finance.account_subjects s on s.organization_id=p_org and s.id=b.confirmed_account_subject_id
   left join lateral (
    select jsonb_agg(jsonb_build_object('id',r.id,'no',r.resolution_no,'subject',r.subject,'status',r.approval_status,
     'author',a.author_user_id=p_actor,'updated',r.updated_at,'voucher',r.voucher_status,'budget',r.budget_id,
     'account',r.resolution_data->>'representativeAccountTitle','amount',r.total_payment_amount,'direct',r.bank_transaction_id=b.id)) docs
    from finance.expense_resolutions r left join finance.expense_authorization_bindings a on a.organization_id=p_org and a.resolution_id=r.id
    where r.organization_id=p_org and r.deleted_at is null and r.id in (
     select q.id from finance.expense_resolutions q where q.organization_id=p_org and q.bank_transaction_id=b.id and q.deleted_at is null
     union select t.resolution_id from finance.expense_resolution_bank_transactions t where t.organization_id=p_org and t.bank_transaction_id=b.id)
   ) d on true
  ),'[]'),
  'history',coalesce((select jsonb_agg(to_jsonb(h) order by revision desc) from (
    select l.revision,l.created_at,l.action,m.display_name,l.target from finance.payroll_log l
    left join finance.reimbursement_members m on m.organization_id=l.organization_id and m.user_id=l.actor
    where l.organization_id=p_org order by revision desc limit 30) h),'[]'));
end $$;

create function finance.payroll_change(p_org uuid,p_actor uuid,p_revision bigint,p_input jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare
 op text:=p_input->>'op'; who uuid:=nullif(p_input->>'person','')::uuid;
 target_id uuid:=nullif(p_input->>'id','')::uuid;
 mon date; k text:=p_input->>'kind'; line jsonb;
 emp finance.payroll_people; rate finance.payroll_rates; item finance.payroll_entries;
 bank finance.bank_transactions; subject_name text; first_person uuid; first_kind text;
 total bigint:=0; linked bigint; rev bigint; previously_booked boolean;
begin
 perform finance.payroll_authorize(p_org,p_actor);
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,6283));
 select coalesce(max(revision),0) into rev from finance.payroll_log where organization_id=p_org;
 if rev is distinct from p_revision then raise exception '다른 사용자가 급여대장을 변경했습니다. 새로고침 후 확인해 주세요.'; end if;
 if op in ('rate','entry') then
   if coalesce(p_input->>'month','') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception '귀속월을 확인해 주세요.'; end if;
   mon:=((p_input->>'month')||'-01')::date;
   select * into emp from finance.payroll_people where organization_id=p_org and id=who and active;
   if not found then raise exception '재직 중인 임직원을 선택해 주세요.'; end if;
 end if;
 case op
 when 'month' then
   if jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 50
    then raise exception '등록할 월 급여를 선택해 주세요.'; end if;
   -- Reuse all single-row checks and the same transaction. Do not leave a partial month on conflict.
   for line in select value from jsonb_array_elements(p_input->'rows') loop
     if jsonb_typeof(line)<>'object' then raise exception '지급 정보를 확인해 주세요.'; end if;
     rev:=finance.payroll_change(p_org,p_actor,rev,line||jsonb_build_object('op','entry','kind','salary',
         'month',p_input->>'month','installment',1,'prior','','note','월 급여 일괄 등록'));
   end loop;
   return rev;
 when 'person' then
   if target_id is null then
     insert into finance.payroll_people(organization_id,name,title,aliases)
     values(p_org,btrim(p_input->>'name'),btrim(p_input->>'title'),btrim(coalesce(p_input->>'aliases',''))) returning id into target_id;
   else
     update finance.payroll_people set title=btrim(p_input->>'title'),aliases=btrim(coalesce(p_input->>'aliases','')),active=(p_input->>'active')::boolean
       where organization_id=p_org and id=target_id;
     if not found then raise exception '등록된 임직원이 아닙니다.'; end if;
   end if;
 when 'rate' then
   if exists(select from finance.payroll_entries e where e.organization_id=p_org and e.person=who and e.period>=mon and
     not exists(select from finance.payroll_rates v where v.organization_id=p_org and v.person=who and v.effective>mon and v.effective<=e.period))
   then raise exception '이미 작성한 급여대장이 있습니다. 해당 기간을 먼저 검토해 주세요.'; end if;
   insert into finance.payroll_rates(organization_id,person,effective,code,gross,basis)
     values(p_org,who,mon,p_input->>'code',(p_input->>'gross')::bigint,btrim(p_input->>'basis'))
     on conflict(organization_id,person,effective) do update set gross=excluded.gross,code=excluded.code,basis=excluded.basis;
   target_id:=who;
 when 'entry' then
   select * into rate from finance.payroll_rates where organization_id=p_org and person=who and effective<=mon order by effective desc limit 1;
   if k='salary' and rate.code is null then raise exception '보수 기준과 예산 세목을 먼저 확정해 주세요.'; end if;
   if k='salary' and (p_input->>'gross')::bigint<>rate.gross and nullif(btrim(p_input->>'note'),'') is null
      then raise exception '보수 기준과 다른 금액의 사유를 입력해 주세요.'; end if;
   insert into finance.payroll_entries(organization_id,person,period,kind,installment,budget_code,gross,tax,insurance,other,prior_ref,note)
   values(p_org,who,mon,k,coalesce((p_input->>'installment')::int,1),
    case k when 'salary' then rate.code when 'bonus' then 'LABOR-BONUS' when 'insurance' then 'LABOR-STATUTORY' else 'LABOR-RETIREMENT' end,
    (p_input->>'gross')::bigint,coalesce((p_input->>'tax')::bigint,0),coalesce((p_input->>'insurance')::bigint,0),coalesce((p_input->>'other')::bigint,0),
    btrim(coalesce(p_input->>'prior','')),btrim(coalesce(p_input->>'note',''))) returning id into target_id;
 when 'remove' then
   delete from finance.payroll_entries where organization_id=p_org and id=target_id and
    not exists(select from finance.payroll_matches where organization_id=p_org and entry_id=target_id);
   if not found then raise exception '지급 연결이 없는 급여대장만 취소할 수 있습니다.'; end if;
 when 'match','unmatch','review' then
   select * into bank from finance.bank_transactions where organization_id=p_org and id=target_id for update;
   if not found or finance.payroll_stamp(bank) is distinct from p_input->>'stamp' then raise exception '통장 원본이 변경되었습니다. 다시 조회해 주세요.'; end if;
   if op='unmatch' then
     if exists(select from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null and r.bank_transaction_id=target_id
       and (r.approval_status not in ('작성중','반려') or r.voucher_no is not null or r.budget_id is not null))
       then raise exception '예산이 연결되거나 상신된 결의서는 원본에서 먼저 정정해 주세요.'; end if;
     delete from finance.payroll_matches where organization_id=p_org and bank_id=target_id;
     if not found then raise exception '이미 해제된 거래입니다.'; end if;
   else
     select name into subject_name from finance.account_subjects where organization_id=p_org and id=bank.confirmed_account_subject_id;
     if bank.deleted_at is not null or bank.classification_status='EXCLUDED' or bank.deposit_amount<>0 or bank.withdrawal_amount<=0
       or concat_ws(' ',bank.description,bank.counterparty,subject_name) ~ '차[[:space:]]*[용입]|대여금|원금상환'
       or exists(select from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null and r.bank_transaction_id=target_id
            and concat_ws(' ',r.subject,r.resolution_data->>'representativeAccountTitle') ~ '차[[:space:]]*[용입]|대여금|원금상환')
     then raise exception '차입금 상환 또는 유효하지 않은 출금은 급여와 연결할 수 없습니다.'; end if;
     if op='review' then
       if exists(select from finance.payroll_matches m join finance.payroll_entries e on e.organization_id=m.organization_id and e.id=m.entry_id
         join finance.payroll_people p on p.organization_id=e.organization_id and p.id=e.person
         where m.organization_id=p_org and m.bank_id=target_id and
          (m.linked_by=p_actor or p.member_id=p_actor or m.source_stamp<>finance.payroll_stamp(bank) or m.checked_by is not null))
         then raise exception '연결 담당자와 지급 대상자를 제외한 관리자가 검토해야 합니다.'; end if;
       update finance.payroll_matches set checked_by=p_actor,checked_at=now() where organization_id=p_org and bank_id=target_id;
       if not found then raise exception '지급 연결을 먼저 완료해 주세요.'; end if;
     else
       if jsonb_typeof(p_input->'parts') is distinct from 'array' or jsonb_array_length(p_input->'parts') not between 1 and 60
        or exists(select from finance.payroll_matches where organization_id=p_org and bank_id=target_id)
        then raise exception '이미 연결되었거나 배분 정보가 잘못되었습니다.'; end if;
       for line in select value from jsonb_array_elements(p_input->'parts') loop
         select * into item from finance.payroll_entries where organization_id=p_org and id=(line->>'entry')::uuid for update;
         if not found then raise exception '급여대장 내역을 찾을 수 없습니다.'; end if;
         if item.period>date_trunc('month',bank.transacted_at at time zone 'Asia/Seoul')::date then
           raise exception '출금월 이후의 급여는 연결할 수 없습니다.'; end if;
         if first_person is not null and (item.person<>first_person or item.kind<>first_kind or previously_booked<>(item.prior_ref<>'')) then
           raise exception '동일인, 동일 항목, 동일 비용 반영 구분의 지급분만 함께 연결할 수 있습니다.'; end if;
         first_person:=item.person; first_kind:=item.kind; previously_booked:=item.prior_ref<>'';
         if exists(select from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null and r.bank_transaction_id=target_id
           and r.budget_id is not null and (previously_booked or not exists(select from approval.budgets b where b.organization_id=p_org and b.id=r.budget_id
            and b.budget_code=item.budget_code and b.fiscal_year=extract(year from item.period))))
           then raise exception '기존 예산 반영과 중복되거나 귀속이 다릅니다. 원본을 먼저 확인해 주세요.'; end if;
         select coalesce(sum(amount),0) into linked from finance.payroll_matches where organization_id=p_org and entry_id=item.id;
         if linked+(line->>'amount')::bigint>item.gross-item.tax-item.insurance-item.other then raise exception '미지급액을 초과합니다.'; end if;
         insert into finance.payroll_matches(organization_id,bank_id,entry_id,amount,linked_by,source_stamp)
          values(p_org,target_id,item.id,(line->>'amount')::bigint,p_actor,finance.payroll_stamp(bank));
         total:=total+(line->>'amount')::bigint;
       end loop;
       if total<>bank.withdrawal_amount then raise exception '배분 합계와 실제 출금액이 일치해야 합니다.'; end if;
     end if;
   end if;
 else raise exception '지원하지 않는 급여 요청입니다.';
 end case;
 insert into finance.payroll_log(organization_id,actor,action,target,request) values(p_org,p_actor,op,target_id,p_input) returning revision into rev;
 return rev;
end $$;

revoke all on function finance.payroll_authorize(uuid,uuid),finance.payroll_stamp(finance.bank_transactions),
 finance.payroll_snapshot(uuid,uuid,integer),finance.payroll_change(uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function finance.payroll_authorize(uuid,uuid),finance.payroll_stamp(finance.bank_transactions),
 finance.payroll_snapshot(uuid,uuid,integer),finance.payroll_change(uuid,uuid,bigint,jsonb) to service_role;
