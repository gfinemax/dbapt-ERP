-- One homogeneous classification per resolution. Never redistribute a split,
-- touch a tax/credit line or move a posted expense to a different spending envelope.
create function finance.operating_check_2026(r finance.expense_resolutions)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  doc jsonb:=r.resolution_data;
  batch boolean:=doc->>'resolutionType'='BATCH';
  banks uuid[]:=array(select finance.vat_bank_ids(r) order by 1);
  alloc jsonb:=doc->'accountAllocations'->0;
  block_reason text;
  tx jsonb;
  slips jsonb;
  old_account text:=coalesce(alloc->>'accountTitle',doc->>'representativeAccountTitle');
  source_code text;
  source_name text;
  suggestion int;
  version_no int;
  split jsonb;
begin
  select budget_code,budget_item into source_code,source_name from approval.budgets
    where organization_id=r.organization_id and fiscal_year=2026 and id=r.budget_id;
  select version into version_no from finance.expense_authorization_bindings
    where organization_id=r.organization_id and resolution_id=r.id;
  -- Two legacy envelopes share chart position 14. Accept only a complete,
  -- one-to-one reconciliation with the persisted allocations, never a guess.
  if not batch and r.budget_id is null and r.expense_detail_id is null and cardinality(banks)=0
    and r.approval_status in ('작성중','승인대기') and jsonb_array_length(nullif(doc->'accountAllocations','null'))=2 then
    select jsonb_agg(jsonb_build_object('id',a.id,'amount',a.amount,'budgetItem',b.budget_item,
        'budgetId',b.id,'code',b.budget_code) order by ord) into split
    from jsonb_array_elements(doc->'accountAllocations') with ordinality j(i,ord)
    join finance.expense_account_allocations a on a.resolution_id=r.id and a.id=i->>'id'
      and a.amount>0 and a.amount=(i->>'amount')::numeric
    join approval.budgets b on b.organization_id=r.organization_id and b.fiscal_year=2026
      and b.budget_code in ('OPERATING-SUPPLIES','OPERATING-CONSUMABLE')
      and replace(i->>'budgetItem',' ','') in (b.budget_item,replace(b.budget_item,'일반운영비>','운영비>'))
      and replace(a.budget_item,' ','') in (b.budget_item,replace(b.budget_item,'일반운영비>','운영비>'))
    having count(distinct a.id)=2 and count(distinct b.id)=2 and sum(a.amount)=r.total_payment_amount
      and (select count(*) from finance.expense_account_allocations where resolution_id=r.id)=2;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'amount',b.withdrawal_amount,
    'status',b.classification_status,'account',b.confirmed_account_subject_id,
    'name',s.name,'stamp',b.classified_at) order by b.id),'[]') into tx
    from finance.bank_transactions b left join finance.account_subjects s
      on s.organization_id=b.organization_id and s.id=b.confirmed_account_subject_id
    where b.organization_id=r.organization_id and b.id=any(banks) and b.deleted_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'no',v.voucher_no,'bank',v.bank_transaction_id,
    'status',v.approval_status,'stamp',v.updated_at,'date',v.voucher_date,
    'lines',l.lines,'valid',l.valid,'amount',l.amount,'debit',l.debit) order by v.id),'[]') into slips
  from finance.vouchers v cross join lateral (
    select jsonb_agg(to_jsonb(x) order by x.id) lines,sum(x.debit_amount) amount,
      max(s.name) filter(where x.debit_amount>0) debit,
      count(*) filter(where x.debit_amount>0)=1 and sum(x.debit_amount)=sum(x.credit_amount)
      and bool_and((x.debit_amount>0 and x.credit_amount=0 and
        (x.account_subject_id is null or s.subject_type='지출')) or
        (x.debit_amount=0 and x.credit_amount>0)) valid
    from finance.voucher_lines x left join finance.account_subjects s
      on s.organization_id=r.organization_id and s.id=x.account_subject_id where x.voucher_id=v.id
  ) l where v.organization_id=r.organization_id and v.expense_resolution_id=r.id
    and v.deleted_at is null and v.approval_status is distinct from '취소';

  block_reason:=case
    when doc ? 'operatingTransition2026' then '전환 완료'
    when r.approval_status not in ('작성중','승인대기','승인완료') or doc->>'approvalStatus' is distinct from r.approval_status
      or r.expense_kind='PETTY_CASH_BATCH' or doc->>'creationSource'='SMALL_EXPENSE' then '문서 상태 또는 소액경비 원본 확인'
    when r.total_payment_amount is null or r.total_payment_amount<=0 or finance.expense_vat_locked(r)
      or finance.accounting_resolution_managed(r.organization_id,r.id) then '금액·마감·신고 또는 통합 회계 확인'
    when r.approval_document_id is not null or exists(select 1 from finance.budget_source_assignments a
      where a.organization_id=r.organization_id and a.source_kind='RESOLUTION' and a.source_id=r.id and a.state<>'CANCELLED')
      then '연결 기안 또는 별도 예산 배정 검토'
    when r.budget_id is not null and source_code is null then '기존 예산 연결 확인'
    when split is null and (jsonb_array_length(coalesce(nullif(doc->'accountAllocations','null'),'[]'))>1
      or (alloc is not null and ((alloc->>'amount')::numeric is distinct from r.total_payment_amount or nullif(alloc->>'id','') is null))
      or exists(select 1 from finance.expense_account_allocations a where a.resolution_id=r.id
        and (a.id is distinct from alloc->>'id' or a.amount<>r.total_payment_amount)))
      then '분할 계정 또는 배분 금액 검토'
    when coalesce(doc->>'resolutionType','') not in ('SINGLE','BATCH') or (batch and
      (jsonb_array_length(doc->'expenseItems') is distinct from cardinality(banks)
       or (select count(distinct i->>'accountTitle') from jsonb_array_elements(doc->'expenseItems') i)>1
       or (select count(distinct i->>'budgetItem') from jsonb_array_elements(doc->'expenseItems') i)>1
       or exists(select 1 from jsonb_array_elements(doc->'expenseItems') i where
           (i->>'expenseDate')::date not between date '2026-01-01' and date '2026-12-31')
       or exists(select 1 from jsonb_array_elements(tx) t where
         (select count(*) from jsonb_array_elements(doc->'expenseItems') i
           where i->>'bankTransactionId'=t->>'id' and (i->>'totalAmount')::numeric=(t->>'amount')::numeric)<>1)))
      then '일괄결의 항목별 출금·계정 확인'
    when (r.expense_kind='BANK_POST_APPROVAL' or batch) and cardinality(banks)=0
      or (not batch and cardinality(banks)>1) or cardinality(banks)<>jsonb_array_length(tx)
      or (cardinality(banks)>0 and (select sum((t->>'amount')::numeric) from jsonb_array_elements(tx) t) is distinct from r.total_payment_amount)
      or exists(select 1 from jsonb_array_elements(tx) t where coalesce(t->>'status','') not in ('CONFIRMED','RECOMMENDED','UNREVIEWED') or (t->>'amount')::numeric<=0)
      then '출금 연결·금액·분류 상태 확인'
    when exists(select 1 from finance.expense_resolutions other_r where other_r.organization_id=r.organization_id
      and other_r.id<>r.id and other_r.deleted_at is null and banks && array(select finance.vat_bank_ids(other_r)))
      or exists(select 1 from finance.expense_resolution_bank_transactions link where link.organization_id=r.organization_id
        and (link.bank_transaction_id=any(banks))<>(link.resolution_id=r.id))
      or exists(select 1 from finance.vouchers v where v.organization_id=r.organization_id and v.bank_transaction_id=any(banks)
        and v.expense_resolution_id is distinct from r.id and v.deleted_at is null and v.approval_status is distinct from '취소')
      then '다른 결의·전표와 출금 중복'
    when r.approval_status='승인완료' and (r.expense_kind is distinct from 'BANK_POST_APPROVAL'
      or r.payment_status is distinct from '지급완료' or r.budget_id is null or jsonb_array_length(slips)<>cardinality(banks)
      or exists(select 1 from jsonb_array_elements(tx) t where (select count(*) from jsonb_array_elements(slips) v
        where v->>'bank'=t->>'id' and v->'amount'=t->'amount' and v->>'status' in ('승인완료','승인대기') and v->>'valid'='true')<>1))
      then '전표별 차변·대변 및 출금액 검토'
    when r.approval_status<>'승인완료' and (r.payment_status is distinct from '지급전' or jsonb_array_length(slips)>0 or r.voucher_no is not null)
      then '지급 또는 전표 상태 확인'
  end;
  select min(pos) into suggestion from finance.operating_chart_2026() where code=source_code
    and code not in ('OPERATING-REGISTRATION','OPERATING-ADVERTISING');
  return jsonb_build_object('id',r.id,'number',r.resolution_no,'subject',r.subject,'status',r.approval_status,
    'amount',r.total_payment_amount,'batch',batch,'account',old_account,'budget',coalesce(source_name,doc->>'budgetItem'),
    'budgetId',r.budget_id,'code',source_code,'suggestion',suggestion,'blocked',block_reason,
    'vouchers',jsonb_array_length(slips),'banks',jsonb_array_length(tx),
    'debits',(select string_agg(distinct coalesce(x->>'debit','미연결'),', ') from jsonb_array_elements(slips) x),
    'withdrawals',(select coalesce(jsonb_agg(jsonb_build_object('amount',t->'amount','account',t->>'name',
      'voucher',v->>'no','status',v->>'status','debit',v->>'debit') order by t->>'id'),'[]')
      from jsonb_array_elements(tx) t left join jsonb_array_elements(slips) v on v->>'bank'=t->>'id'),
    'split',split,'stamp',md5(jsonb_build_array(r,version_no,tx,slips,source_code,split)::text));
