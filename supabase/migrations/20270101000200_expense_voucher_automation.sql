create or replace function finance.expense_vat_status(r finance.expense_resolutions) returns text
language plpgsql stable security invoker set search_path='' as $$
declare substitute boolean:=false; t finance.bank_transactions; deduction numeric; linked numeric:=0; proof_total numeric; proof_vat numeric;
begin
  if finance.expense_vat_locked(r) then return '마감·신고 확인 필요'; end if;
  if not exists(select 1 from finance.expense_resolution_evidence e where e.resolution_id=r.id) then
    -- This exception is opt-in and may never grant an input VAT deduction.
    substitute:=coalesce(r.expense_kind='BANK_POST_APPROVAL'
      and r.resolution_data->>'vat'='0'
      and nullif(btrim(r.resolution_data->>'missingEvidenceReason'),'') is not null
      and nullif(btrim(r.resolution_data->>'postApprovalReason'),'') is not null
      and (select allow_bank_substitute from finance.expense_route_settings
        where organization_id=r.organization_id order by revision desc limit 1),false);
    if not substitute then return '증빙 미첨부'; end if;
  end if;
  if (r.resolution_data->>'supplyAmount')::numeric+(r.resolution_data->>'vat')::numeric
    is distinct from r.total_payment_amount then return '공급가액 합계 불일치'; end if;
  if not substitute and not (r.resolution_data ? 'vatReviewedAt') then
    select sum(case when e.ocr_data->>'totalAmount' ~ '^[0-9]+$' then (e.ocr_data->>'totalAmount')::numeric end),
      sum(case when e.ocr_data->>'vatAmount' ~ '^[0-9]+$' then (e.ocr_data->>'vatAmount')::numeric end)
      into proof_total,proof_vat from finance.expense_resolution_evidence e where e.resolution_id=r.id;
    if proof_total is distinct from r.total_payment_amount or proof_vat is distinct from (r.resolution_data->>'vat')::numeric
      then return '증빙 금액 대조 필요'; end if;
  end if;
  for t in select b.* from finance.bank_transactions b where b.organization_id=r.organization_id and b.deleted_at is null
    and b.id in (select finance.vat_bank_ids(r)) loop
    if t.withdrawal_amount is null or t.withdrawal_amount<=0 or coalesce(t.deposit_amount,0)<>0
      then return '출금 원본 확인 필요'; end if;
    linked:=linked+t.withdrawal_amount;
    deduction:=finance.expense_input_vat(r.resolution_data,t.id,t.withdrawal_amount);
    if deduction is null or (substitute and deduction<>0) then return '부가세 구분 확인 필요'; end if;
    if deduction>0 and finance.input_vat_subject(r.organization_id) is null then return '부가세대급금 계정 필요'; end if;
  end loop;
  if linked<>r.total_payment_amount then return '출금액 불일치'; end if;
  return '확인완료';
exception when data_exception then return '금액 확인 필요';
end
$$;

-- Shared, read-only preflight for the approval and accounting screens.
create function finance.expense_voucher_check(r finance.expense_resolutions)
returns text language plpgsql stable security invoker set search_path='' as $$
declare
  item finance.bank_transactions;
  vat_status text;
  count_links integer;
