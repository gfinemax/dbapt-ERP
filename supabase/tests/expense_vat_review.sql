-- Pure calculation and access contract. No business documents are modified.
begin;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  doc jsonb:='{"resolutionType":"SINGLE","singleItems":[
    {"totalAmount":11000,"supplyAmount":10000,"vatAmount":1000,"taxCategory":"TAXABLE","vatMode":"INCLUDED"},
    {"totalAmount":3000,"supplyAmount":3000,"vatAmount":0,"taxCategory":"NO_VAT","vatMode":"EXEMPT"}]}';
begin
  if finance.expense_input_vat(doc,a,14000) is distinct from 1000 then raise exception 'mixed purchase'; end if;
  if finance.expense_input_vat(doc,a,14001) is not null then raise exception 'bank mismatch'; end if;
  if finance.expense_input_vat(doc#-'{singleItems,1,vatMode}',a,14000) is not null then raise exception 'legacy zero'; end if;
  if finance.expense_input_vat(jsonb_set(doc,'{singleItems,0,taxCategory}','"NON_DEDUCTIBLE"'),a,14000) is distinct from 0 then raise exception 'non-deductible'; end if;
  doc:=jsonb_build_object('resolutionType','BATCH','expenseItems',jsonb_build_array(
    (doc#>'{singleItems,0}')||jsonb_build_object('bankTransactionId',a),
    (doc#>'{singleItems,1}')||jsonb_build_object('bankTransactionId',b)));
  if finance.expense_input_vat(doc,a,11000) is distinct from 1000 or finance.expense_input_vat(doc,b,3000) is distinct from 0
    then raise exception 'wrong allocation'; end if;
  if has_function_privilege('authenticated','finance.review_expense_vat(uuid,uuid,jsonb,text)','EXECUTE')
    or has_function_privilege('anon','finance.configure_expense_vat(uuid,uuid,date)','EXECUTE')
    or has_table_privilege('authenticated','finance.expense_vat_reviews','SELECT') then raise exception 'privileges'; end if;
end $$;
rollback;
