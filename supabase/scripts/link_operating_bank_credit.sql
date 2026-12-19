-- Run in a transaction with local app.operating_org and app.credit_resolution_no.
-- A single unambiguous source withdrawal establishes a persistent bank UUID
-- mapping. Both inbox review and voucher generation look up this same mapping.
do $link$
declare
  org constant uuid:=current_setting('app.operating_org')::uuid;
  doc constant text:=current_setting('app.credit_resolution_no');
  r finance.expense_resolutions;
  tx finance.bank_transactions;
  bank finance.bank_accounts;
  subject_id uuid;
  source_id uuid;
  digits text;
  subject_code text;
  subject_name text;
begin
  perform pg_advisory_xact_lock(hashtextextended(org::text,739));
  select * into strict r from finance.expense_resolutions e where e.organization_id=org
    and e.resolution_no=doc and e.deleted_at is null and e.expense_kind='BANK_POST_APPROVAL'
    and e.approval_status in ('승인대기','작성중') for update;
  select b.* into strict tx from finance.vat_bank_ids(r) t(id)
    join finance.bank_transactions b on b.id=t.id and b.organization_id=org
    where b.deleted_at is null and b.deposit_amount=0 and b.withdrawal_amount=r.total_payment_amount
      and b.withdrawal_amount>0 and (select count(*) from finance.vat_bank_ids(r))=1
    for update of b;
  select a.* into strict bank from finance.bank_accounts a
    join core.organizations o on o.id=a.organization_id and o.status='active'
    where a.organization_id=org and a.id=tx.bank_account_id and a.deleted_at is null
      and a.usage_status='사용' and a.closed_at is null and a.account_type='운영계좌'
      and a.account_purpose='조합 운영비' and trim(a.bank_name)<>''
      and regexp_replace(a.account_name,'[[:space:]]','','g')=regexp_replace(o.name,'[[:space:]]','','g')
      and a.opened_at<=(tx.transacted_at at time zone 'Asia/Seoul')::date for update of a;
  digits:=regexp_replace(bank.account_no,'[^0-9]','','g');
  if coalesce(length(digits),0)<8 or exists(select from finance.bank_accounts a
    where a.organization_id=org and a.deleted_at is null and a.id<>bank.id
      and regexp_replace(a.account_no,'[^0-9]','','g')=digits)
    then raise exception 'Account identity must be unique'; end if;
  if exists(select from finance.bank_account_subject_links where bank_account_id=bank.id) then
    if not exists(select from finance.bank_account_subject_links l join finance.account_subjects s
        on s.organization_id=l.organization_id and s.id=l.account_subject_id
        where l.bank_account_id=bank.id and l.organization_id=org and s.is_active
          and s.subject_type='자산' and s.normal_balance='차변') then
      raise exception 'Existing bank link needs review';
    end if;
    return;
  end if;
  subject_code:='BANK-'||upper(left(bank.id::text,8));
  subject_name:=(case bank.bank_name when '마을금고' then '새마을금고' when '신협은행' then '신협'
    else bank.bank_name end)||' 보통예금('||right(digits,4)||')';
  if exists(select from finance.account_subjects s where s.organization_id=org
    and (s.code=subject_code or s.name=subject_name or (s.subject_type='자산' and
      (right(digits,4)=any(s.aliases) or s.name like '%'||right(digits,4)||'%'))))
    then raise exception 'Existing account candidate needs review'; end if;
  insert into finance.account_subjects(organization_id,code,name,subject_type,normal_balance,
    business_category,source,aliases,description,sort_order,is_active,is_primary,primary_order)
  values(org,subject_code,subject_name,'자산','차변','운영비','직접등록',
    array[bank.bank_name,bank.account_name,right(digits,4)],
    '출금거래로 자동 연결 · '||bank.bank_name||' · 끝 '||right(digits,4),0,true,false,0)
  returning id into subject_id;
  insert into finance.bank_credit_link_sources(organization_id,bank_account_id,account_subject_id,withdrawal_id,resolution_id)
    values(org,bank.id,subject_id,tx.id,r.id) returning id into source_id;
  insert into finance.bank_account_subject_links(organization_id,bank_account_id,account_subject_id,system_source_id)
    values(org,bank.id,subject_id,source_id);
