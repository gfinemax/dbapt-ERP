-- Audit the reason together with the existing atomic rejection, without resetting any bank data.
create function finance.log_expense_review() returns trigger language plpgsql security invoker set search_path='' as $$
declare
  step_no integer; who uuid; label text; message text; category text; last_event finance.expense_review_events;
begin
  select * into last_event from finance.expense_review_events e where e.organization_id=old.organization_id and e.resolution_id=old.id order by revision desc limit 1;
  if last_event.stage in ('소명 요청','소명 제출','환수 대기','일부 환수','환수 완료') then
    raise exception '소명 또는 환수 처리 중인 결의서는 변경할 수 없습니다.';
  end if;
  if last_event.stage in ('보완 요청','정정 요청','재상신 가능') and (tg_op='DELETE' or new.deleted_at is not null) then
    raise exception '보완 중인 원본은 삭제할 수 없습니다.';
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.approval_status='반려' and old.approval_status='승인대기' and
    (old.expense_kind='BANK_POST_APPROVAL' or old.resolution_data->>'expenseBurdenType' in ('CORPORATE_CARD','ORGANIZATION_PAID')
       and old.resolution_data->>'expenseTiming'='REIMBURSEMENT') then
    message:=btrim(new.resolution_data->>'rejectionReason');
    category:=case when message like '[부적정 검토]%' then '소명 요청' when message like '[정정 요청]%' then '정정 요청' else '보완 요청' end;
    select ord into step_no from jsonb_array_elements(old.resolution_data->'approvalLine') with ordinality x(step,ord)
      where step->>'status'='결재대기' limit 1;
    select (s->>'approver_user_id')::uuid into who from finance.expense_authorization_bindings b
      cross join lateral jsonb_array_elements(b.steps) s where b.organization_id=old.organization_id and b.resolution_id=old.id
      and (s->>'order')::int=step_no;
  elsif new.approval_status='승인대기' and old.approval_status in ('반려','작성중')
      and last_event.stage in ('보완 요청','정정 요청','재상신 가능') then
    select b.author_user_id into who from finance.expense_authorization_bindings b where b.organization_id=old.organization_id and b.resolution_id=old.id;
    category:='재상신'; message:='결재선에 재상신';
  else return new;
  end if;
  select m.display_name into strict label from finance.reimbursement_members m where m.organization_id=old.organization_id and m.user_id=who;
  insert into finance.expense_review_events(organization_id,resolution_id,revision,stage,note,actor_id,actor_name)
    values(old.organization_id,old.id,coalesce(last_event.revision,0)+1,category,message,who,label);
  return new;
end $$;
create trigger expense_review_history before update or delete on finance.expense_resolutions
  for each row execute function finance.log_expense_review();

create function finance.advance_expense_review(p_org uuid,p_actor uuid,p_id text,p_revision integer,p_action text,p_note text,
 p_target numeric default null,p_voucher uuid default null)
returns text language plpgsql security invoker set search_path='' as $$
declare
  r finance.expense_resolutions; actor finance.reimbursement_members; previous finance.expense_review_events;
  writer uuid; final_actor uuid; amount numeric:=0; goal numeric; received numeric; incoming uuid; next_step text;
