-- Preserve the audited document correction command but keep material changes out of it.
do $patch$
declare body text:=pg_get_functiondef('finance.correct_approved_expense_resolution(uuid,uuid,text,integer,text,jsonb,text)'::regprocedure);
begin
  if position('blocked := finance.expense_correction_account_block(source);' in body)=0 then
    raise exception 'Expected account correction check is missing';
  end if;
  body:=replace(body,'blocked := finance.expense_correction_account_block(source);',$guard$
    if finance.expense_vat_locked(source) then raise exception '마감·신고 기간입니다. 정정전표를 검토해 주세요.'; end if;
    if source.budget_id::text is distinct from p_patch#>>'{classification,budgetId}'
      or source.expense_detail_id::text is distinct from p_patch#>>'{classification,detailId}' then
      raise exception '예산항목 변경은 정정결의를 작성해 주세요.';
    end if;
    blocked := finance.expense_correction_account_block(source);$guard$);
  execute body;
end $patch$;

-- Corrections apply to an individual posted voucher, never all bank movements in a batch.
create function finance.correct_expense_voucher_memo(p_org uuid,p_actor uuid,p_id text,p_voucher uuid,
  p_updated timestamptz,p_memo text,p_reason text) returns void
language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members:=finance.workflow_actor(p_org,p_actor);
  r finance.expense_resolutions;
  v finance.vouchers;
  previous text:=current_setting('finance.accounting_voucher',true);
begin
  if not member.permissions && array['ADMIN','ACCOUNTING'] then raise exception '회계 권한이 필요합니다.'; end if;
  p_memo:=btrim(coalesce(p_memo,''));
  p_reason:=btrim(coalesce(p_reason,''));
  if length(p_memo) not between 1 and 500 or length(p_reason) not between 2 and 500 then
    raise exception '전표 적요와 정정 사유를 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  select * into strict r from finance.expense_resolutions where organization_id=p_org and id=p_id and deleted_at is null for update;
  if r.approval_status is distinct from '승인완료' or r.payment_status is distinct from '지급완료'
    or r.voucher_status is distinct from '전표확정' or finance.accounting_resolution_managed(p_org,p_id)
    or finance.expense_vat_locked(r) then raise exception '마감·신고·통합회계 여부를 확인해 주세요.'; end if;
  select * into strict v from finance.vouchers where organization_id=p_org and id=p_voucher
    and expense_resolution_id=p_id and deleted_at is null and approval_status='승인완료' for update;
  if v.updated_at is distinct from p_updated or v.memo is not distinct from p_memo then
    raise exception '이미 변경됐거나 변경 내용이 없습니다. 다시 조회해 주세요.'; end if;
  perform set_config('finance.accounting_voucher',v.id::text,true);
  update finance.vouchers set memo=p_memo,updated_at=clock_timestamp() where organization_id=p_org and id=v.id;
  update finance.workflow_voucher_controls set lock_version=lock_version+1,updated_by=p_actor,updated_at=clock_timestamp()
    where organization_id=p_org and voucher_id=v.id;
  perform set_config('finance.accounting_voucher',coalesce(previous,''),true);
  insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_id,actor_label,before_data,after_data)
    values(p_id,'VOUCHER_MEMO_CORRECTED',p_actor,member.display_name,
      jsonb_build_object('voucher',v.voucher_no,'memo',v.memo),
      jsonb_build_object('voucher',v.voucher_no,'memo',p_memo,'reason',p_reason));
end $$;
revoke all on function finance.correct_expense_voucher_memo(uuid,uuid,text,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function finance.correct_expense_voucher_memo(uuid,uuid,text,uuid,timestamptz,text,text) to service_role;

create index if not exists expense_memo_audit_idx on finance.expense_workflow_audit_logs(resolution_id,created_at desc)
  where action='VOUCHER_MEMO_CORRECTED';

do $patch$
declare body text:=pg_get_functiondef('finance.expense_voucher_queue(uuid,uuid,text[])'::regprocedure);
begin
  if position('''revision'',coalesce' in body)=0 then raise exception 'Expected queue projection is missing'; end if;
  execute replace(body,'''revision'',coalesce',$field$'memoChanges',(select count(*) from finance.expense_workflow_audit_logs l
      where l.resolution_id=r.id and l.action='VOUCHER_MEMO_CORRECTED'),'revision',coalesce$field$);
end $patch$;
notify pgrst,'reload schema';