end $$;

create function finance.transition_resolutions_2026(p_org uuid,p_actor uuid,p_changes jsonb default null,p_reason text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  member finance.reimbursement_members;
  change_row jsonb;
  r finance.expense_resolutions;
  saved finance.expense_resolutions;
  review jsonb;
  target record;
  patch jsonb;
  doc jsonb;
  alloc jsonb;
  bank finance.bank_transactions;
  voucher finance.vouchers;
  old_lines jsonb;
  old_org text:=current_setting('finance.legacy_expense_command_org',true);
  old_id text:=current_setting('finance.legacy_expense_command_id',true);
  old_voucher text:=current_setting('finance.accounting_voucher',true);
  run_id uuid:=gen_random_uuid();
  month_start date;
  split_line jsonb;
  split_items jsonb;
  is_split boolean;
begin
  member:=finance.workflow_actor(p_org,p_actor,'ADMIN');
  if not exists(select 1 from core.organizations where id=p_org and status='active') then raise exception '비활성 조합입니다.'; end if;
  if p_changes is null then
    return (select coalesce(jsonb_agg(finance.operating_check_2026(e) order by e.approval_status,e.resolution_no,e.id),'[]')
      from finance.expense_resolutions e where e.organization_id=p_org and e.deleted_at is null
      and extract(year from finance.expense_vat_month(e))=2026);
  end if;
  if jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes) not between 1 and 500
    or coalesce(length(btrim(p_reason)),0) not between 2 and 500 then raise exception '선택 문서와 전환 사유를 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  if not exists(select 1 from finance.operating_decision_2026 where organization_id=p_org and status='APPROVED'
    and activated_at is not null) then raise exception '예산 가결 및 계정 배분 확인 후 전환할 수 있습니다.'; end if;
  for change_row in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
    select * into r from finance.expense_resolutions where organization_id=p_org and id=change_row->>'id'
      and deleted_at is null for update;
    if not found or extract(year from finance.expense_vat_month(r)) is distinct from 2026 then raise exception '2026년 문서를 확인해 주세요.'; end if;
    perform 1 from finance.expense_authorization_bindings where organization_id=p_org and resolution_id=r.id for update;
    perform 1 from finance.expense_account_allocations where resolution_id=r.id order by id for update;
    perform 1 from finance.bank_transactions where organization_id=p_org and id in (select finance.vat_bank_ids(r)) order by id for update;
    perform 1 from finance.vouchers where organization_id=p_org and expense_resolution_id=r.id order by id for update;
    perform 1 from finance.voucher_lines where voucher_id in (select id from finance.vouchers where organization_id=p_org and expense_resolution_id=r.id) order by id for update;
    review:=finance.operating_check_2026(r);
    if review->>'blocked' is not null or review->>'stamp' is distinct from change_row->>'stamp' then
      raise exception '% · %',r.resolution_no,coalesce(review->>'blocked','문서가 변경되어 다시 조회해야 합니다.');
    end if;
    is_split:=jsonb_typeof(review->'split')='array';
    if is_split and ((change_row->>'pos')::int is distinct from 14 or change_row->>'budgetId' is not null) then
      raise exception '사무용품비와 소모품비의 기존 배분을 유지해야 합니다.';
    end if;
    select m.*,b.budget_item,s.name account,d.name detail into target
      from finance.operating_mapping_2026 m join approval.budgets b on b.id=m.budget_id and b.organization_id=p_org
      join finance.account_subjects s on s.id=m.account_id and s.organization_id=p_org and s.is_active
      join finance.expense_detail_items d on d.id=m.detail_id and d.budget_id=b.id and d.is_active
      join finance.operating_chart_2026() c on c.pos=m.pos and c.code=b.budget_code and s.name=c.account
      join finance.account_subject_budget_links l on l.organization_id=p_org and l.budget_id=b.id and l.account_subject_id=s.id and l.status='ACTIVE'
      where m.organization_id=p_org and m.pos=(change_row->>'pos')::int
        and m.budget_id=case when is_split then (review#>>'{split,0,budgetId}')::uuid else (change_row->>'budgetId')::uuid end
        and s.subject_type='지출' and s.normal_balance='차변' and d.status='CONFIRMED'
        and b.fiscal_year=2026 and b.mapping_status='CONFIRMED' for share of b,s,d,l;
    if not found or (r.budget_id is not null and r.budget_id<>target.budget_id) then
      raise exception '기존 승인 예산과 같은 계정 배분을 선택해 주세요.';
    end if;
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',r.id,true);
    month_start:=finance.expense_vat_month(r);
    patch:=jsonb_build_object('accountTitle',target.account,'budgetItem',target.budget_item);
    doc:=r.resolution_data||jsonb_build_object('representativeAccountTitle',target.account,
      'correctedAccountSubjectId',target.account_id,'expenseDetailId',target.detail_id,'operationExpenseDetail',target.detail,
      'budgetId',target.budget_id,'budgetMonth',month_start,'budgetItem',target.budget_item,
      'operatingTransition2026',run_id,'correctionRevision',coalesce((r.resolution_data->>'correctionRevision')::int,0)+1,
      'history',coalesce(nullif(r.resolution_data->'history','null'),'[]')||jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'actionType','UPDATED','actionLabel','2026년 운영비 계정 전환','actorName',member.display_name,
        'actionAt',to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),'comment',p_reason,'actorTitle','',
        'changes',jsonb_build_array(jsonb_build_object('label','계정과목 · 세목','before',coalesce(review->>'account','미연결'),
          'after',target.account||' · '||target.detail)))));
    if is_split then
      split_items:='[]';
      for split_line in select value from jsonb_array_elements(review->'split') loop
        select i||jsonb_build_object('accountTitle',target.account,'budgetItem',b.budget_item,
            'budgetId',b.id,'expenseDetailId',d.id,'operationExpenseDetail',d.name) into strict alloc
          from jsonb_array_elements(doc->'accountAllocations') i
          join finance.operating_mapping_2026 m on m.organization_id=p_org and m.pos=14 and m.account_id=target.account_id
            and m.budget_id=(split_line->>'budgetId')::uuid
          join approval.budgets b on b.id=m.budget_id and b.organization_id=p_org and b.mapping_status='CONFIRMED'
          join finance.expense_detail_items d on d.id=m.detail_id and d.budget_id=b.id and d.is_active and d.status='CONFIRMED'
          join finance.account_subject_budget_links l on l.budget_id=b.id and l.organization_id=p_org
            and l.account_subject_id=m.account_id and l.status='ACTIVE'
          where i->>'id'=split_line->>'id' for share of b,d,l;
        update finance.expense_account_allocations set account_title=target.account,budget_item=alloc->>'budgetItem',
          allocation_data=alloc,updated_at=now() where resolution_id=r.id and id=alloc->>'id' and amount=(alloc->>'amount')::numeric;
        if not found then raise exception '배분 원본이 변경되었습니다.'; end if;
        split_items:=split_items||jsonb_build_array(alloc);
      end loop;
      doc:=(doc-'budgetId'-'expenseDetailId')||jsonb_build_object('accountAllocations',split_items,'budgetItem',target.account);
    elsif r.budget_id is null then
      doc:=doc||jsonb_build_object('budgetSnapshot',coalesce(nullif(doc->'budgetSnapshot','null'),'{}')
        ||jsonb_build_object('budgetId',target.budget_id,'budgetPeriod',to_char(month_start,'YYYY-MM'),
          'calculationBasis',target.budget_item,'currentRequestAmount',r.total_payment_amount));
    end if;
    alloc:=doc->'accountAllocations'->0;
    if not is_split and (doc->>'resolutionType'='SINGLE' or alloc is not null) then
      alloc:=coalesce(alloc,jsonb_build_object('id',gen_random_uuid(),'description','','amount',r.total_payment_amount::text))||patch;
      insert into finance.expense_account_allocations(id,resolution_id,account_title,budget_item,amount,description,allocation_data)
        values(alloc->>'id',r.id,target.account,target.budget_item,r.total_payment_amount,alloc->>'description',alloc)
        on conflict(id) do update set account_title=excluded.account_title,budget_item=excluded.budget_item,
          allocation_data=excluded.allocation_data,updated_at=now() where expense_account_allocations.resolution_id=r.id;
      if not found then raise exception '배분 원본을 확인해 주세요.'; end if;
      doc:=doc||jsonb_build_object('accountAllocations',jsonb_build_array(alloc));
    end if;
    if doc->>'resolutionType'='BATCH' then
      doc:=jsonb_set(doc,'{expenseItems}',(select jsonb_agg(i||patch order by ord)
        from jsonb_array_elements(doc->'expenseItems') with ordinality a(i,ord)));
      update finance.expense_resolution_items set item_data=item_data||patch,updated_at=now()
        where resolution_id=r.id and item_kind='BATCH';
      update finance.expense_detail_transactions set account_title=target.account,updated_at=now()
        where resolution_id=r.id and deleted_at is null;
      if jsonb_typeof(doc->'pettyCashTransactions')='array' then
        doc:=jsonb_set(doc,'{pettyCashTransactions}',coalesce((select jsonb_agg(i||jsonb_build_object(
          'accountTitle',target.account) order by ord) from jsonb_array_elements(doc->'pettyCashTransactions') with ordinality a(i,ord)),'[]'));
      end if;
    end if;
    for bank in select * from finance.bank_transactions where organization_id=p_org and id in (select finance.vat_bank_ids(r)) loop
      if bank.confirmed_account_subject_id is distinct from target.account_id or bank.classification_status<>'CONFIRMED' then
        perform finance.save_bank_transaction_review(p_org,p_actor,bank.id,target.account_id,bank.classification_note,'CONFIRM');
      end if;
    end loop;
    for voucher in select * from finance.vouchers where organization_id=p_org and expense_resolution_id=r.id
      and deleted_at is null and approval_status is distinct from '취소' loop
      select jsonb_agg(to_jsonb(vl) order by vl.id) into old_lines from finance.voucher_lines vl where voucher_id=voucher.id;
      perform set_config('finance.accounting_voucher',voucher.id::text,true);
      update finance.voucher_lines set account_subject_id=target.account_id where voucher_id=voucher.id
        and debit_amount>0 and account_subject_id is distinct from target.account_id;
      if found then
        update finance.vouchers set updated_at=now() where id=voucher.id;
        update finance.workflow_voucher_controls set lock_version=lock_version+1,updated_at=now(),updated_by=p_actor
          where organization_id=p_org and voucher_id=voucher.id;
        insert into finance.workflow_events(organization_id,actor_id,entity_id,action,reason,before_data,after_data)
          values(p_org,p_actor,voucher.id,'ACCOUNTING_ACCOUNT_CORRECTION',p_reason,
            jsonb_build_object('lines',old_lines),jsonb_build_object('accountId',target.account_id,'run',run_id));
      end if;
    end loop;
    perform set_config('finance.accounting_voucher',coalesce(old_voucher,''),true);
    update finance.expense_resolutions set resolution_data=doc,budget_id=case when not is_split then target.budget_id end,
      budget_month=month_start,expense_detail_id=case when not is_split then target.detail_id end,updated_at=now()
      where id=r.id and organization_id=p_org returning * into saved;
    if row(saved.approval_status,saved.payment_status,saved.actual_paid_amount,saved.total_payment_amount,saved.resolution_data->'approvalLine')
      is distinct from row(r.approval_status,r.payment_status,r.actual_paid_amount,r.total_payment_amount,r.resolution_data->'approvalLine')
      then raise exception '결재 또는 지급 내역이 변경되어 취소했습니다.'; end if;
    if is_split then
      if (select count(*) from finance.official_split_expense_budget_lines(saved))<>2 then
        raise exception '전환 후 예산별 집계가 일치하지 않습니다.';
      end if;
      for split_line in select value from jsonb_array_elements(review->'split') loop
        perform finance.assert_annual_budget_capacity(p_org,(split_line->>'budgetId')::uuid);
      end loop;
    end if;
    update finance.expense_authorization_bindings set version=version+1 where resolution_id=r.id and organization_id=p_org;
    insert into finance.reimbursement_audit(organization_id,actor_id,action,reason,before_data,after_data)
      values(p_org,p_actor,'OPERATING_2026_RESOLUTION',p_reason,to_jsonb(r),jsonb_build_object('run',run_id,'id',r.id,'data',doc));
  end loop;
  perform set_config('finance.legacy_expense_command_org',coalesce(old_org,''),true);
  perform set_config('finance.legacy_expense_command_id',coalesce(old_id,''),true);
  return jsonb_build_object('run',run_id,'count',jsonb_array_length(p_changes));
end $$;

revoke all on function finance.operating_check_2026(finance.expense_resolutions),finance.transition_resolutions_2026(uuid,uuid,jsonb,text)
  from public,anon,authenticated;
grant execute on function finance.operating_check_2026(finance.expense_resolutions),finance.transition_resolutions_2026(uuid,uuid,jsonb,text)
  to service_role;
notify pgrst,'reload schema';