begin
  actor:=finance.workflow_actor(p_org,p_actor);
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select * into strict r from finance.expense_resolutions where organization_id=p_org and id=p_id and deleted_at is null for update;
  select * into previous from finance.expense_review_events where organization_id=p_org and resolution_id=p_id order by revision desc limit 1;
  if coalesce(previous.revision,0) is distinct from p_revision or r.approval_status not in ('반려','승인완료') or nullif(btrim(p_note),'') is null then
    raise exception '상태와 사유를 다시 확인하세요.';
  end if;
  select author_user_id, (select (s->>'approver_user_id')::uuid from jsonb_array_elements(steps) s order by (s->>'order')::int desc limit 1) into strict writer,final_actor
    from finance.expense_authorization_bindings where organization_id=p_org and resolution_id=p_id;
  if p_action='소명 요청' and r.approval_status='승인완료' and (previous.stage is null or previous.stage in ('재상신','정상 인정'))
     and p_actor=final_actor and p_actor<>writer and exists(select from finance.expense_payment_facts(p_org) where id=p_id) then
    next_step:=p_action;
  elsif p_action='소명 제출' and previous.stage='소명 요청' and writer=p_actor then next_step:=p_action;
  elsif p_action in ('재상신 가능','소명 요청','환수 대기') and previous.stage='소명 제출'
     and p_actor=final_actor and p_actor<>writer then
    if p_action='환수 대기' then
      if p_target is null or p_target<=0 or p_target>r.total_payment_amount or trunc(p_target)<>p_target or r.budget_id is null
        or exists(select from finance.budget_source_assignments where organization_id=p_org and source_kind='RESOLUTION' and source_id=r.id)
        or not exists(select from finance.expense_payment_facts(p_org) f where f.id=r.id and f.issue is null and f.paid_at is not null)
        then raise exception '지출 원본, 단일 예산 및 환수액 확인이 필요합니다.'; end if;
      goal:=p_target;
    end if;
    next_step:=case when p_action='재상신 가능' and r.approval_status='승인완료' then '정상 인정' else p_action end;
  elsif p_action='입금 연결' and previous.stage in ('환수 대기','일부 환수')
    and actor.permissions && array['ACCOUNTING','ADMIN'] and p_actor<>writer then
    if finance.expense_vat_locked(r) then raise exception '마감된 기간은 회계 정정이 필요합니다.'; end if;
    goal:=previous.target;
    select coalesce(sum(recovered),0) into received from finance.expense_review_events where organization_id=p_org and resolution_id=p_id;
    select t.id,t.deposit_amount into strict incoming,amount
      from finance.vouchers v join finance.bank_transactions t on t.id=v.bank_transaction_id and t.organization_id=p_org
      where v.organization_id=p_org and v.id=p_voucher and v.approval_status='승인완료' and v.deleted_at is null
        and t.deleted_at is null and t.deposit_amount>0 and coalesce(t.withdrawal_amount,0)=0
        and (t.transacted_at at time zone 'Asia/Seoul')::date>=r.actual_expense_date
        and not exists(select from finance.reimbursement_periods p where p.organization_id=p_org and p.status='CLOSED'
          and p.month=date_trunc('month',t.transacted_at at time zone 'Asia/Seoul')::date)
        and not exists(select from finance.vat_filed_months p where p.organization_id=p_org
          and p.month=date_trunc('month',t.transacted_at at time zone 'Asia/Seoul')::date)
        and (v.expense_resolution_id is null or v.expense_resolution_id=r.id)
        and not exists(select from finance.expense_review_events e where e.deposit_id=t.id or e.voucher_id=v.id)
        and (select sum(debit_amount)=t.deposit_amount and sum(credit_amount)=t.deposit_amount
             from finance.voucher_lines l where l.voucher_id=v.id)
      for update of t,v;
    if received+amount>goal or not exists(select from finance.expense_payment_facts(p_org) f
      where f.id=r.id and f.issue is null and f.returned=received and f.paid_at is not null)
      then raise exception '입금 원본 및 환수 잔액을 확인하세요.'; end if;
    next_step:=case when received+amount=goal then '환수 완료' else '일부 환수' end;
  else raise exception '처리 권한 또는 단계가 올바르지 않습니다.';
  end if;
  insert into finance.expense_review_events(organization_id,resolution_id,revision,stage,note,actor_id,actor_name,target,deposit_id,voucher_id,recovered)
    values(p_org,p_id,p_revision+1,next_step,btrim(p_note),p_actor,actor.display_name,goal,incoming,
      case when incoming is not null then p_voucher end,amount);
  return next_step;
end $$;

create function finance.expense_review_checks(p_org uuid,p_ids text[])
returns table(id text,category text,reason text,paid boolean)
language sql stable security invoker set search_path='' as $$
 with settings as (select * from finance.expense_review_settings where organization_id=p_org order by revision desc limit 1),
 facts as materialized(select * from finance.expense_payment_facts(p_org)),
 capacity as (select e.budget_id,sum(e.amount) committed from finance.annual_budget_entries(p_org) e group by e.budget_id),
 checks as materialized (
   select r.id, f.paid_at is not null and f.issue is null paid,
     case when f.issue is not null then f.issue
       when r.total_payment_amount<=0 then '금액 확인'
       when r.budget_id is null or b.mapping_status is distinct from 'CONFIRMED' or b.fiscal_year is distinct from extract(year from r.budget_month)
         or c.committed is null then '예산 연결 확인'
       when c.committed>b.approved_amount+approval.budget_adjustment_net(b.id,null) then '예산 초과'
       when r.direct_expense_decision='REQUIRED' and r.approval_document_id is null then '선행 기안 필요'
       when r.expense_kind='BANK_POST_APPROVAL' and f.id is null then '기지출 원본 확인'
       when r.evidence_status in ('NONE','DEFICIENT') then '증빙 보완 필요'
       when r.total_payment_amount>(select batch_limit from settings) then '건별 한도 초과'
       when r.expense_kind='BANK_POST_APPROVAL' then nullif(finance.expense_voucher_check(r),'확인완료')
       when f.id is not null then '카드·기지출 개별 검토'
       when r.expense_timing is distinct from 'ADVANCE' or r.approval_document_id is null then '지출 근거 개별 검토'
       when not exists(select from finance.expense_resolution_evidence e where e.resolution_id=r.id) then '증빙 확인 필요'
     end reason
   from finance.expense_resolutions r left join facts f on f.id=r.id
   left join approval.budgets b on b.organization_id=p_org and b.id=r.budget_id
   left join capacity c on c.budget_id=b.id
   where r.organization_id=p_org and r.id=any(p_ids) and r.deleted_at is null and r.approval_status='승인대기'
 )
 select x.id,case when x.reason is null then '정상 거래'
   when x.reason ~ '중복|불일치|예산 초과|선행 기안' then '소명 필요' else '주의 필요' end,x.reason,x.paid from checks x
