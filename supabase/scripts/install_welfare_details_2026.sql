-- Run once with app.operating_org set locally in the same transaction.
-- A reviewed batch, not a standing rule for rewriting signed documents.
do $welfare$
declare
  org constant uuid:=current_setting('app.operating_org')::uuid;
  budget uuid;
  drink uuid;
  meal uuid;
  r record;
  before_doc jsonb;
  after_doc jsonb;
  changes jsonb;
  old_item text;
  new_item text;
  affected integer:=0;
  total numeric:=0;
  changed_at constant timestamptz:=now();
begin
  perform pg_advisory_xact_lock(hashtextextended(org::text,739));
  select b.id,d.id into strict budget,meal from approval.budgets b
    join finance.expense_detail_items d on d.budget_id=b.id
    where b.organization_id=org and b.fiscal_year=2026 and b.budget_item='복리후생비'
      and b.mapping_status='CONFIRMED' and d.is_active and d.status='CONFIRMED'
      and d.code='WELFARE-MEAL' and d.name='식대·간식비' for update of d;
  insert into finance.expense_detail_items
    (budget_id,code,group_name,name,status,quick_expense_eligible,aliases,sort_order,is_active)
  values
    (budget,'WELFARE-DRINK','복리후생비','음료','CONFIRMED',false,'{커피,생수,음료,홍차,녹차}',101,true),
    (budget,'WELFARE-SNACK','복리후생비','간식','CONFIRMED',false,'{간식,다과,빵,과자,과일}',102,true);
  update finance.expense_detail_items set aliases=array_remove(aliases,'간식'),updated_at=changed_at where id=meal;
  select id into strict drink from finance.expense_detail_items where budget_id=budget and code='WELFARE-DRINK';

  -- Lock the original version and amount as well as the one-to-one bank link.
  -- 0174 has explicit purchase information. No convenience-store merchant rule.
  for r in
    select e.*,b.description as merchant,finance.operating_account_2026(e)='복리후생비' as had_projection
    from (values
      ('0124',2,20000),('0174',6,24000),('0183',5,7300),('0185',4,13400),
      ('0194',4,4000),('0196',4,6000),('0212',4,7800),('0222',4,3400),
      ('0231',4,8900),('0241',4,6000),('0244',4,12700),('0246',4,2800),
      ('0247',4,15900),('0253',4,5200)
    ) x(num,rev,amount)
    join finance.expense_resolutions e on e.organization_id=org and e.resolution_no='지결-2026-'||x.num
    join finance.expense_authorization_bindings ab on ab.organization_id=org and ab.resolution_id=e.id and ab.version=x.rev
    join finance.bank_transactions b on b.organization_id=org and b.id=e.bank_transaction_id
    join finance.account_subjects s on s.organization_id=org and s.id=b.confirmed_account_subject_id
    where e.deleted_at is null and e.expense_kind='BANK_POST_APPROVAL' and e.approval_document_id is null
      and e.total_payment_amount=x.amount and e.voucher_status is null
      and e.resolution_data->>'resolutionType'='SINGLE' and jsonb_array_length(e.resolution_data->'singleItems')=1
      and jsonb_array_length(e.resolution_data->'accountAllocations')=1
      and e.resolution_data->>'vendorName'=b.description and e.resolution_data->>'subject'=e.subject
      and b.deleted_at is null and b.superseded_by_batch_id is null and b.withdrawal_amount=x.amount and b.deposit_amount=0
      and b.classification_status='CONFIRMED' and s.name in ('복리후생비','복리후생비(식대)')
      and (select count(*) from finance.vat_bank_ids(e))=1
      and not exists(select from finance.vouchers v where v.organization_id=org and v.deleted_at is null
        and (v.expense_resolution_id=e.id or v.bank_transaction_id=b.id))
      and not exists(select from finance.reimbursement_periods p where p.organization_id=org and p.status='CLOSED'
        and p.month in (e.budget_month,date_trunc('month',e.accounting_date)::date))
      and ((x.num='0124' and e.approval_status='작성중' and e.budget_id is null and e.expense_detail_id is null
            and e.resolution_data->>'budgetItem'='예산 미편성 > 복리후생비(식대)')
        or (x.num<>'0124' and e.approval_status='승인대기' and e.budget_id=budget and e.expense_detail_id=meal
            and e.resolution_data->>'operationExpenseDetail'='식대·간식비'
            and e.resolution_data#>>'{budgetSnapshot,budgetId}'=budget::text))
      and (x.num<>'0174' or e.subject='지에스25 뉴대방등용 · 커피믹스 구입')
      and finance.welfare_detail_code(concat_ws(' ',b.description,e.subject,e.resolution_data->>'reason',
        e.resolution_data#>>'{singleItems,0,itemName}',e.resolution_data->>'memo'),'')='WELFARE-DRINK'
    order by e.id for update of e,ab,b
  loop
    before_doc:=r.resolution_data;
    old_item:=before_doc#>>'{singleItems,0,itemName}';
    new_item:='복리후생비(음료) / '||r.merchant;
    if old_item is null or old_item not in ('복리후생비 / '||r.merchant,'복리후생비(식대) / '||r.merchant,new_item)
      or not exists(select from finance.expense_resolutions doc cross join lateral finance.review_debit_choices(doc) c
        where doc.id=r.id and c.budget_id=budget and c.detail_id=drink and c.account_name='복리후생비')
      then raise exception 'Review changed for %',r.resolution_no; end if;

    perform set_config('finance.legacy_expense_command_org',org::text,true);
    perform set_config('finance.legacy_expense_command_id',r.id,true);
    after_doc:=jsonb_set(before_doc,'{singleItems,0,itemName}',to_jsonb(new_item));
    changes:='[]'::jsonb;
    if old_item<>new_item then
      update finance.expense_resolution_items set item_data=jsonb_set(item_data,'{itemName}',to_jsonb(new_item)),updated_at=changed_at
        where resolution_id=r.id and item_kind='SINGLE' and id=before_doc#>>'{singleItems,0,id}' and item_data->>'itemName'=old_item;
      if not found then raise exception 'Item changed for %',r.resolution_no; end if;
      changes:=jsonb_build_array(jsonb_build_object('label','품목명','before',old_item,'after',new_item));
    end if;
    -- The unlinked July draft gets an item suggestion only. Its budget is
    -- reviewed separately through the normal draft workflow.
    if r.budget_id is not null then
      after_doc:=after_doc||jsonb_build_object('expenseDetailId',drink,'operationExpenseDetail','음료');
      changes:=changes||jsonb_build_array(jsonb_build_object('label','세부항목','before',before_doc->>'operationExpenseDetail','after','음료'));
    end if;
    after_doc:=after_doc||jsonb_build_object('history',coalesce(nullif(before_doc->'history','null'),'[]')||
      jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','복리후생비 세부항목 자동분류',
        'actorName','ERP 자동분류','actorTitle','','actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
        'comment',case when r.budget_id is null then '커피 전문점 거래로 음료 추천 · 예산 미연결 유지'
          when r.subject like '%커피믹스%' then '건명에 커피믹스 구입 명시' else '커피 전문점 거래내역 기준' end,
        'changes',changes)));
    update finance.expense_resolutions set resolution_data=after_doc,updated_at=changed_at,
      expense_detail_id=case when r.budget_id is not null then drink end
      where id=r.id and organization_id=org returning resolution_data into strict after_doc;
    if (after_doc-array['history','operationExpenseDetail','expenseDetailId','singleItems'])
      is distinct from (before_doc-array['history','operationExpenseDetail','expenseDetailId','singleItems'])
      then raise exception 'Unexpected field change for %',r.resolution_no; end if;
    update finance.expense_authorization_bindings set version=version+1 where organization_id=org and resolution_id=r.id;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,before_data,after_data)
      values(r.id,'WELFARE_DETAIL_2026','ERP 자동분류',before_doc,after_doc);
    -- Preserve only still-current account projections across this detail-only edit.
    if r.had_projection then
      update finance.operating_document_accounts_2026 a set stamp=finance.operating_account_stamp_2026(e)
      from finance.expense_resolutions e where a.organization_id=org and a.resolution_id=r.id and e.organization_id=org and e.id=r.id;
    end if;
    affected:=affected+1;
    total:=total+r.total_payment_amount;
  end loop;
  perform set_config('finance.legacy_expense_command_org','',true);
  perform set_config('finance.legacy_expense_command_id','',true);
  if affected<>14 or total<>137400 then raise exception 'Welfare review set changed (%, %)',affected,total; end if;
end $welfare$;