end $link$;

-- Backfill only blank credit lines of balanced, unconfirmed, unmanaged
-- auto-generated drafts. Never post a voucher or replace a user choice.
do $drafts$
declare
  org constant uuid:=current_setting('app.operating_org')::uuid;
  row_data record;
  new_line finance.voucher_lines;
  old_stamp text;
begin
  perform pg_advisory_xact_lock(hashtextextended(org::text,739));
  for row_data in
    select v.id voucher_id,e.id resolution_id,b.id withdrawal_id,b.bank_account_id,
      s.id subject_id,l.id line_id,to_jsonb(l) old_line
    from finance.vouchers v
    join finance.voucher_lines l on l.voucher_id=v.id and l.debit_amount=0 and l.credit_amount>0
      and l.account_subject_id is null and l.description='연결 통장 출금'
    join finance.expense_resolutions e on e.organization_id=v.organization_id and e.id=v.expense_resolution_id
      and e.deleted_at is null and e.expense_kind='BANK_POST_APPROVAL' and e.approval_status='승인완료'
      and e.payment_status='지급완료'
    join finance.bank_transactions b on b.organization_id=org and b.id=v.bank_transaction_id
      and b.deleted_at is null and b.withdrawal_amount=l.credit_amount and b.deposit_amount=0
      and b.id in (select finance.vat_bank_ids(e))
    join finance.bank_accounts a on a.id=b.bank_account_id and a.organization_id=org and a.deleted_at is null
      and a.account_type='운영계좌' and a.usage_status='사용'
    join finance.bank_account_subject_links k on k.organization_id=org and k.bank_account_id=a.id
    join finance.account_subjects s on s.id=k.account_subject_id and s.organization_id=org
      and s.is_active and s.subject_type='자산' and s.normal_balance='차변'
    where v.organization_id=org and v.deleted_at is null and v.voucher_no like '지출-2026-AUTO-%'
      and v.approval_status='승인대기' and not finance.accounting_resolution_managed(org,e.id)
      and not exists(select from finance.workflow_voucher_controls c where c.voucher_id=v.id)
      and (select count(*) from finance.voucher_lines x where x.voucher_id=v.id and x.credit_amount>0)=1
      and (select sum(x.debit_amount) from finance.voucher_lines x where x.voucher_id=v.id)=b.withdrawal_amount
    order by v.id for update of v,l,e,b
  loop
    select finance.operating_account_stamp_2026(e) into old_stamp
      from finance.expense_resolutions e where e.organization_id=org and e.id=row_data.resolution_id;
    update finance.voucher_lines set account_subject_id=row_data.subject_id
      where id=row_data.line_id and voucher_id=row_data.voucher_id and account_subject_id is null
      returning * into strict new_line;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,before_data,after_data)
      values(row_data.resolution_id,'AUTO_LINK_DRAFT_CREDIT','회계 시스템',row_data.old_line,
        to_jsonb(new_line)||jsonb_build_object('bank_account_id',row_data.bank_account_id,
        'bank_transaction_id',row_data.withdrawal_id,'installed_by',session_user));
    -- The operating classification fingerprints both sides. Preserve only
    -- mappings valid immediately before this credit-only update.
    update finance.operating_document_accounts_2026 d set stamp=finance.operating_account_stamp_2026(e)
      from finance.expense_resolutions e where d.organization_id=org and e.organization_id=org
      and e.id=row_data.resolution_id and d.resolution_id=e.id and d.stamp=old_stamp;
  end loop;
end $drafts$;
