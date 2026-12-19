-- No backfill. Legacy "NO_VAT" is not proof of a tax decision.
create table finance.expense_vat_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations(id),
  resolution_id text not null references finance.expense_resolutions(id),
  actor_id uuid not null references auth.users(id),
  reviewed_at timestamptz not null default now(),
  reason text not null check(length(trim(reason)) between 1 and 500),
  before_data jsonb not null, after_data jsonb not null,
  adjustments uuid[] not null default '{}'
);
create index expense_vat_reviews_source on finance.expense_vat_reviews(organization_id,resolution_id,reviewed_at);
alter table finance.expense_vat_reviews enable row level security;
revoke all on finance.expense_vat_reviews from public, anon, authenticated;
grant select,insert on finance.expense_vat_reviews to service_role;

-- An administrator records a filed period even when the accounting month is open.
create table finance.vat_filed_months (
  organization_id uuid not null references core.organizations(id),
  month date not null check(extract(day from month)=1),
  actor_id uuid not null references auth.users(id),
  recorded_at timestamptz not null default now(),
  primary key(organization_id,month)
);
alter table finance.vat_filed_months enable row level security;
revoke all on finance.vat_filed_months from public, anon, authenticated;
grant select,insert on finance.vat_filed_months to service_role;

create function finance.vat_bank_ids(r finance.expense_resolutions)
returns setof uuid language sql immutable security invoker set search_path='' as $$
  select r.bank_transaction_id where r.bank_transaction_id is not null
  union select (it->>'bankTransactionId')::uuid from jsonb_array_elements(r.resolution_data->'expenseItems') it
    where it->>'bankTransactionId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  union select (it->>'id')::uuid from jsonb_array_elements(r.resolution_data->'bankTransactions') it
    where it->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
