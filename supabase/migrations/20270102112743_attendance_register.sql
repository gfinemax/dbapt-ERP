-- Personal attendance. No permission inherited from finance or approval roles.
create table finance.attendance_log (
  seq bigint generated always as identity primary key,
  organization_id uuid not null, person uuid not null, actor uuid not null,
  day date not null, op text not null check(op in
    ('in','field','office','pause','resume','out','correct','leave','cancel','plan','flex','grant','lock','unlock')),
  detail jsonb not null check(jsonb_typeof(detail)='object' and pg_column_size(detail)<3000),
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(organization_id,person) references finance.payroll_people(organization_id,id)
);
create index attendance_revision on finance.attendance_log(organization_id,person,actor,seq);
create index attendance_days on finance.attendance_log(organization_id,person,actor,day);
alter table finance.attendance_log enable row level security;
revoke all on finance.attendance_log from public,anon,authenticated,service_role;
grant select,insert on finance.attendance_log to service_role;
revoke all on sequence finance.attendance_log_seq_seq from public,anon,authenticated;
grant usage on sequence finance.attendance_log_seq_seq to service_role;

-- The server derives p_actor from the ERP login. Require both the employee and
-- the original login on reads, including after a payroll account reassignment.
create function finance.attendance_read(p_org uuid,p_actor uuid,p_year int,p_scope text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare who finance.payroll_people; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  select p.* into who from finance.payroll_people p join finance.reimbursement_members m
    on m.organization_id=p.organization_id and m.user_id=p.member_id
    where p.organization_id=p_org and p.member_id=p_actor and m.active and p.active;
  if not found then return null; end if;
  if p_scope not in ('year','widget','outings','pay') or p_year not between 2000 and 2099 then raise exception '조회 범위를 확인하세요.'; end if;
  return jsonb_build_object(
   'me',who.id,'name',who.name,'now',now(),
   'start',case when p_org='9641e5ba-4640-4db1-bf18-23aa7acadf83' and who.name='장현제' then '10:00' else '09:00' end,
   'version',coalesce((select max(seq) from finance.attendance_log where organization_id=p_org and person=who.id and actor=p_actor),0),
   'events',coalesce((select jsonb_agg(jsonb_build_object('seq',l.seq,'op',l.op,'day',l.day,'at',l.recorded_at,'detail',l.detail) order by l.seq)
     from finance.attendance_log l where l.organization_id=p_org and l.person=who.id and l.actor=p_actor and
     case
       when p_scope='outings' then l.op='field' and l.day between make_date(p_year,1,1) and make_date(p_year,12,31)
       when p_scope='pay' then l.op in ('lock','unlock') and l.day between make_date(p_year,1,1) and make_date(p_year,12,31)
       when p_scope='widget' then l.day between today-31 and today or l.op='plan'
       else l.day between make_date(p_year,1,1) and make_date(p_year,12,31) or (l.op='plan' and l.day<=make_date(p_year,12,31))
     end),'[]'::jsonb));
end $$;

-- Compare-and-append inside a transaction so two devices cannot both punch in.
create function finance.attendance_append(p_org uuid,p_actor uuid,p_version bigint,p_rows jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare who uuid; rev bigint; r jsonb; workday date; action text; stamp timestamptz; closed boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,7489));
  select p.id into who from finance.payroll_people p join finance.reimbursement_members m
    on m.organization_id=p.organization_id and m.user_id=p.member_id
    where p.organization_id=p_org and p.member_id=p_actor and m.active and p.active;
  if who is null then raise exception '사원 계정 연결을 확인하세요.'; end if;
  select coalesce(max(seq),0) into rev from finance.attendance_log where organization_id=p_org and person=who and actor=p_actor;
  if rev is distinct from p_version then raise exception '내 기록이 바뀌었습니다. 새로고침 후 확인하세요.'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 31 then raise exception '저장 대상을 확인하세요.'; end if;
  stamp:=clock_timestamp();
  for r in select value from jsonb_array_elements(p_rows) loop
    workday:=(r->>'day')::date; action:=r->>'op';
    if action in ('in','field','office','pause','resume','out') and workday<>(stamp at time zone 'Asia/Seoul')::date
      then raise exception '날짜가 바뀌었습니다. 새로고침하세요.'; end if;
    select op='lock' into closed from finance.attendance_log where organization_id=p_org and person=who and actor=p_actor
      and op in ('lock','unlock') and day=date_trunc('month',workday)::date order by seq desc limit 1;
    if coalesce(closed,false)<>(action='unlock') then raise exception '마감 상태를 다시 확인하세요.'; end if;
    insert into finance.attendance_log(organization_id,person,actor,day,op,detail,recorded_at)
      values(p_org,who,p_actor,workday,action,r->'detail',stamp) returning seq into rev;
  end loop;
  return rev;
end $$;
revoke all on function finance.attendance_read(uuid,uuid,int,text),
 finance.attendance_append(uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function finance.attendance_read(uuid,uuid,int,text),
 finance.attendance_append(uuid,uuid,bigint,jsonb) to service_role;
notify pgrst, 'reload schema';
