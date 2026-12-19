-- Extend the existing reviewer-only operation in place. Keep its permissions,
-- idempotency, source/version locks, budget refresh and audit trail intact.
do $migration$
declare
  original text:=pg_get_functiondef('finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)'::regprocedure);
  signature constant text:=$a$'classification','bank','banks'] <> '{}'$a$;
  boundary constant text:=$a$  if p_patch ? 'classification' then
    for snapshot in select value$a$;
  allocation_update constant text:='allocation_data=excluded.allocation_data,updated_at=excluded.updated_at';
  amendment constant text:=$code$  -- The explicit postage preview includes generated descriptions which the
  -- ordinary item-name editor intentionally leaves untouched.
  if p_patch ? 'postage' then
    if p_patch->'postage' is distinct from 'true'::jsonb
      or not (p_patch ? 'classification') or jsonb_typeof(bank) is distinct from 'array'
      or item_group<>'expenseItems' or source.expense_kind is distinct from 'BANK_POST_APPROVAL'
      or finance.operating_account_2026(source) is distinct from '도서인쇄비'
      or before_data->>'representativeAccountTitle' is distinct from '통신비'
      or after_data->>'subject' is distinct from replace(before_data->>'subject','통신비','우편발송비')
      or after_data->>'reason' is distinct from replace(before_data->>'reason','통신비','우편발송비')
      then raise exception '우편발송비 보완 대상을 다시 확인해 주세요.'; end if;
    if classification.account_name is distinct from '도서인쇄비'
      or classification.budget_name is distinct from '일반운영비>도서인쇄비'
      or classification.detail_name is distinct from '인쇄·우편비'
      then raise exception '우편발송비 예산 연결이 변경되었습니다.'; end if;

    for item_row in select value from jsonb_array_elements(after_data->'expenseItems') loop
      item_id:=item_row->>'id';
      if item_row->>'accountTitle' is distinct from '통신비'
        or regexp_replace(item_row->>'vendorName','[[:space:]]','','g') is distinct from '우정사업본부(우체국)'
        or item_row->>'description' is distinct from ((item_row->>'expenseDate')||' 통신비 원본 연결')
        or not exists(select from finance.bank_transactions b where b.organization_id=p_org
          and b.id=(item_row->>'bankTransactionId')::uuid and b.deleted_at is null and b.withdrawal_amount>0
          and regexp_replace(b.description,'[[:space:]]','','g')='우정사업본부(우체국)')
        then raise exception '우체국 출금과 원본 내역을 다시 확인해 주세요.'; end if;
      next_value:=(item_row->>'expenseDate')||' 우편발송비 원본 연결';
      update finance.expense_resolution_items set item_data=item_data||jsonb_build_object('description',next_value),
        updated_at=changed_at where resolution_id=p_id and id=item_id and item_kind='BATCH'
          and item_data->>'description'=item_row->>'description';
      if not found then raise exception '출금 내역이 변경되었습니다. 다시 열어 주세요.'; end if;
      changes:=changes||jsonb_build_array(jsonb_build_object('label', (item_row->>'itemNo')||'행 내역',
        'before',item_row->>'description','after',next_value));
    end loop;
    after_data:=jsonb_set(after_data,'{expenseItems}',(
      select jsonb_agg(item||jsonb_build_object('description',(item->>'expenseDate')||' 우편발송비 원본 연결') order by ord)
      from jsonb_array_elements(after_data->'expenseItems') with ordinality as rows(item,ord)));
    -- Only update exact copies of the generated purpose, never free-form notes.
    if before_data#>>'{accountAllocations,0,description}'=before_data->>'reason' then
      after_data:=jsonb_set(after_data,'{accountAllocations,0,description}',after_data->'reason');
      changes:=changes||jsonb_build_array(jsonb_build_object('label','계정별 적요',
        'before',before_data->>'reason','after',after_data->>'reason'));
    end if;
    if before_data->'directExpenseReasons'=jsonb_build_array(before_data->>'reason') then
      after_data:=jsonb_set(after_data,'{directExpenseReasons}',jsonb_build_array(after_data->>'reason'));
    end if;
  end if;

$code$;
  revised text;
begin
  if strpos(original,signature)=0 or strpos(original,boundary)=0 or strpos(original,allocation_update)=0
    or strpos(original,'finance.assert_expense_accounting_reviewer(source,p_actor)')=0 then
    raise exception 'Unexpected accounting review function version';
  end if;
  revised:=replace(original,signature,$a$'classification','bank','banks','postage'] <> '{}'$a$);
  revised:=replace(revised,boundary,amendment||boundary);
  revised:=replace(revised,allocation_update,
    $a$description=case when p_patch ? 'postage' then excluded.description else expense_account_allocations.description end,
          $a$||allocation_update);
  execute revised;
end $migration$;