$$;
revoke all on function finance.vat_bank_ids(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.vat_bank_ids(finance.expense_resolutions) to service_role;

create function finance.expense_vat_month(r finance.expense_resolutions)
returns date language sql immutable security invoker set search_path='' as $$
  select coalesce(r.budget_month,date_trunc('month',coalesce(r.actual_expense_date,r.accounting_date)::timestamp)::date)
$$;
revoke all on function finance.expense_vat_month(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.expense_vat_month(finance.expense_resolutions) to service_role;

create function finance.expense_vat_locked(r finance.expense_resolutions)
returns boolean language sql stable security invoker set search_path='' as $$
  with dates(d) as (
    values (finance.expense_vat_month(r)),(r.actual_expense_date),(r.accounting_date)
    union all select voucher_date from finance.vouchers
      where organization_id=r.organization_id and expense_resolution_id=r.id and deleted_at is null
    union all select (t.transacted_at at time zone 'Asia/Seoul')::date from finance.bank_transactions t
      where t.organization_id=r.organization_id and t.id in (select finance.vat_bank_ids(r))
  )
  select finance.expense_vat_month(r) is null or exists(
    select 1 from dates join (
      select month from finance.reimbursement_periods where organization_id=r.organization_id and status='CLOSED'
      union all select month from finance.vat_filed_months where organization_id=r.organization_id
    ) locked on date_trunc('month',d::timestamp)::date=locked.month
  )
$$;

-- Only an exact, unique classification supported by the same fiscal budget.
-- The parent can supply the budget, never a competing debit for an exact child.
create function finance.expense_auto_debit(p_org uuid,p_id text)
returns table(subject_id uuid,subject_name text,budget_name text,detail_name text)
language sql stable security invoker set search_path='' as $$
  with matches as (
    select distinct s.id,s.name,b.budget_item,d.name detail
    from finance.expense_resolutions r
    join finance.bank_transactions t on t.organization_id=r.organization_id and t.id in (select finance.vat_bank_ids(r))
    join approval.budgets b on b.organization_id=r.organization_id and b.id=r.budget_id
    join finance.account_subjects s on s.organization_id=r.organization_id and s.is_active
      and s.subject_type='지출' and s.normal_balance='차변'
      and s.name=trim(t.uploaded_account_title) and s.name=trim(r.resolution_data->>'representativeAccountTitle')
    join finance.account_subject_budget_links l on l.organization_id=r.organization_id and l.budget_id=b.id and l.status='ACTIVE'
    join finance.account_subjects parent on parent.organization_id=r.organization_id and parent.id=l.account_subject_id
      and parent.is_active and parent.subject_type='지출' and parent.normal_balance='차변'
    left join finance.expense_detail_items d on d.budget_id=b.id and d.is_active and d.status='CONFIRMED'
      and (d.id=r.expense_detail_id or (r.expense_detail_id is null and
         (s.name=parent.name||'('||d.name||')' or (s.name='복리후생비(식대)' and d.name='식대·간식비')
          or (s.name='여비교통비(주차료)' and d.name='여비·교통·주차비'))))
    where r.organization_id=p_org and r.id=p_id and r.deleted_at is null
      and r.expense_kind='BANK_POST_APPROVAL' and r.approval_status in ('승인대기','승인완료')
      and jsonb_array_length(coalesce(r.resolution_data->'expenseItems','[]'))=0
      and t.deleted_at is null and t.withdrawal_amount=r.total_payment_amount and t.withdrawal_amount>0
      and t.classification_status in ('UNREVIEWED','RECOMMENDED') and t.confirmed_account_subject_id is null
      and (t.recommended_account_subject_id is null or t.recommended_account_subject_id=s.id)
      and coalesce(nullif(r.resolution_data->>'correctedAccountSubjectId',''),s.id::text)=s.id::text
      and b.fiscal_year=extract(year from finance.expense_vat_month(r))
      and (parent.id=s.id or (d.id is not null and (s.parent_id is null or s.parent_id=parent.id)
        and (s.name=parent.name||'('||d.name||')'
          or (parent.name='복리후생비' and s.name='복리후생비(식대)' and d.name='식대·간식비')
          or (parent.name='여비교통비' and s.name='여비교통비(주차료)' and d.name='여비·교통·주차비'))))
      and not exists(select 1 from finance.account_subject_budget_links other
        join approval.budgets ob on ob.id=other.budget_id and ob.organization_id=p_org
        where other.organization_id=p_org and other.account_subject_id=s.id and ob.fiscal_year=b.fiscal_year
          and (other.status='ACTIVE' and other.budget_id<>b.id or other.status='ENDED' and other.budget_id=b.id))
  )
  select * from matches where (select count(*) from matches)=1
$$;

-- Return null for unknown or inconsistent data. Zero is a reviewed zero deduction.
create function finance.expense_input_vat(doc jsonb,bank_id uuid,gross numeric)
returns numeric language plpgsql immutable security invoker set search_path='' as $$
declare
  item jsonb;
  batch boolean:=coalesce(doc->>'resolutionType'='BATCH',false);
  total numeric:=0; deductible numeric:=0; amount numeric; vat numeric; supply numeric;
begin
  for item in select value from jsonb_array_elements(case when batch then doc->'expenseItems' else doc->'singleItems' end)
  loop
    if batch and item->>'bankTransactionId' is distinct from bank_id::text then continue; end if;
    if not batch and jsonb_array_length(coalesce(doc->'bankTransactions','[]'))>1 and not exists(
      select 1 from jsonb_array_elements(doc->'bankTransactions') b
      where b->>'id'=bank_id::text and b->>'itemId'=item->>'id') then continue; end if;
    amount:=(item->>'totalAmount')::numeric;
    vat:=(item->>'vatAmount')::numeric;
    supply:=(item->>'supplyAmount')::numeric;
    if amount is null or vat is null or supply is null or amount<=0 or supply<=0
       or amount<>round(amount) or vat<>round(vat) or amount<>supply+vat or vat<0 or vat>ceil(amount/11)+1 then return null; end if;
    if item->>'vatMode'='EXEMPT' and item->>'taxCategory'='NO_VAT' and vat=0 then null;
    elsif item->>'vatMode' in ('INCLUDED','EXCLUSIVE','MANUAL') and vat>0
      and item->>'taxCategory' in ('TAXABLE','NON_DEDUCTIBLE') then
      if item->>'taxCategory'='TAXABLE' then deductible:=deductible+vat; end if;
    else return null;
    end if;
    total:=total+amount;
  end loop;
  if total=gross and total>0 then return deductible; end if;
  return null;
exception when data_exception then return null;
end
$$;

create function finance.input_vat_subject(p_org uuid) returns uuid
language sql stable security invoker set search_path='' as $$
  select (array_agg(id))[1] from finance.account_subjects
  where organization_id=p_org and name='부가세대급금' and is_active and normal_balance='차변' and subject_type='자산'
  having count(*)=1
$$;

create function finance.expense_vat_status(r finance.expense_resolutions) returns text
language plpgsql stable security invoker set search_path='' as $$
declare t finance.bank_transactions; deduction numeric; linked numeric:=0; proof_total numeric; proof_vat numeric;
begin
  if finance.expense_vat_locked(r) then return '마감·신고 확인 필요'; end if;
  if not exists(select 1 from finance.expense_resolution_evidence e where e.resolution_id=r.id) then return '증빙 미첨부'; end if;
  if (r.resolution_data->>'supplyAmount')::numeric+(r.resolution_data->>'vat')::numeric
    is distinct from r.total_payment_amount then return '공급가액 합계 불일치'; end if;
  if not (r.resolution_data ? 'vatReviewedAt') then
    select sum(case when e.ocr_data->>'totalAmount' ~ '^[0-9]+$' then (e.ocr_data->>'totalAmount')::numeric end),
      sum(case when e.ocr_data->>'vatAmount' ~ '^[0-9]+$' then (e.ocr_data->>'vatAmount')::numeric end)
      into proof_total,proof_vat from finance.expense_resolution_evidence e where e.resolution_id=r.id;
    if proof_total is distinct from r.total_payment_amount or proof_vat is distinct from (r.resolution_data->>'vat')::numeric
      then return '증빙 금액 대조 필요'; end if;
  end if;
  for t in select b.* from finance.bank_transactions b where b.organization_id=r.organization_id and b.deleted_at is null
    and b.id in (select finance.vat_bank_ids(r)) loop
    linked:=linked+t.withdrawal_amount;
    deduction:=finance.expense_input_vat(r.resolution_data,t.id,t.withdrawal_amount);
    if deduction is null then return '부가세 구분 확인 필요'; end if;
    if deduction>0 and finance.input_vat_subject(r.organization_id) is null then return '부가세대급금 계정 필요'; end if;
  end loop;
  if linked<>r.total_payment_amount then return '출금액 불일치'; end if;
  return '확인완료';
exception when data_exception then return '금액 확인 필요';
end
$$;
create function finance.expense_vat_preview(p_org uuid,p_id text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('status',finance.expense_vat_status(r),'name',a.subject_name,'budget',a.budget_name,'detail',a.detail_name)
  from finance.expense_resolutions r left join finance.expense_auto_debit(p_org,p_id) a on true
  where r.id=p_id and r.organization_id=p_org and r.deleted_at is null
$$;
revoke all on function finance.expense_vat_preview(uuid,text),finance.expense_vat_status(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.expense_vat_preview(uuid,text),finance.expense_vat_status(finance.expense_resolutions) to service_role;

create or replace function finance.auto_finalize_bank_expense_vouchers(
  p_org uuid,
  p_resolution_id text,
  p_actor uuid default null
) returns jsonb
language plpgsql
security invoker
set search_path=''
as $$
declare
  resolution finance.expense_resolutions;
  bank finance.bank_transactions;
  voucher finance.vouchers;
  debit_subject uuid;
  tax_subject uuid:=finance.input_vat_subject(p_org);
  input_vat numeric;
  ready boolean;
  verified boolean;
  credit_subject uuid;
  target_voucher_id uuid;
  voucher_number text;
  first_voucher_number text;
  prefix text;
  sequence_no integer;
  amount_value numeric;
  linked_total numeric;
  linked_count integer:=0;
  completed_count integer:=0;
  before_data jsonb;
  updated_data jsonb;
  item_rows jsonb;
  previous_voucher_setting text:=current_setting('finance.accounting_voucher', true);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 739));
  select * into resolution from finance.expense_resolutions
  where organization_id=p_org and id=p_resolution_id and deleted_at is null for update;
  if not found then raise exception '조직의 지출결의서를 찾을 수 없어.'; end if;
  if resolution.expense_kind<>'BANK_POST_APPROVAL'
    or resolution.approval_status<>'승인완료'
    or resolution.payment_status<>'지급완료' then
    raise exception '승인과 지급이 완료된 통장 선출금 사후결의만 자동 전표를 만들 수 있어.';
  end if;
  if finance.accounting_resolution_managed(p_org, p_resolution_id) then
    return jsonb_build_object('status','INTEGRATED_ACCOUNTING','resolution_id',p_resolution_id);
  end if;

  with linked as (select finance.vat_bank_ids(resolution) as bank_transaction_id)
  select count(*), coalesce(sum(b.withdrawal_amount),0)
  into linked_count, linked_total
  from linked join finance.bank_transactions b
    on b.organization_id=p_org and b.id=linked.bank_transaction_id and b.deleted_at is null;
  if linked_count=0 then raise exception '전표로 만들 통장 출금 원본이 연결되지 않았어.'; end if;
  if linked_total<>resolution.total_payment_amount then
    raise exception '연결된 통장 출금 합계와 지출결의 총액이 일치하지 않아.';
  end if;

  before_data:=to_jsonb(resolution);
  verified:=finance.expense_vat_status(resolution)='확인완료';
  for bank in
    with linked as (select finance.vat_bank_ids(resolution) as bank_transaction_id)
    select b.* from linked join finance.bank_transactions b
      on b.organization_id=p_org and b.id=linked.bank_transaction_id and b.deleted_at is null
    order by b.transacted_at, b.id for update of b
  loop
    amount_value:=bank.withdrawal_amount;
    select s.id into debit_subject from finance.account_subjects s
      where s.organization_id=p_org and s.id=bank.confirmed_account_subject_id and s.is_active;
    if debit_subject is null and linked_count=1 and bank.confirmed_account_subject_id is null then
      select subject_id into debit_subject from finance.expense_auto_debit(p_org,p_resolution_id);
    end if;
    input_vat:=finance.expense_input_vat(resolution.resolution_data,bank.id,amount_value);
    if input_vat>0 and tax_subject is null then input_vat:=null; end if;
    select s.id into credit_subject
      from finance.bank_account_subject_links link
      join finance.account_subjects s on s.id=link.account_subject_id
      where link.organization_id=p_org and link.bank_account_id=bank.bank_account_id
        and s.organization_id=p_org and s.is_active;

    ready:=verified and input_vat is not null and debit_subject is not null and credit_subject is not null;
    select * into voucher from finance.vouchers
      where organization_id=p_org and bank_transaction_id=bank.id and deleted_at is null
      order by created_at limit 1 for update;
    if found and voucher.expense_resolution_id is distinct from p_resolution_id then
      raise exception '통장 원본에 다른 전표가 이미 연결되어 있어.';
    end if;
    if not found then
      target_voucher_id:=gen_random_uuid();
      prefix:='지출-'||extract(year from coalesce(resolution.accounting_date, resolution.actual_expense_date, bank.transacted_at::date))::integer||'-AUTO-';
      select count(*)+1 into sequence_no from finance.vouchers
        where organization_id=p_org and voucher_no like prefix||'%';
      loop
        voucher_number:=prefix||lpad(sequence_no::text,6,'0');
        exit when not exists(select 1 from finance.vouchers where organization_id=p_org and voucher_no=voucher_number);
        sequence_no:=sequence_no+1;
      end loop;
      perform set_config('finance.accounting_voucher', target_voucher_id::text, true);
      insert into finance.vouchers(id,organization_id,voucher_no,voucher_date,approval_status,memo,bank_transaction_id,expense_resolution_id)
      values(target_voucher_id,p_org,voucher_number,coalesce(resolution.accounting_date,resolution.actual_expense_date,(bank.transacted_at at time zone 'Asia/Seoul')::date),
        case when ready then '승인완료' else '승인대기' end,
        resolution.resolution_no||' · '||bank.description,bank.id,p_resolution_id);
    else
      target_voucher_id:=voucher.id;
      voucher_number:=voucher.voucher_no;
      perform set_config('finance.accounting_voucher', target_voucher_id::text, true);
      if voucher.approval_status='승인완료' then
        completed_count:=completed_count+1;
        if first_voucher_number is null then first_voucher_number:=voucher_number; end if;
        continue;
      elsif voucher.approval_status='승인대기' and voucher.voucher_no like '지출-%-AUTO-%' then
        update finance.vouchers set
          approval_status=case when ready then '승인완료' else '승인대기' end,
          memo=resolution.resolution_no||' · '||bank.description,
          updated_at=now()
        where id=target_voucher_id;
        delete from finance.voucher_lines where voucher_id=target_voucher_id;
        update finance.workflow_voucher_controls set lock_version=lock_version+1,updated_at=now() where voucher_id=target_voucher_id;
      else
        raise exception '검토 중이거나 취소된 전표는 전표관리에서 확인해 주세요.';
      end if;
    end if;
    if not exists(select 1 from finance.voucher_lines where voucher_id=target_voucher_id) then
      insert into finance.voucher_lines(voucher_id,account_subject_id,description,debit_amount,credit_amount,sort_order)
      values
        (target_voucher_id,debit_subject,bank.description,amount_value-coalesce(input_vat,0),0,1),
        (target_voucher_id,credit_subject,'연결 통장 출금',0,amount_value,3);
      if input_vat>0 then
        insert into finance.voucher_lines(voucher_id,account_subject_id,description,debit_amount,credit_amount,sort_order)
          values(target_voucher_id,tax_subject,'부가세대급금',input_vat,0,2);
      end if;
    end if;
    if ready then completed_count:=completed_count+1; end if;
    if first_voucher_number is null then first_voucher_number:=voucher_number; end if;
  end loop;
  perform set_config('finance.accounting_voucher', coalesce(previous_voucher_setting,''), true);

  updated_data:=resolution.resolution_data
    || jsonb_build_object(
      'voucherNo',first_voucher_number,
      'voucherStatus',case when completed_count=linked_count then '전표확정' else '전표초안' end,
      'voucherGenerated',true
    );
  if jsonb_typeof(updated_data->'expenseItems')='array' then
    select jsonb_agg(
      case when coalesce(item.value->>'bankTransactionId','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        then item.value || jsonb_build_object(
          'voucherNo',v.voucher_no,
          'voucherStatus',case when v.approval_status='승인완료' then '전표확정' else '전표초안' end
        ) else item.value end
      order by item.ordinality
    ) into item_rows
    from jsonb_array_elements(updated_data->'expenseItems') with ordinality item(value,ordinality)
    left join finance.vouchers v on v.organization_id=p_org
      and v.bank_transaction_id=case
        when coalesce(item.value->>'bankTransactionId','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        then (item.value->>'bankTransactionId')::uuid else null end
      and v.deleted_at is null;
    updated_data:=jsonb_set(updated_data,'{expenseItems}',coalesce(item_rows,'[]'::jsonb),true);
  end if;
  if completed_count=linked_count then
    updated_data:=updated_data || jsonb_build_object(
      'voucherConfirmedAt',now(),
      'voucherConfirmedBy',case when p_actor is null then '회계 시스템' else '계정확인 담당자' end
    );
  end if;

  perform set_config('finance.legacy_expense_command_org',p_org::text,true);
  perform set_config('finance.legacy_expense_command_id',p_resolution_id,true);
  update finance.expense_resolutions set
    voucher_no=first_voucher_number,
    voucher_status=case when completed_count=linked_count then '전표확정' else '전표초안' end,
    resolution_data=updated_data,
    updated_at=now()
  where organization_id=p_org and id=p_resolution_id;
  perform set_config('finance.legacy_expense_command_org','',true);
  perform set_config('finance.legacy_expense_command_id','',true);

  insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
  values(p_resolution_id,'AUTO_VOUCHER_SYNC',case when p_actor is null then '회계 시스템' else '계정확인 담당자' end,p_actor,before_data,
    jsonb_build_object('linked_count',linked_count,'completed_count',completed_count,'voucher_status',case when completed_count=linked_count then '전표확정' else '전표초안' end));
  return jsonb_build_object(
    'status',case when completed_count=linked_count then '전표 생성 완료' else '확인 필요' end,
    'resolution_id',p_resolution_id,
    'linked_count',linked_count,
    'completed_count',completed_count
  );
exception when others then
  perform set_config('finance.accounting_voucher', coalesce(previous_voucher_setting,''), true);
  raise;
end
$$;

-- The entire preview is applied in one transaction. Only the item tax fields are accepted.
create function finance.review_expense_vat(p_org uuid,p_actor uuid,p_rows jsonb,p_reason text)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  r finance.expense_resolutions;
  v finance.vouchers;
  job finance.expense_evidence_ocr_jobs;
  req jsonb; doc jsonb; item jsonb; proposal jsonb; attachment jsonb; batch boolean;
  items jsonb; revised jsonb; total numeric; gross numeric; vat numeric; tax numeric;
  idx integer; applied integer:=0; credit numeric; debit numeric; previous numeric; delta numeric;
  tax_subject uuid; expense_subject uuid; adj uuid; adjustments uuid[];
  org_setting text:=current_setting('finance.legacy_expense_command_org',true);
  id_setting text:=current_setting('finance.legacy_expense_command_id',true);
  voucher_setting text:=current_setting('finance.accounting_voucher',true);
begin
  member:=finance.workflow_actor(p_org,p_actor,'ADMIN');
  if coalesce(length(trim(p_reason)),0) not between 1 and 500 or
     coalesce(jsonb_array_length(p_rows),0) not between 1 and 100 then raise exception '정정 사유와 검토 대상을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  tax_subject:=finance.input_vat_subject(p_org);
  for req in select value from jsonb_array_elements(p_rows) order by value->>'id' loop
    select * into r from finance.expense_resolutions where organization_id=p_org and id=req->>'id'
      and deleted_at is null and approval_status='승인완료' and payment_status='지급완료'
      and expense_kind='BANK_POST_APPROVAL' for update;
    if not found or r.updated_at is distinct from (req->>'version')::timestamptz
      or r.total_payment_amount is distinct from (req->>'gross')::numeric then
      raise exception '문서 상태나 금액이 바뀌었습니다. 다시 조회해 주세요.';
    end if;
    if finance.expense_vat_locked(r) or finance.accounting_resolution_managed(p_org,r.id)
       or (req->>'openPeriod') is distinct from 'true' then
      raise exception '마감·신고 여부와 통합 전표를 별도 검토해 주세요.';
    end if;
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',r.id,true);
    doc:=r.resolution_data;
    batch:=coalesce(doc->>'resolutionType'='BATCH',false);
    items:=case when batch then doc->'expenseItems' else doc->'singleItems' end;
    if coalesce(jsonb_array_length(items),0)=0 or jsonb_array_length(items) is distinct from jsonb_array_length(req->'items') then
      raise exception '품목 수가 변경되었습니다.';
    end if;
    revised:='[]'; total:=0; tax:=0; idx:=0; adjustments:='{}';
    for item in select value from jsonb_array_elements(items) loop
      proposal:=req->'items'->idx; idx:=idx+1;
      gross:=(item->>'totalAmount')::numeric;
      vat:=(proposal->>'vat')::numeric;
      if (proposal->>'id') is distinct from (item->>'id') or gross is distinct from (proposal->>'gross')::numeric
         or gross<=0 or vat is null or vat<>round(vat) or vat<0 or vat>=gross or vat>ceil(gross/11)+1
         or (vat=0 and (proposal->>'category') is distinct from 'NO_VAT')
         or (vat>0 and coalesce(proposal->>'category','') not in ('TAXABLE','NON_DEDUCTIBLE')) then
        raise exception '품목별 금액과 공제 구분을 확인해 주세요.';
      end if;
      total:=total+gross; tax:=tax+vat;
      if proposal->>'category'='TAXABLE' and tax_subject is null then
        raise exception '부가세대급금 자산 계정 1개를 등록해 주세요.';
      end if;
      item:=item||jsonb_build_object('vatMode',case when vat=0 then 'EXEMPT' else 'MANUAL' end,'taxCategory',proposal->>'category');
      if batch then
        item:=item||jsonb_build_object('supplyAmount',(gross-vat)::text,'vatAmount',vat::text);
      else
        item:=item||jsonb_build_object('supplyAmount',gross-vat,'vatAmount',vat,
          'unitPrice',(gross/greatest(1,(item->>'quantity')::numeric))::text);
      end if;
      revised:=revised||jsonb_build_array(item);
      update finance.expense_resolution_items set item_data=item,supply_amount=gross-vat,vat_amount=vat,updated_at=now()
        where resolution_id=r.id and id=item->>'id' and total_amount=gross
          and item_kind=case when batch then 'BATCH' else 'SINGLE' end;
      if not found then raise exception '원본 품목 금액과 일치하지 않습니다.'; end if;
    end loop;
    if total is distinct from r.total_payment_amount or total<=0 then raise exception '총지출액은 변경할 수 없습니다.'; end if;
    doc:=jsonb_set(doc,case when batch then '{expenseItems}'::text[] else '{singleItems}'::text[] end,revised)
      ||jsonb_build_object('supplyAmount',total-tax,'vat',tax,'vatReviewedAt',now(),'vatReviewedBy',member.display_name);
    for attachment in select value from jsonb_array_elements(req->'attachments') loop
      select * into job from finance.expense_evidence_ocr_jobs where organization_id=p_org and created_by=p_actor
        and id::text=attachment->>'id' and resolution_no=r.resolution_no and storage_bucket='expense-evidence'
        and status in ('COMPLETED','FAILED') for update;
      if not found or coalesce((attachment->>'fileSize')::bigint,0)<=0 then raise exception '업로드한 증빙을 확인해 주세요.'; end if;
      insert into finance.expense_resolution_evidence(id,resolution_id,evidence_type,storage_bucket,storage_path,
        original_filename,content_type,file_size,ocr_data,ocr_status,uploaded_by_label)
      values(job.id::text,r.id,job.evidence_type,job.storage_bucket,job.storage_path,job.original_filename,
        job.content_type,(attachment->>'fileSize')::bigint,coalesce(job.result_data,'{}'),'CONFIRMED',member.display_name);
      doc:=doc||jsonb_build_object('evidenceAttached',true,'evidenceMaterials',coalesce(doc->'evidenceMaterials','[]')||jsonb_build_array(job.original_filename),
        'evidenceFiles',coalesce(doc->'evidenceFiles','[]')||jsonb_build_array(jsonb_build_object(
        'id',job.id,'fileName',job.original_filename,'contentType',job.content_type,'fileSize',attachment->'fileSize',
        'storageBucket',job.storage_bucket,'storagePath',job.storage_path,'uploadedAt',now(),'uploadedBy',member.display_name,
        'ocrStatus','CONFIRMED','ocrData',job.result_data,'evidenceType',job.evidence_type)));
    end loop;
    if not exists(select 1 from finance.expense_resolution_evidence where resolution_id=r.id) then
      raise exception '원본 증빙을 첨부해 주세요.';
    end if;
    -- Never replace posted lines. A correction only moves the difference between expense and input VAT.
    for v in select * from finance.vouchers where organization_id=p_org and expense_resolution_id=r.id
      and deleted_at is null and approval_status<>'취소' order by id for update loop
      if v.approval_status not in ('승인완료','승인대기') or v.bank_transaction_id is null
        or (v.approval_status='승인대기' and v.voucher_no not like '지출-%-AUTO-%') then
        raise exception '수동 초안 또는 검토 중 전표는 전표관리에서 확인해 주세요.'; end if;
      select sum(l.credit_amount),sum(l.debit_amount),
        coalesce(sum(l.debit_amount) filter(where l.account_subject_id=tax_subject),0),
        (array_agg(l.account_subject_id) filter(where l.debit_amount>0 and l.account_subject_id is distinct from tax_subject))[1]
        into credit,debit,previous,expense_subject from finance.voucher_lines l where l.voucher_id=v.id;
      if credit is null or credit<>debit or credit<=0 or
        (select count(*) from finance.voucher_lines l where l.voucher_id=v.id and l.credit_amount>0)<>1 or
        (select count(*) from finance.voucher_lines l where l.voucher_id=v.id and l.debit_amount>0
           and (tax_subject is null or l.account_subject_id is distinct from tax_subject))<>1
        or not exists(select 1 from finance.bank_transactions t where t.organization_id=p_org and t.id=v.bank_transaction_id
          and t.deleted_at is null and t.withdrawal_amount=credit and t.id in (select finance.vat_bank_ids(r))) then
        raise exception '전표와 출금 원본을 확인해 주세요.';
      end if;
      delta:=finance.expense_input_vat(doc,v.bank_transaction_id,credit);
      if delta is null then raise exception '출금별 부가세를 확인해 주세요.'; end if;
      if v.approval_status='승인대기' then continue; end if;
      select previous+coalesce(sum(l.debit_amount-l.credit_amount),0) into previous
        from finance.expense_vat_reviews h join finance.vouchers a on a.id=any(h.adjustments)
        join finance.voucher_lines l on l.voucher_id=a.id and l.account_subject_id=tax_subject
        where h.organization_id=p_org and h.resolution_id=r.id and a.memo='부가세 정정 · '||v.voucher_no
          and a.deleted_at is null and a.approval_status='승인완료';
      delta:=delta-previous;
      if delta<>0 then
        if tax_subject is null or not exists(select 1 from finance.account_subjects where id=expense_subject
          and organization_id=p_org and is_active and subject_type='지출') then raise exception '정정할 계정과목을 확인해 주세요.'; end if;
        adj:=gen_random_uuid();
        perform set_config('finance.accounting_voucher',adj::text,true);
        insert into finance.vouchers(id,organization_id,voucher_no,voucher_date,approval_status,memo)
          values(adj,p_org,'VAT-'||left(adj::text,13),v.voucher_date,'승인완료','부가세 정정 · '||v.voucher_no);
        insert into finance.voucher_lines(voucher_id,account_subject_id,description,debit_amount,credit_amount,sort_order) values
          (adj,tax_subject,p_reason,greatest(delta,0),greatest(-delta,0),1),
          (adj,expense_subject,p_reason,greatest(-delta,0),greatest(delta,0),2);
        adjustments:=array_append(adjustments,adj);
      end if;
    end loop;
    doc:=doc||jsonb_build_object('history',coalesce(doc->'history','[]')||jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'actionType','UPDATED','actionLabel','부가세 검토·보완',
      'actionAt',to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
      'actorName',member.display_name,'actorTitle','','comment',p_reason||' · 부가세 '||coalesce(r.resolution_data->>'vat','0')||'원 → '||tax||'원')));
    update finance.expense_resolutions set resolution_data=doc,updated_at=clock_timestamp() where organization_id=p_org and id=r.id;
    perform finance.auto_finalize_bank_expense_vouchers(p_org,r.id,p_actor);
    select resolution_data into doc from finance.expense_resolutions where organization_id=p_org and id=r.id;
    insert into finance.expense_vat_reviews(organization_id,resolution_id,actor_id,reason,before_data,after_data,adjustments)
      values(p_org,r.id,p_actor,p_reason,r.resolution_data,doc,adjustments);
    applied:=applied+1;
  end loop;
  perform set_config('finance.accounting_voucher',coalesce(voucher_setting,''),true);
  perform set_config('finance.legacy_expense_command_org',coalesce(org_setting,''),true);
  perform set_config('finance.legacy_expense_command_id',coalesce(id_setting,''),true);
  return applied;
end
$$;

create function finance.configure_expense_vat(p_org uuid,p_actor uuid,p_month date)
returns void language plpgsql security invoker set search_path='' as $$
declare member finance.reimbursement_members; subject finance.account_subjects;
begin
  member:=finance.workflow_actor(p_org,p_actor,'ADMIN');
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  if p_month is not null then
    insert into finance.vat_filed_months(organization_id,month,actor_id) values(p_org,p_month,p_actor)
      on conflict do nothing;
  elsif not exists(select 1 from finance.account_subjects where organization_id=p_org and (code='VAT-INPUT' or name='부가세대급금')) then
    insert into finance.account_subjects(organization_id,name,code,subject_type,normal_balance,business_category,source,is_active)
      values(p_org,'부가세대급금','VAT-INPUT','자산','차변','세금','직접등록',true) returning * into subject;
    insert into finance.account_subject_audit_logs(organization_id,account_subject_id,action,actor_id,actor_label,after_data)
      values(p_org,subject.id,'CREATE',p_actor,member.display_name,to_jsonb(subject));
  elsif finance.input_vat_subject(p_org) is null then
    raise exception '계정과목 관리에서 부가세대급금 계정을 확인해 주세요.';
  end if;
end
$$;
revoke all on function finance.expense_vat_locked(finance.expense_resolutions) from public,anon,authenticated;
grant execute on function finance.expense_vat_locked(finance.expense_resolutions) to service_role;
revoke all on function finance.expense_auto_debit(uuid,text) from public,anon,authenticated;
grant execute on function finance.expense_auto_debit(uuid,text) to service_role;
revoke all on function finance.expense_input_vat(jsonb,uuid,numeric) from public,anon,authenticated;
grant execute on function finance.expense_input_vat(jsonb,uuid,numeric) to service_role;
revoke all on function finance.input_vat_subject(uuid) from public,anon,authenticated;
grant execute on function finance.input_vat_subject(uuid) to service_role;
revoke all on function finance.review_expense_vat(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function finance.review_expense_vat(uuid,uuid,jsonb,text) to service_role;
revoke all on function finance.configure_expense_vat(uuid,uuid,date) from public,anon,authenticated;
grant execute on function finance.configure_expense_vat(uuid,uuid,date) to service_role;
revoke all on function finance.auto_finalize_bank_expense_vouchers(uuid,text,uuid) from public,anon,authenticated;
grant execute on function finance.auto_finalize_bank_expense_vouchers(uuid,text,uuid) to service_role;

create view finance.expense_vat_queue with (security_invoker=true) as
  select r.organization_id,r.id,r.resolution_data,r.updated_at,
    (finance.expense_vat_locked(r) or finance.accounting_resolution_managed(r.organization_id,r.id)) as locked
  from finance.expense_resolutions r where r.deleted_at is null and r.approval_status='승인완료'
    and r.payment_status='지급완료' and r.expense_kind='BANK_POST_APPROVAL';
revoke all on finance.expense_vat_queue from public,anon,authenticated;
grant select on finance.expense_vat_queue to service_role;