begin
  if finance.accounting_resolution_managed(r.organization_id,r.id) then return '통합 전표관리'; end if;
  if finance.expense_vat_locked(r) then return '마감·신고 확인 필요'; end if;
  if r.resolution_data#>>'{approvalLine,-1,role}' is distinct from '최종결재'
    or (r.approval_status='승인완료' and r.resolution_data#>>'{approvalLine,-1,status}' is distinct from '승인완료')
    then return '최종결재 이력 확인 필요'; end if;
  if r.voucher_status='전표취소' then return '취소 전표 확인 필요'; end if;
  select count(*) into count_links from finance.vat_bank_ids(r);
  if count_links=0 or count_links<>(select count(*) from finance.bank_transactions b
    where b.organization_id=r.organization_id and b.deleted_at is null and b.id in (select finance.vat_bank_ids(r)))
    then return '출금 원본 연결 필요'; end if;
  if r.expense_kind not in ('GENERAL','BANK_POST_APPROVAL') then return '지급 유형별 전표 검토'; end if;
  if r.expense_kind='GENERAL' and (r.actual_paid_amount is distinct from r.total_payment_amount
      or r.resolution_data->>'expenseTiming' is distinct from 'ADVANCE'
      or r.resolution_data->>'executionMethod' is distinct from 'VENDOR_DIRECT')
    then return '지급 내역 검토'; end if;
  if exists(select 1 from finance.vouchers v where v.organization_id=r.organization_id and v.deleted_at is null
    and (v.expense_resolution_id=r.id or v.bank_transaction_id in (select finance.vat_bank_ids(r)))
    and (v.expense_resolution_id is distinct from r.id or v.bank_transaction_id is null
      or v.bank_transaction_id not in (select finance.vat_bank_ids(r))
      or v.voucher_no not like '지출-%-AUTO-%' or v.approval_status not in ('승인완료','승인대기')))
    then return '기존 전표 대조 필요'; end if;
  if exists(select 1 from finance.expense_resolution_bank_transactions l
      join finance.expense_resolutions other on other.id=l.resolution_id and other.organization_id=r.organization_id
      where other.id<>r.id and other.deleted_at is null and l.bank_transaction_id in (select finance.vat_bank_ids(r)))
    then return '출금 중복 연결 확인 필요'; end if;
  vat_status:=finance.expense_vat_status(r);
  if vat_status is distinct from '확인완료' then return coalesce(vat_status,'부가세 확인 필요'); end if;
  for item in select b.* from finance.bank_transactions b where b.organization_id=r.organization_id
    and b.deleted_at is null and b.id in (select finance.vat_bank_ids(r))
  loop
    if not exists(select 1 from finance.account_subjects a where a.organization_id=r.organization_id
      and a.id=item.confirmed_account_subject_id and a.is_active)
      and not (item.confirmed_account_subject_id is null and count_links=1 and exists(
        select 1 from finance.expense_auto_debit(r.organization_id,r.id) where subject_id is not null))
      then return '차변 계정 확인 필요'; end if;
    if (select count(*) from finance.bank_account_subject_links l join finance.account_subjects a on a.id=l.account_subject_id
      where l.organization_id=r.organization_id and l.bank_account_id=item.bank_account_id
        and a.organization_id=r.organization_id and a.is_active)<>1 then return '출금계좌 대변 확인 필요'; end if;
  end loop;
  return '확인완료';
exception when data_exception then return '원본 자료 확인 필요';
end $$;

create or replace function finance.expense_vat_preview(p_org uuid,p_id text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('status',finance.expense_vat_status(r),'posting',finance.expense_voucher_check(r),
    'name',a.subject_name,'budget',a.budget_name,'detail',a.detail_name)
  from finance.expense_resolutions r left join finance.expense_auto_debit(p_org,p_id) a on true
  where r.id=p_id and r.organization_id=p_org and r.deleted_at is null
$$;

-- Extend the existing locked, audited one-voucher-per-withdrawal path to verified vendor preapprovals.
do $patch$
declare body text:=pg_get_functiondef('finance.auto_finalize_bank_expense_vouchers(uuid,text,uuid)'::regprocedure);
begin
  if position($guard$resolution.expense_kind<>'BANK_POST_APPROVAL'$guard$ in body)=0 then
    raise exception 'Expected bank voucher guard is missing'; end if;
  body:=replace(body,$guard$resolution.expense_kind<>'BANK_POST_APPROVAL'$guard$,
    $guard$(resolution.expense_kind is distinct from 'BANK_POST_APPROVAL' and
      (resolution.expense_kind is distinct from 'GENERAL' or finance.expense_voucher_check(resolution) is distinct from '확인완료'))$guard$);
  body:=replace(body,$guard$verified:=finance.expense_vat_status(resolution)='확인완료';$guard$,
    $guard$verified:=finance.expense_voucher_check(resolution)='확인완료';$guard$);
  if position('verified:=finance.expense_voucher_check' in body)=0 then raise exception 'Missing preflight'; end if;
  execute body;
end $patch$;

create or replace function finance.trigger_auto_finalize_bank_expense_vouchers()
returns trigger language plpgsql security invoker set search_path='' as $$
declare readiness text;
begin
  if new.approval_status='승인완료' and new.payment_status='지급완료'
    and new.expense_kind in ('GENERAL','BANK_POST_APPROVAL')
    and new.voucher_status is null and new.voucher_no is null
    and (old.approval_status,old.payment_status) is distinct from (new.approval_status,new.payment_status)
    and not finance.accounting_resolution_managed(new.organization_id,new.id) then
    readiness:=finance.expense_voucher_check(new);
    if readiness='확인완료' or (new.expense_kind='BANK_POST_APPROVAL' and readiness in
      ('증빙 미첨부','증빙 금액 대조 필요','차변 계정 확인 필요','출금계좌 대변 확인 필요','부가세 구분 확인 필요',
       '부가세대급금 계정 필요','공급가액 합계 불일치','금액 확인 필요')) then
      perform finance.auto_finalize_bank_expense_vouchers(new.organization_id,new.id,null);
    else
      insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,after_data)
        values(new.id,'AUTO_VOUCHER_REVIEW','회계 시스템',jsonb_build_object('reason',readiness));
    end if;
  end if;
  return new;
end $$;

-- One set-based read, no per-row client round trips. Do not change historic vouchers here.
create function finance.expense_voucher_queue(p_org uuid,p_actor uuid,p_ids text[] default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare member finance.reimbursement_members:=finance.workflow_actor(p_org,p_actor);
begin
  if not member.permissions && array['ADMIN','ACCOUNTING'] then raise exception '회계 권한이 필요합니다.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'resolutionNo',r.resolution_no,'subject',r.subject,
    'totalPaymentAmount',r.total_payment_amount,'date',r.actual_expense_date,'expenseKind',r.expense_kind,
    'resolutionType',r.resolution_data->>'resolutionType','voucherNo',r.voucher_no,'voucherStatus',r.voucher_status,
    'automatic',coalesce(r.resolution_data->>'voucherConfirmedBy'='회계 시스템',false),
    'revision',coalesce((r.resolution_data->>'correctionRevision')::integer,0),
    'updatedAt',r.updated_at,'reason',case when r.voucher_status is distinct from '전표확정' then finance.expense_voucher_check(r) end)
    order by r.actual_expense_date,r.resolution_no,r.id),'[]'::jsonb)
    from finance.expense_resolutions r where r.organization_id=p_org and r.deleted_at is null
      and r.approval_status='승인완료' and r.payment_status='지급완료'
      and (p_ids is null or r.id=any(p_ids))
      and not finance.accounting_resolution_managed(p_org,r.id));
