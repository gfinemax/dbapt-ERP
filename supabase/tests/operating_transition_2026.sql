-- Run against a disposable database. The pre-meeting run must reject a decision.
begin;
do $$
declare
  org uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid();
  reader uuid:=gen_random_uuid();
  budget uuid;
  args jsonb:='{"confirmed":true,"minutes":"https://example.org/meeting/11","reference":"test-11"}';
  changes jsonb;
  doc_id text:=gen_random_uuid()::text;
  result jsonb;
  acct uuid:=gen_random_uuid();
  tx1 uuid:=gen_random_uuid();
  tx2 uuid:=gen_random_uuid();
  v1 uuid:=gen_random_uuid();
  v2 uuid:=gen_random_uuid();
  paid_id text:=gen_random_uuid()::text;
  split_id text:=gen_random_uuid()::text;
  parts jsonb;
begin
  if has_function_privilege('authenticated','finance.operating_2026(uuid,uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','finance.transition_resolutions_2026(uuid,uuid,jsonb,text)','EXECUTE')
    then raise exception 'browser access'; end if;
  insert into core.organizations(id,name,status) values(org,'2026 transition fixture','active');
  insert into auth.users(id) values(admin_id),(reader);
  insert into finance.reimbursement_members(organization_id,user_id,display_name,permissions,active)
    values(org,admin_id,'Administrator',array['ADMIN'],true),(org,reader,'Reader',array['APPROVE'],true);
  insert into approval.budget_plan_versions(id,organization_id,fiscal_year,revision,status,title,created_by)
    values(gen_random_uuid(),org,2026,1,'ACTIVE','Original',admin_id);
  insert into approval.budgets(id,organization_id,fiscal_year,budget_item,budget_code,approved_amount,monthly_amount,mapping_status)
    select gen_random_uuid(),org,2026,case code when 'OPERATING-SUPPLIES' then '일반운영비>사무용품비'
      when 'OPERATING-CONSUMABLE' then '일반운영비>소모품비' else code end,code,base,base/12,'CONFIRMED'
    from (select code,sum(amount)-case code when 'LABOR-STAFF' then 7200000 when 'LABOR-BONUS' then 2400000 else 0 end base
      from finance.operating_chart_2026() group by code) old_budget;
  begin
    perform finance.operating_2026(org,reader,'PREPARE');
    raise exception 'permission check failed';
  exception when others then if sqlerrm not like '%권한%' then raise; end if; end;
  result:=finance.operating_2026(org,admin_id,'READ');
  if result#>>'{decision,status}' is not null or jsonb_typeof(result->'decision') is distinct from 'object'
    or jsonb_array_length(result->'chart')<>24 then raise exception 'initial state'; end if;
  perform finance.operating_2026(org,admin_id,'PREPARE');
  result:=finance.operating_2026(org,admin_id,'READ');
  if result#>>'{decision,status}'<>'PENDING' or (result->>'total')::numeric<>242254968
    or (select count(distinct pos) from finance.operating_chart_2026())<>23
    or (select count(distinct account) from finance.operating_chart_2026())<>17 then raise exception 'proposal mismatch'; end if;
  begin
    perform finance.operating_2026(org,admin_id,'ACTIVATE',args);
    raise exception 'early activation succeeded';
  exception when others then if sqlerrm not like '%가결%' then raise; end if; end;
  begin
    perform finance.operating_2026(org,admin_id,'APPROVE',args-'minutes');
    raise exception 'missing minutes accepted';
  exception when others then if sqlerrm not like '%의사록%' then raise; end if; end;
  if (now() at time zone 'Asia/Seoul')::date<date '2026-12-26' then
    begin
      perform finance.operating_2026(org,admin_id,'APPROVE',args);
      raise exception 'early approval succeeded';
    exception when others then if sqlerrm not like '%의사록%' then raise; end if; end;
    return;
  end if;
  begin
    perform finance.operating_2026(org,admin_id,'REJECT',args);
    if exists(select 1 from approval.budget_adjustments where organization_id=org)
      or (finance.operating_2026(org,admin_id,'READ')#>>'{decision,status}')<>'REJECTED' then raise exception 'rejection failed'; end if;
    raise exception 'undo rejection' using errcode='Z0001';
  exception when sqlstate 'Z0001' then null; end;
  perform finance.operating_2026(org,admin_id,'APPROVE',args);
  begin
    perform finance.operating_2026(org,admin_id,'APPROVE',args);
    raise exception 'duplicate approval';
  exception when others then if sqlerrm not like '%의사록%' then raise; end if; end;
  select id into budget from approval.budgets where organization_id=org and budget_code='LABOR-STAFF';
  if approval.budget_adjustment_net(budget,'2026-06-01')<>0
    or approval.budget_adjustment_net(budget,'2026-07-01')<>1200000
    or approval.budget_adjustment_net(budget,null)<>7200000
    or (finance.operating_2026(org,admin_id,'READ')->>'total')::numeric<>251854968
    or (select sum(approved_amount) from approval.budgets where organization_id=org)<>242254968
    then raise exception 'wrong adjustments'; end if;
  perform finance.operating_2026(org,admin_id,'ACTIVATE','{"confirmed":true}');
  if (select count(*) from finance.operating_print_2026(org,admin_id))<>23
    or (select sum(annual) from finance.operating_print_2026(org,admin_id))<>251854968
    or not exists(select 1 from finance.operating_print_2026(org,admin_id) where label='인건비 > 급여 > 직원'
       and months[6]=2300000 and months[7]=3500000 and annual=34800000)
    then raise exception 'monthly report failed'; end if;
  if (select count(*) from finance.operating_mapping_2026 where organization_id=org)<>24 then raise exception 'mapping missing'; end if;
  select id into budget from approval.budgets where organization_id=org and budget_code='OPERATING-COMM';
  insert into finance.expense_resolutions(id,organization_id,resolution_no,subject,author_label,current_approver_label,
    approval_status,payment_status,total_payment_amount,actual_expense_date,budget_month,budget_id,resolution_data)
    values(doc_id,org,'OP26-TEST','Test','Author','Reviewer','승인대기','지급전',100,'2026-07-15','2026-07-01',budget,
      jsonb_build_object('id',doc_id,'approvalStatus','승인대기','paymentStatus','지급전','resolutionType','SINGLE',
        'totalPaymentAmount',100,'budgetItem','OPERATING-COMM','approvalLine','[{"status":"승인완료"}]'::jsonb));
  result:=finance.transition_resolutions_2026(org,admin_id)->0;
  changes:=jsonb_build_array(jsonb_build_object('id',doc_id,'budgetId',budget,'pos',17,'stamp',result->>'stamp'));
  begin
    perform finance.transition_resolutions_2026(org,admin_id,jsonb_set(changes,'{0,stamp}','"stale"'),'stale');
    raise exception 'stale update';
  exception when others then if sqlerrm not like '%다시 조회%' then raise; end if; end;
  begin
    perform finance.transition_resolutions_2026(org,admin_id,changes||changes,'rollback check');
    raise exception 'duplicate transition';
  exception when others then if sqlerrm not like '%전환 완료%' then raise; end if; end;
  if exists(select 1 from finance.expense_account_allocations where resolution_id=doc_id) then raise exception 'partial write'; end if;
  perform finance.transition_resolutions_2026(org,admin_id,changes,'test');
  if not exists(select 1 from finance.expense_resolutions where id=doc_id and approval_status='승인대기'
    and total_payment_amount=100 and resolution_data#>>'{approvalLine,0,status}'='승인완료'
    and resolution_data->>'representativeAccountTitle'='통신비') then raise exception 'history changed'; end if;
  -- Paid batch with one approved and one pending voucher. Both must be checked against
  -- their own withdrawal. A change after preview must invalidate the whole selection.
  insert into finance.bank_accounts(id,organization_id,bank_name,account_name,account_no,account_type,usage_status)
    values(acct,org,'Bank','Account',org::text,'운영계좌','사용');
  insert into finance.bank_transactions(id,organization_id,bank_account_id,transacted_at,description,withdrawal_amount,deposit_amount,classification_status)
    values(tx1,org,acct,'2026-08-10','first',100,0,'UNREVIEWED'),(tx2,org,acct,'2026-08-11','second',200,0,'UNREVIEWED');
  insert into finance.expense_resolutions(id,organization_id,resolution_no,subject,author_label,approval_status,payment_status,
    total_payment_amount,actual_paid_amount,actual_expense_date,budget_month,budget_id,expense_kind,resolution_data)
    values(paid_id,org,'OP26-PAID','Batch','Author','승인완료','지급완료',300,300,'2026-08-11','2026-08-01',budget,'BANK_POST_APPROVAL',
      jsonb_build_object('id',paid_id,'approvalStatus','승인완료','paymentStatus','지급완료','resolutionType','BATCH',
        'totalPaymentAmount',300,'budgetItem','OPERATING-COMM','approvalLine','[{"status":"승인완료"}]'::jsonb,
        'expenseItems',jsonb_build_array(
          jsonb_build_object('id','a','bankTransactionId',tx1,'totalAmount',100,'accountTitle','Old','expenseDate','2026-08-10'),
          jsonb_build_object('id','b','bankTransactionId',tx2,'totalAmount',200,'accountTitle','Old','expenseDate','2026-08-11'))));
  insert into finance.vouchers(id,organization_id,voucher_no,voucher_date,approval_status,expense_resolution_id,bank_transaction_id)
    values(v1,org,'OP26-v1','2026-08-10','승인완료',paid_id,tx1),(v2,org,'OP26-v2','2026-08-11','승인대기',paid_id,tx2);
  insert into finance.voucher_lines(id,voucher_id,description,debit_amount,credit_amount,sort_order)
    values(gen_random_uuid(),v1,'D1',100,0,1),(gen_random_uuid(),v1,'C1',0,100,2),
      (gen_random_uuid(),v2,'D2',200,0,1),(gen_random_uuid(),v2,'C2',0,200,2);
  select x into result from jsonb_array_elements(finance.transition_resolutions_2026(org,admin_id)) x where x->>'id'=paid_id;
  if result->>'blocked' is not null then raise exception 'unexpected block %',result; end if;
  changes:=jsonb_build_array(jsonb_build_object('id',paid_id,'budgetId',budget,'pos',17,'stamp',result->>'stamp'));
  begin
    update finance.voucher_lines set credit_amount=199 where voucher_id=v2 and credit_amount>0;
    perform finance.transition_resolutions_2026(org,admin_id,changes,'mismatched voucher');
    raise exception 'bad voucher accepted';
  exception when others then if sqlerrm not like '%전표별%' then raise; end if; end;
  perform finance.transition_resolutions_2026(org,admin_id,changes,'paid batch');
  if (select count(*) from finance.voucher_lines l join finance.account_subjects s on s.id=l.account_subject_id
      where l.voucher_id in (v1,v2) and l.debit_amount>0 and s.name='통신비')<>2
    or exists(select 1 from finance.voucher_lines where voucher_id in (v1,v2) and credit_amount>0 and account_subject_id is not null)
    or (select count(*) from finance.bank_transactions where id in (tx1,tx2) and classification_status='CONFIRMED')<>2
    or not exists(select 1 from finance.expense_resolutions where id=paid_id and approval_status='승인완료'
      and payment_status='지급완료' and actual_paid_amount=300 and total_payment_amount=300
      and resolution_data#>>'{expenseItems,1,accountTitle}'='통신비' and resolution_data#>>'{approvalLine,0,status}'='승인완료')
    then raise exception 'payment, debit or approval mismatch'; end if;
  parts:=jsonb_build_array(
    jsonb_build_object('id',gen_random_uuid(),'budgetItem','운영비 > 사무용품비','amount','4000','accountTitle','운영비'),
    jsonb_build_object('id',gen_random_uuid(),'budgetItem','운영비 > 소모품비','amount','1000','accountTitle','운영비'));
  insert into finance.expense_resolutions(id,organization_id,resolution_no,subject,author_label,approval_status,payment_status,
    total_payment_amount,budget_month,expense_kind,resolution_data)
    values(split_id,org,'OP26-SPLIT','Split','Author','승인대기','지급전',5000,'2026-07-01','GENERAL',
      jsonb_build_object('id',split_id,'approvalStatus','승인대기','paymentStatus','지급전','resolutionType','SINGLE',
        'totalPaymentAmount',5000,'accountAllocations',parts,'approvalLine','[]'::jsonb));
  insert into finance.expense_account_allocations(id,resolution_id,account_title,budget_item,amount,allocation_data)
    select a->>'id',split_id,'운영비',a->>'budgetItem',(a->>'amount')::numeric,a from jsonb_array_elements(parts) a;
  select x into result from jsonb_array_elements(finance.transition_resolutions_2026(org,admin_id)) x where x->>'id'=split_id;
  if result->>'blocked' is not null or jsonb_array_length(result->'split')<>2 then raise exception 'split blocked %',result; end if;
  changes:=jsonb_build_array(jsonb_build_object('id',split_id,'budgetId',null,'pos',14,'stamp',result->>'stamp'));
  perform finance.transition_resolutions_2026(org,admin_id,changes,'preserve split');
  if (select count(*) from finance.expense_resolutions r cross join lateral finance.official_split_expense_budget_lines(r) s
    join approval.budgets b on b.id=s.budget_id where r.id=split_id and r.budget_id is null
      and ((b.budget_code='OPERATING-SUPPLIES' and s.amount=4000) or (b.budget_code='OPERATING-CONSUMABLE' and s.amount=1000)))<>2
    then raise exception 'split was redistributed'; end if;
end $$;
rollback;
