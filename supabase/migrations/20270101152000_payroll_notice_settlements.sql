-- The bank remains the source of cash. Only explicitly registered, independently
-- reviewed settlements change the expense basis. No retrospective updates.
alter table finance.payroll_people add column joined_month date, add column insured_from date,
 add column fee_start date, add column fee_end date, add column fee_gross bigint,
 add constraint payroll_fee_period check (
  (fee_start is null and fee_end is null and fee_gross is null) or
  (fee_start is not null and fee_end is not null and fee_gross is not null and fee_gross>0
   and fee_start<=fee_end and extract(day from fee_start)=1 and extract(day from fee_end)=1
   and (insured_from is null or fee_end<insured_from)));
-- Confirmed applicability dates for the three existing named members only.
update finance.payroll_people p set
 insured_from=case p.id when '2c92e197-e31a-4da5-80b0-4b7abb82dcd4' then date '2026-07-01' else date '2027-01-01' end,
 joined_month=case when p.id='2c92e197-e31a-4da5-80b0-4b7abb82dcd4' then date '2026-07-01' end
where p.organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83'
 and p.id in ('2c92e197-e31a-4da5-80b0-4b7abb82dcd4','99944d84-a62a-4fe4-8998-0c2010b2fa80','7f7238f9-218a-46da-9b41-1ccd3f2403f6')
 and p.member_id is not null and p.active;

update finance.payroll_people set fee_start=date '2025-07-01',fee_end=date '2026-12-01',fee_gross=3500000
 where organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83' and id='99944d84-a62a-4fe4-8998-0c2010b2fa80'
 and insured_from=date '2027-01-01';

-- Confirm the gross basis without rewriting earlier rates or accruing payments.
insert into finance.payroll_rates(organization_id,person,effective,code,gross,basis)
 select p.organization_id,p.id,p.insured_from,x.code,x.gross,'조합 확인 월 세전 보수 · 보험료는 개인별 고지액 대조'
 from finance.payroll_people p join (values
 ('2c92e197-e31a-4da5-80b0-4b7abb82dcd4'::uuid,'LABOR-STAFF',3500000),
 ('99944d84-a62a-4fe4-8998-0c2010b2fa80'::uuid,'LABOR-EXEC',3500000),
 ('7f7238f9-218a-46da-9b41-1ccd3f2403f6'::uuid,'LABOR-CHAIR',4300000)) x(person,code,gross) on p.id=x.person
 where p.organization_id='9641e5ba-4640-4db1-bf18-23aa7acadf83' and p.insured_from is not null
 on conflict(organization_id,person,effective) do update set basis=excluded.basis
 where payroll_rates.code=excluded.code and payroll_rates.gross=excluded.gross and payroll_rates.basis like '2026년 인건비 예산안 기준%';

create function finance.check_payroll_period() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p finance.payroll_people;
begin
 select * into p from finance.payroll_people where organization_id=new.organization_id and id=new.person;
 if new.period<p.joined_month then raise exception '입사 전 귀속월입니다.'; end if;
 if new.kind='salary' and new.period between p.fee_start and p.fee_end
   then raise exception '지급수수료로 처리한 기간입니다. 급여 중복 등록을 확인하세요.'; end if;
 if new.period<p.insured_from and (new.kind='insurance' or new.insurance>0 or new.notice_id is not null)
   then raise exception '4대보험 적용 시작월을 확인하세요.'; end if;
 return new;
end $$;
revoke all on function finance.check_payroll_period() from public,anon,authenticated;
create table finance.payroll_notices (
 organization_id uuid not null references core.organizations, id uuid not null default gen_random_uuid(),
 period date not null check(extract(day from period)=1), reference text not null check(length(reference) between 1 and 100),
 rows jsonb not null, personal bigint not null check(personal>=0), employer bigint not null check(employer>0),
 created_ids uuid[] not null, primary key(organization_id,id), unique(organization_id,period), unique(organization_id,reference)
);
alter table finance.payroll_entries add column notice_id uuid,
 add foreign key(organization_id,notice_id) references finance.payroll_notices;
create trigger check_payroll_period before insert or update on finance.payroll_entries
 for each row execute function finance.check_payroll_period();