end $$;

-- Validate the reviewed snapshot again under the same locks used by automatic posting.
create function finance.retry_expense_voucher(p_org uuid,p_actor uuid,p_id text,p_version timestamptz,p_no text,p_amount numeric)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare member finance.reimbursement_members:=finance.workflow_actor(p_org,p_actor); r finance.expense_resolutions; issue text;
begin
  if not member.permissions && array['ADMIN','ACCOUNTING'] then raise exception '회계 권한이 필요합니다.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  select * into strict r from finance.expense_resolutions where organization_id=p_org and id=p_id and deleted_at is null for update;
  if r.approval_status is distinct from '승인완료' or r.payment_status is distinct from '지급완료'
    or r.updated_at is distinct from p_version or r.voucher_no is distinct from p_no
    or r.total_payment_amount is distinct from p_amount or coalesce(r.voucher_status,'전표초안')<>'전표초안'
    then raise exception '결의서가 변경되었습니다. 다시 검증해 주세요.'; end if;
  issue:=finance.expense_voucher_check(r);
  if issue is distinct from '확인완료' then raise exception '회계 확인 필요 · %',issue; end if;
  return finance.auto_finalize_bank_expense_vouchers(p_org,p_id,p_actor);
end $$;

revoke all on function finance.expense_voucher_check(finance.expense_resolutions),
 finance.expense_voucher_queue(uuid,uuid,text[]),finance.retry_expense_voucher(uuid,uuid,text,timestamptz,text,numeric) from public,anon,authenticated;
grant execute on function finance.expense_voucher_check(finance.expense_resolutions),
 finance.expense_voucher_queue(uuid,uuid,text[]),finance.retry_expense_voucher(uuid,uuid,text,timestamptz,text,numeric) to service_role;
notify pgrst,'reload schema';