$$;

-- Revalidate in the transaction after obtaining the same locks as the original batch.
do $patch$
declare body text:=pg_get_functiondef('finance.legacy_expense_approval_batch(uuid,uuid,jsonb,text)'::regprocedure);
begin
  body:=replace(body,'for item in select value from jsonb_array_elements(p_items)',$guard$
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  if exists(
    with requested as (select i->>'id' id from jsonb_array_elements(p_items) i
      where not exists(select from finance.expense_authorization_operations a where a.organization_id=p_org and a.operation_key=p_key||':'||(i->>'id')))
    select from requested x left join finance.expense_review_checks(p_org,array(select id from requested)) c on c.id=x.id
      where c.category is distinct from '정상 거래'
  ) then raise exception '정상 거래만 일괄 결재할 수 있습니다. 목록을 다시 확인해 주세요.'; end if;
  for item in select value from jsonb_array_elements(p_items)$guard$);
  if position('finance.expense_review_checks' in body)=0 then raise exception 'Missing batch entry'; end if;
  execute body;
end $patch$;
revoke all on function finance.expense_review_checks(uuid,text[]),finance.advance_expense_review(uuid,uuid,text,integer,text,text,numeric,uuid),finance.log_expense_review() from public,anon,authenticated;
grant execute on function finance.expense_review_checks(uuid,text[]),finance.advance_expense_review(uuid,uuid,text,integer,text,text,numeric,uuid),finance.log_expense_review() to service_role;
create function finance.expense_review_report(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with facts as materialized(select * from finance.expense_payment_facts(p_org)),
 entries as materialized(select * from finance.annual_budget_entries(p_org)),
 docs as (
   select r.id,r.resolution_no as number,r.subject,r.approval_status as status,r.total_payment_amount as amount,
     r.voucher_status as voucher,r.author_label as author,r.actual_expense_date as day,f.issue,f.returned,
     b.author_user_id as writer,
     (select s->>'approver_user_id' from jsonb_array_elements(b.steps) s order by (s->>'order')::int desc limit 1) as reviewer,
     exists(select from entries e where e.source_kind='RESOLUTION' and e.source_id=r.id) as assigned,
     (select jsonb_agg(jsonb_build_object('stage',x.stage,'note',x.note,'name',x.actor_name,'at',x.recorded_at,'revision',x.revision,
       'target',x.target,'amount',x.recovered,'voucher',x.voucher_id,'bank',x.deposit_id) order by x.revision)
      from finance.expense_review_events x where x.organization_id=p_org and x.resolution_id=r.id) events
   from facts f join finance.expense_resolutions r on r.id=f.id and r.organization_id=p_org
   left join finance.expense_authorization_bindings b on b.organization_id=p_org and b.resolution_id=r.id
 ), budgets as (
   select b.budget_item as name,b.fiscal_year as year,b.approved_amount+approval.budget_adjustment_net(b.id,null) as allocation,
     coalesce(sum(e.amount) filter(where e.state='USED'),0) as used,
     coalesce(sum(e.amount) filter(where e.state='PENDING' and e.source_kind in ('RESOLUTION','BANK') and e.paid_at is not null),0) as paid,
     sum(e.amount) as committed
   from entries e join approval.budgets b on b.id=e.budget_id and b.organization_id=p_org group by b.id
 )
 select jsonb_build_object('docs',coalesce((select jsonb_agg(to_jsonb(d) order by d.day,d.number) from docs d),'[]'),
   'budgets',coalesce((select jsonb_agg(to_jsonb(b) order by b.year desc,b.name) from budgets b),'[]'),
   'deposits',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'number',v.voucher_no,'day',(t.transacted_at at time zone 'Asia/Seoul')::date,
     'amount',t.deposit_amount,'title',coalesce(t.counterparty,t.description)) order by t.transacted_at desc)
     from finance.vouchers v join finance.bank_transactions t on t.id=v.bank_transaction_id and t.organization_id=p_org
     where v.organization_id=p_org and v.deleted_at is null and v.approval_status='승인완료' and t.deleted_at is null
       and t.deposit_amount>0 and coalesce(t.withdrawal_amount,0)=0
       and exists(select from finance.expense_review_events e where e.organization_id=p_org and e.stage in ('환수 대기','일부 환수')
         and not exists(select from finance.expense_review_events x where x.organization_id=p_org and x.resolution_id=e.resolution_id and x.revision>e.revision))
       and not exists(select from finance.expense_review_events e where e.deposit_id=t.id or e.voucher_id=v.id)),'[]'),
   'unlinked',coalesce((select jsonb_agg(to_jsonb(t) order by t.paid_at) from finance.expense_unlinked_payments(p_org) t),'[]'))
$$;
revoke all on function finance.expense_review_report(uuid) from public,anon,authenticated;
grant execute on function finance.expense_review_report(uuid) to service_role;
notify pgrst,'reload schema';