create index payroll_notice_entries on finance.payroll_entries(organization_id,notice_id) where notice_id is not null;
create table finance.payroll_settlements (
 organization_id uuid not null, bank_id uuid primary key references finance.bank_transactions,
 notice uuid not null, kind text not null check(kind in ('salary','insurance')),
 expense bigint not null check(expense>0), cash bigint not null check(cash>0),
 personal bigint not null check(personal>=0), tax bigint not null check(tax>=0), other bigint not null check(other>=0),
 checked boolean not null default false, source_stamp text not null, budget_code text not null,
 foreign key(organization_id,notice) references finance.payroll_notices,
 check(case when kind='salary' then expense=cash+personal+tax+other
   else cash=expense+personal and tax=0 and other=0 end)
);
create unique index payroll_single_remittance on finance.payroll_settlements(organization_id,notice) where kind='insurance';
alter table finance.payroll_notices enable row level security;
alter table finance.payroll_settlements enable row level security;
revoke all on finance.payroll_notices,finance.payroll_settlements from public,anon,authenticated;
grant select,insert,update,delete on finance.payroll_notices,finance.payroll_settlements to service_role;
create policy payroll_server_only on finance.payroll_notices as restrictive for all to anon,authenticated using(false) with check(false);
create policy payroll_server_only on finance.payroll_settlements as restrictive for all to anon,authenticated using(false) with check(false);

