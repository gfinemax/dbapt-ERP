-- Contract checks require no writes or specific organization data.
begin read only;
do $$
declare
  r finance.expense_resolutions;
  suggested jsonb;
begin
  if has_function_privilege('authenticated','finance.review_bank_context(finance.expense_resolutions)','EXECUTE')
    or has_function_privilege('anon','finance.review_debit_choices(finance.expense_resolutions)','EXECUTE')
    or has_function_privilege('authenticated','finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)','EXECUTE') then
    raise exception 'server role required';
  end if;
  r.expense_kind:='BANK_POST_APPROVAL';
  r.resolution_data:='{"resolutionType":"SINGLE","representativeAccountTitle":"수도광열비","singleItems":[
    {"id":"generated","itemName":"수도광열비 / 예제"},
    {"id":"manual","itemName":"업무차량 운행"},
    {"id":"prefix","itemName":"수도광열비 정산내역 확인"}]}';
  suggested:=finance.review_item_names(r,'여비교통비(주유)');
  if suggested is distinct from '{"generated":"여비교통비(주유) / 예제"}'::jsonb then
    raise exception 'unexpected item change %',suggested;
  end if;
  if finance.review_bank_context(r)->>'blockedReason' is null then raise exception 'missing withdrawal'; end if;
  r.bank_transaction_id:=gen_random_uuid();
  r.resolution_data:=r.resolution_data||jsonb_build_object('bankTransactions',jsonb_build_array(jsonb_build_object('id',gen_random_uuid())));
  if finance.review_bank_context(r)->>'blockedReason' is null then raise exception 'multiple withdrawals'; end if;
  r.expense_kind:='GENERAL';
  if finance.review_bank_context(r) is not null or finance.review_item_names(r,'여비교통비(주유)')<>'{}'::jsonb then
    raise exception 'non-bank documents must not change';
  end if;
end $$;
rollback;
