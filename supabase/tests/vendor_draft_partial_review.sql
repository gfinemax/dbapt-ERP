-- Read-only checks. No changes to user drafts, account mappings, approvals or vendor rules.
do $test$
declare
  initial jsonb := '{"expenseType":"운영비","resolutionType":"SINGLE","operationExpenseDetail":"기타",
    "representativeAccountTitle":"운영비","budgetItem":"","accountAllocations":[{"accountTitle":"운영비","budgetItem":""}]}';
  patch jsonb;
  rpc regprocedure;
begin
  if not finance.vendor_draft_has_default_detail(initial) then
    raise exception 'Expected the untouched operating placeholder to be replaceable';
  end if;
  for patch in select value from jsonb_array_elements('[
    {"expenseType":"사업비"}, {"resolutionType":"MULTIPLE"}, {"operationExpenseDetail":"도서인쇄비"},
    {"representativeAccountTitle":"여비교통비"}, {"accountAllocations":[{"accountTitle":"복리후생비"}]},
    {"correctedAccountSubjectId":"confirmed"}, {"budgetId":"linked"}, {"expenseDetailId":"linked"},
    {"accountAllocations":[{"expenseDetailId":"explicit"}]}, {"budgetSnapshot":{"budgetId":"linked"}},
    {"budgetItem":"기타비용"}, {"accountAllocations":[{"budgetItem":"기타비용"}]}
  ]'::jsonb) loop
    if finance.vendor_draft_has_default_detail(initial||patch) then
      raise exception 'An explicit classification was mistaken for the placeholder: %',patch;
    end if;
  end loop;
  foreach rpc in array array[
    'finance.vendor_draft_has_default_detail(jsonb)'::regprocedure,
    'finance.classify_vendor_draft_batch(uuid,uuid,date,date,jsonb,text[])'::regprocedure,
    'finance.classify_vendor_drafts_checked(uuid,uuid,date,date,jsonb,text[])'::regprocedure,
    'finance.classify_vendor_drafts(uuid,uuid,date,date,jsonb,text[])'::regprocedure
  ] loop
    if has_function_privilege('anon',rpc,'EXECUTE') or has_function_privilege('authenticated',rpc,'EXECUTE')
      or not has_function_privilege('service_role',rpc,'EXECUTE') then
      raise exception 'Unexpected vendor classification privileges for %',rpc;
    end if;
  end loop;
end $test$;