alter function finance.payroll_change(uuid,uuid,bigint,jsonb) rename to payroll_change_base;
create function finance.payroll_change(p_org uuid,p_actor uuid,p_revision bigint,p_input jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare
 op text:=p_input->>'op'; rev bigint; target uuid:=nullif(p_input->>'id','')::uuid;
 mon date; line jsonb; personal bigint; employer bigint; emp uuid; sal finance.payroll_entries;
 item finance.payroll_entries; n finance.payroll_notices; created uuid[]:='{}';
 b finance.bank_transactions; s finance.payroll_settlements;
 subtotal bigint:=0; contribution bigint:=0; source_day date;
begin
 perform finance.payroll_authorize(p_org,p_actor);
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,6283));
 select coalesce(max(revision),0) into rev from finance.payroll_log where organization_id=p_org;
 if rev is distinct from p_revision then raise exception '급여대장이 변경되었습니다. 다시 확인해 주세요.'; end if;
 if op='notice' then
   if coalesce(p_input->>'month','') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
     or coalesce(length(btrim(p_input->>'reference')),0) not between 1 and 100
     or jsonb_typeof(p_input->'rows') is distinct from 'array' or jsonb_array_length(p_input->'rows') not between 1 and 50
     or exists(select from jsonb_array_elements(p_input->'rows') l group by (l->>'person')::uuid having count(*)>1)
   then raise exception '귀속월, 고지서 번호와 대상자를 확인해 주세요.'; end if;
   mon:=((p_input->>'month')||'-01')::date;
   for line in select value from jsonb_array_elements(p_input->'rows') loop
     emp:=(line->>'person')::uuid;
     if jsonb_typeof(line->'employee') is distinct from 'array' or jsonb_array_length(line->'employee')<>4
       or jsonb_typeof(line->'employer') is distinct from 'array' or jsonb_array_length(line->'employer')<>5
       or exists(select from jsonb_array_elements(line->'employee' || (line->'employer') ||
         jsonb_build_array(line->'gross',line->'tax',line->'other')) x
         where jsonb_typeof(x)<>'number' or x::text !~ '^[0-9]{1,11}$')
       or not exists(select from finance.payroll_people where organization_id=p_org and id=emp and active)
     then raise exception '임직원과 개인별 공제액을 확인해 주세요.'; end if;
     select sum(value::bigint) into personal from jsonb_array_elements_text(line->'employee');
     select sum(value::bigint) into employer from jsonb_array_elements_text(line->'employer');
     if employer<=0 or (line->>'gross')::bigint<=personal+(line->>'tax')::bigint+(line->>'other')::bigint
       then raise exception '감면·환급 또는 실수령액을 개별 확인해 주세요.'; end if;
     subtotal:=subtotal+personal; contribution:=contribution+employer;
     for item in select * from finance.payroll_entries where organization_id=p_org and person=emp and period=mon
       and kind in ('salary','insurance') for update loop
       if item.prior_ref<>'' or item.notice_id is not null
         or exists(select from finance.payroll_matches where organization_id=p_org and entry_id=item.id)
         or (item.kind='salary' and (item.gross,item.tax,item.insurance,item.other) is distinct from
           ((line->>'gross')::bigint,(line->>'tax')::bigint,personal,(line->>'other')::bigint))
         or (item.kind='insurance' and item.gross<>employer)
       then raise exception '기존 급여대장의 금액, 지급 연결 또는 비용 반영 내역을 확인해 주세요.'; end if;
     end loop;
     if not exists(select from finance.payroll_entries where organization_id=p_org and person=emp and period=mon and kind='salary') then
       rev:=finance.payroll_change_base(p_org,p_actor,rev,jsonb_build_object('op','entry','kind','salary','person',emp,
         'month',p_input->>'month','gross',line->'gross','tax',line->'tax','insurance',personal,'other',line->'other',
         'note','급여대장 및 고지서 대조 '||btrim(p_input->>'reference')));
       created:=array_append(created,(select id from finance.payroll_entries where organization_id=p_org and person=emp and period=mon and kind='salary'));
     end if;
     if not exists(select from finance.payroll_entries where organization_id=p_org and person=emp and period=mon and kind='insurance') then
       rev:=finance.payroll_change_base(p_org,p_actor,rev,jsonb_build_object('op','entry','kind','insurance','person',emp,
         'month',p_input->>'month','gross',employer,'note','고지서 조합 부담분'));
       created:=array_append(created,(select id from finance.payroll_entries where organization_id=p_org and person=emp and period=mon and kind='insurance'));
     end if;
   end loop;
   if (p_input->>'billed')::bigint is distinct from subtotal+contribution then raise exception '고지액이 부담금 합계와 다릅니다.'; end if;
   insert into finance.payroll_notices(organization_id,period,reference,rows,personal,employer,created_ids)
    values(p_org,mon,btrim(p_input->>'reference'),p_input->'rows',subtotal,contribution,created) returning id into target;
   update finance.payroll_entries set notice_id=target where organization_id=p_org and period=mon and kind in ('salary','insurance')
    and person in (select (l->>'person')::uuid from jsonb_array_elements(p_input->'rows') l);
 elsif op='cancelNotice' then
   select * into n from finance.payroll_notices where organization_id=p_org and id=target for update;
   if not found or exists(select from finance.payroll_settlements where organization_id=p_org and notice=target)
    then raise exception '연결 전 고지서만 취소할 수 있습니다.'; end if;
   delete from finance.payroll_entries where organization_id=p_org and notice_id=target and id=any(n.created_ids);
   update finance.payroll_entries set notice_id=null where organization_id=p_org and notice_id=target;
   delete from finance.payroll_notices where organization_id=p_org and id=target;
 elsif op in ('match','review','unmatch','remit') then
   select * into s from finance.payroll_settlements where organization_id=p_org and bank_id=target;
   if op='match' then
     select e.* into sal from finance.payroll_entries e join jsonb_array_elements(p_input->'parts') x on (x->>'entry')::uuid=e.id
      where e.organization_id=p_org and e.notice_id is not null;
   end if;
   if op<>'remit' and s.bank_id is null and sal.id is null then
     return finance.payroll_change_base(p_org,p_actor,rev,p_input);
   end if;
   select * into b from finance.bank_transactions where organization_id=p_org and id=target for update;
   if not found or finance.payroll_stamp(b) is distinct from p_input->>'stamp' then raise exception '통장 원본이 변경되었습니다.'; end if;
   if exists(select from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null and
       (r.bank_transaction_id=target or exists(select from finance.expense_resolution_bank_transactions l
        where l.organization_id=p_org and l.resolution_id=r.id and l.bank_transaction_id=target))
       and (r.approval_status<>'작성중' or r.voucher_no is not null or r.budget_id is not null or r.bank_transaction_id is distinct from target))
      or exists(select from finance.vouchers where organization_id=p_org and bank_transaction_id=target and deleted_at is null)
     then raise exception '예산 또는 전표가 연결된 기존 지출은 정산 전에 별도로 확인하세요.'; end if;
   if op='unmatch' then
     delete from finance.payroll_settlements where organization_id=p_org and bank_id=target;
     return finance.payroll_change_base(p_org,p_actor,rev,p_input);
   end if;
   if op='review' then
     if s.source_stamp<>finance.payroll_stamp(b) or s.checked then raise exception '원본 또는 검토 상태를 확인하세요.'; end if;
     if s.kind='insurance' then
       -- The payee of an insurance bill is the collecting agency, not an individual employee.
       if exists(select from finance.payroll_matches where organization_id=p_org and bank_id=target and
         (linked_by=p_actor or checked_by is not null or source_stamp<>s.source_stamp))
        then raise exception '연결 담당자 외 관리자가 검토해야 합니다.'; end if;
       update finance.payroll_matches set checked_by=p_actor,checked_at=now() where organization_id=p_org and bank_id=target;
       if not found then raise exception '보험료 출금 연결을 확인하세요.'; end if;
     else
       rev:=finance.payroll_change_base(p_org,p_actor,rev,p_input);
     end if;
     update finance.payroll_settlements set checked=true where organization_id=p_org and bank_id=target;
     if s.kind='salary' then return rev; end if;
   else
     source_day:=coalesce(nullif(b.raw_payload->>'transaction_date','')::date,(b.transacted_at at time zone 'Asia/Seoul')::date);
     if b.deleted_at is not null or b.deposit_amount<>0 or b.withdrawal_amount<=0 or b.classification_status='EXCLUDED'
       or exists(select from finance.payroll_matches where organization_id=p_org and bank_id=target)
       or (b.confirmed_account_subject_id is not null and not exists(select from finance.account_subjects a where
         a.organization_id=p_org and a.id=b.confirmed_account_subject_id and a.is_active and a.name=case when op='remit' then '보험료' else '급여' end))
     then raise exception '유효한 미연결 출금과 확정 계정을 확인해 주세요.'; end if;
     if op='match' then
       if sal.kind is distinct from 'salary' or jsonb_array_length(p_input->'parts')<>1 or date_trunc('month',source_day)::date<>sal.period
         or sal.gross-sal.tax-sal.insurance-sal.other<>b.withdrawal_amount then raise exception '동월 실수령액과 일치하는 출금 한 건만 연결하세요.'; end if;
       rev:=finance.payroll_change_base(p_org,p_actor,rev,p_input);
       insert into finance.payroll_settlements values(p_org,target,sal.notice_id,'salary',sal.gross,b.withdrawal_amount,
         sal.insurance,sal.tax,sal.other,false,finance.payroll_stamp(b),sal.budget_code);
       return rev;
     end if;
     select * into n from finance.payroll_notices where organization_id=p_org and id=(p_input->>'notice')::uuid;
     if not found or source_day<n.period or extract(year from source_day)<>extract(year from n.period)
       or b.withdrawal_amount<>n.employer+n.personal
       or regexp_replace(concat_ws(' ',b.description,b.counterparty),'[[:space:]]','','g') !~ '4대보험|사회보험|건강보험|국민연금|고용보험|산재보험|통합징수'
       or concat_ws(' ',b.description,b.counterparty) ~ '차[[:space:]]*[용입]|대여금|원금상환'
     then raise exception '통장 적요, 고지서 귀속월과 실제 납부액을 확인하세요.'; end if;
     insert into finance.payroll_matches(organization_id,bank_id,entry_id,amount,linked_by,source_stamp)
      select p_org,target,e.id,e.gross,p_actor,finance.payroll_stamp(b) from finance.payroll_entries e
       where e.organization_id=p_org and e.notice_id=n.id and e.kind='insurance';
     if (select sum(amount) from finance.payroll_matches where organization_id=p_org and bank_id=target) is distinct from n.employer
      then raise exception '조합 부담액을 확인하세요.'; end if;
     insert into finance.payroll_settlements values(p_org,target,n.id,'insurance',n.employer,b.withdrawal_amount,
       n.personal,0,0,false,finance.payroll_stamp(b),'LABOR-STATUTORY');
   end if;
 else
   if op='remove' and exists(select from finance.payroll_entries where organization_id=p_org and id=target and notice_id is not null)
     then raise exception '고지 등록을 먼저 취소해 주세요.'; end if;
   return finance.payroll_change_base(p_org,p_actor,rev,p_input);
 end if;
 insert into finance.payroll_log(organization_id,actor,action,target,request) values(p_org,p_actor,op,target,p_input) returning revision into rev;
 return rev;
end $$;
revoke all on function finance.payroll_change(uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function finance.payroll_change(uuid,uuid,bigint,jsonb) to service_role;

-- Apply the split to exactly one budgeted, checked single-bank resolution.
create function finance.payroll_resolution_amount(p_org uuid,p_id text,p_cash numeric)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((
  select s.expense from finance.expense_resolutions r
  join finance.payroll_settlements s on s.bank_id=r.bank_transaction_id and s.organization_id=r.organization_id
  join approval.budgets b on b.id=r.budget_id and b.organization_id=r.organization_id and b.budget_code=s.budget_code
  where r.organization_id=p_org and r.id=p_id and r.deleted_at is null and s.checked
    and s.cash=p_cash and r.total_payment_amount=s.cash
 ),p_cash)
$$;

create function finance.payroll_debit(p_org uuid,p_budget uuid,p_kind text)
returns uuid language sql stable security invoker set search_path='' as $$
 select case when count(*)=1 then min(a.id::text)::uuid end from finance.account_subjects a
 join finance.account_subject_budget_links l on l.organization_id=a.organization_id and l.account_subject_id=a.id
 where a.organization_id=p_org and a.is_active and a.subject_type='지출' and a.normal_balance='차변'
  and a.name=case when p_kind='salary' then '급여' else '보험료' end and l.status='ACTIVE' and l.budget_id=p_budget
$$;

create function finance.payroll_liability(p_org uuid) returns uuid
language sql stable security invoker set search_path='' as $$
 select case when count(*)=1 then min(id::text)::uuid end from finance.account_subjects
 where organization_id=p_org and name='예수금' and is_active and subject_type='부채' and normal_balance='대변'
$$;

create function finance.guard_payroll_resolution() returns trigger
language plpgsql security invoker set search_path='' as $$
declare s finance.payroll_settlements; source finance.bank_transactions;
begin
 if tg_op='UPDATE' and old.bank_transaction_id is distinct from new.bank_transaction_id and old.budget_id is not null
    and exists(select from finance.payroll_settlements where organization_id=old.organization_id and bank_id=old.bank_transaction_id)
   then raise exception '급여 정산에 연결한 원본 출금은 변경할 수 없습니다.'; end if;
 if new.deleted_at is not null or new.bank_transaction_id is null then return new; end if;
 select * into s from finance.payroll_settlements where organization_id=new.organization_id and bank_id=new.bank_transaction_id for share;
 if not found then return new; end if;
 if new.approval_status='작성중' and new.budget_id is null then return new; end if;
 select * into source from finance.bank_transactions where organization_id=new.organization_id and id=s.bank_id;
 if not s.checked or finance.payroll_stamp(source) is distinct from s.source_stamp
   or s.cash is distinct from new.total_payment_amount or new.expense_kind is distinct from 'BANK_POST_APPROVAL'
   or new.approval_document_id is not null or new.resolution_data->>'resolutionType' is distinct from 'SINGLE'
   or new.resolution_data->>'vat' is distinct from '0'
   or new.resolution_data->>'representativeAccountTitle' is distinct from (case when s.kind='salary' then '급여' else '보험료' end)
   or coalesce(jsonb_array_length(nullif(new.resolution_data->'bankTransactions','null')),0)>1
   or new.budget_month is distinct from date_trunc('month',new.actual_expense_date)::date
   or not exists(select from approval.budgets b join finance.expense_detail_items d on d.budget_id=b.id
      where b.organization_id=new.organization_id and b.id=new.budget_id and b.budget_code=s.budget_code
        and b.fiscal_year=extract(year from new.budget_month) and b.mapping_status='CONFIRMED'
        and d.id=new.expense_detail_id and d.is_active and d.status='CONFIRMED')
   or (s.kind='salary' and not exists(select from finance.payroll_matches m join finance.payroll_entries e
     on e.organization_id=m.organization_id and e.id=m.entry_id join finance.payroll_people p
     on p.organization_id=e.organization_id and p.id=e.person
     where m.organization_id=s.organization_id and m.bank_id=s.bank_id and e.period=new.budget_month
       and p.name=new.resolution_data#>>'{accountAllocations,0,salaryRecipientName}'))
   then raise exception '급여 정산의 검토 상태, 지급 대상자, 출금 원본 및 예산을 확인하세요.'; end if;
 if new.approval_status in ('승인대기','승인완료') and
   (finance.payroll_debit(s.organization_id,new.budget_id,s.kind) is null or
    (s.personal+s.tax+s.other>0 and finance.payroll_liability(s.organization_id) is null))
  then raise exception '급여·보험료 예산 연결 또는 예수금 계정을 확인하세요.'; end if;
 return new;
end $$;
create trigger guard_payroll_resolution before insert or update on finance.expense_resolutions
 for each row execute function finance.guard_payroll_resolution();

revoke all on function finance.payroll_resolution_amount(uuid,text,numeric),finance.payroll_debit(uuid,uuid,text),
 finance.payroll_liability(uuid),finance.guard_payroll_resolution() from public,anon,authenticated;
grant execute on function finance.payroll_resolution_amount(uuid,text,numeric),finance.payroll_debit(uuid,uuid,text),
 finance.payroll_liability(uuid),finance.guard_payroll_resolution() to service_role;

-- Preserve the existing authorization, VAT, closing, idempotency and approval checks.
-- Abort if any expected implementation has changed.
do $migration$
declare def text; part text; replacement text;
begin
 def:=pg_get_functiondef('finance.payroll_snapshot(uuid,uuid,integer)'::regprocedure);
 if strpos(def,$old$'aliases',aliases,$old$)=0 then raise exception 'payroll people changed'; end if;
 def:=replace(def,$old$'aliases',aliases,$old$,$new$'aliases',aliases,'joined',joined_month,'insuredFrom',insured_from,
  'feePeriod',case when fee_start is not null then jsonb_build_object(
    'start',to_char(fee_start,'YYYY-MM'),'end',to_char(fee_end,'YYYY-MM'),'gross',fee_gross) end,$new$);
 part:=$old$'revision',coalesce($old$;
 if strpos(def,part)=0 or strpos(def,$old$'stamp',b.stamp,$old$)=0 then raise exception 'payroll snapshot changed'; end if;
 def:=replace(def,part,$new$'notices',coalesce((select jsonb_agg(to_jsonb(n)-'organization_id'-'created_ids' order by period desc)
    from finance.payroll_notices n where n.organization_id=p_org and n.period>=first_day and n.period<last_day),'[]'),
  'revision',coalesce($new$);
 def:=replace(def,$old$'stamp',b.stamp,$old$,$new$'settlement',(select to_jsonb(s)-'organization_id'-'bank_id'-'source_stamp' from finance.payroll_settlements s
       where s.organization_id=p_org and s.bank_id=b.id),'stamp',b.stamp,$new$);
 execute replace(def,'산재보험|4대보험|퇴직','산재보험|4대보험|사회보험|통합징수|퇴직');

 def:=pg_get_functiondef('finance.budget_effective_entries(uuid)'::regprocedure);
 part:='r.budget_id,r.budget_month,s.amount,';
 if strpos(def,part)=0 then raise exception 'budget source changed'; end if;
 def:=replace(def,part,'r.budget_id,r.budget_month,coalesce(payroll.expense,s.amount),');
 part:=$old$from sources s join finance.expense_resolutions r on r.organization_id=p_org and r.id=s.source_id
 where s.source_kind='RESOLUTION' and s.source_state<>'CANCELLED'
   and r.budget_id is not null$old$;
 if strpos(def,part)=0 then raise exception 'direct resolution branch changed'; end if;
 execute replace(def,part,replace(part,' where s.source_kind=',$new$ left join finance.payroll_settlements payroll on payroll.organization_id=p_org and payroll.bank_id=r.bank_transaction_id
   and payroll.checked and payroll.cash=s.amount and payroll.cash=r.total_payment_amount
 where s.source_kind=$new$));

 def:=pg_get_functiondef('finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[])'::regprocedure);
 if strpos(def,'e.amount=d.amount')=0 or strpos(def,'paid.amount=d.amount')=0 or strpos(def,'then d.amount else 0 end as additional')=0
   then raise exception 'budget preview changed'; end if;
 def:=replace(def,'then d.amount else 0 end as additional','then finance.payroll_resolution_amount(p_org,d.id,d.amount) else 0 end as additional');
 def:=replace(def,'e.amount=d.amount','e.amount=finance.payroll_resolution_amount(p_org,d.id,d.amount)');
 execute replace(def,'paid.amount=d.amount','paid.amount=finance.payroll_resolution_amount(p_org,d.id,d.amount)');

 def:=pg_get_functiondef('finance.guard_annual_resolution_budget()'::regprocedure);
 part:='e.amount=new.total_payment_amount';
 if strpos(def,part)=0 then raise exception 'annual guard changed'; end if;
 execute replace(def,part,'e.amount=finance.payroll_resolution_amount(new.organization_id,new.id,new.total_payment_amount)');

 def:=pg_get_functiondef('finance.expense_voucher_check(finance.expense_resolutions)'::regprocedure);
 part:='if not exists(select 1 from finance.account_subjects a where a.organization_id=r.organization_id';
 if strpos(def,part)=0 then raise exception 'voucher readiness changed'; end if;
 execute replace(def,part,$new$if exists(select from finance.payroll_settlements s where s.organization_id=r.organization_id and s.bank_id=item.id) then
      if count_links<>1 or not exists(select from finance.payroll_settlements s where s.organization_id=r.organization_id
       and s.bank_id=item.id and s.checked and s.cash=r.total_payment_amount and s.source_stamp=finance.payroll_stamp(item)
       and finance.payroll_debit(r.organization_id,r.budget_id,s.kind) is not null
       and (item.confirmed_account_subject_id is null or item.confirmed_account_subject_id=finance.payroll_debit(r.organization_id,r.budget_id,s.kind))
       and (s.personal+s.tax+s.other=0 or finance.payroll_liability(r.organization_id) is not null))
      then return '급여 정산 근거 확인 필요'; end if;
    elsif not exists(select 1 from finance.account_subjects a where a.organization_id=r.organization_id$new$);

 def:=pg_get_functiondef('finance.auto_finalize_bank_expense_vouchers(uuid,text,uuid)'::regprocedure);
 if strpos(def,'debit_subject uuid;')=0 or strpos(def,'ready:=verified and input_vat')=0 then raise exception 'automatic voucher changed'; end if;
 def:=replace(def,'debit_subject uuid;','debit_subject uuid; split finance.payroll_settlements; liability uuid;');
 def:=replace(def,'ready:=verified and input_vat',$new$select * into split from finance.payroll_settlements where organization_id=p_org and bank_id=bank.id;
    if found then
      debit_subject:=finance.payroll_debit(p_org,resolution.budget_id,split.kind);
      liability:=finance.payroll_liability(p_org);
      if not split.checked or linked_count<>1 or split.cash<>amount_value or split.source_stamp<>finance.payroll_stamp(bank)
       or coalesce(input_vat,0)<>0 or debit_subject is null or (split.personal+split.tax+split.other>0 and liability is null)
       or (bank.confirmed_account_subject_id is not null and bank.confirmed_account_subject_id<>debit_subject)
       then raise exception '급여 정산 원본과 계정 확인이 필요합니다.'; end if;
    end if;
    ready:=verified and input_vat$new$);
 part:='if not exists(select 1 from finance.voucher_lines where voucher_id=target_voucher_id) then';
 if strpos(def,part)=0 then raise exception 'voucher lines changed'; end if;
 replacement:=$new$if split.bank_id is not null then
      insert into finance.voucher_lines(voucher_id,account_subject_id,description,debit_amount,credit_amount,sort_order)
       select target_voucher_id,x.account,x.note,x.dr,x.cr,x.pos from (values
        (debit_subject,case when split.kind='salary' then '세전 급여' else '조합 부담 보험료' end,split.expense,0::bigint,1),
        (liability,'예수금 · 사회보험',case when split.kind='insurance' then split.personal else 0 end,
         case when split.kind='salary' then split.personal else 0 end,2),
        (liability,'예수금 · 세금',0,split.tax,3),
        (liability,'예수금 · 기타',0,split.other,4),
        (credit_subject,'연결 통장 출금',0,split.cash,5)
       ) x(account,note,dr,cr,pos) where x.dr+x.cr>0;
    elsif not exists(select 1 from finance.voucher_lines where voucher_id=target_voucher_id) then$new$;
 execute replace(def,part,replacement);
end $migration$;

notify pgrst,'reload schema';
