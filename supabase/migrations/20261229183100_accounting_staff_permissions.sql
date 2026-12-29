alter table finance.reimbursement_members
  drop constraint reimbursement_members_permissions_check,
  add constraint reimbursement_members_permissions_check
    check (permissions <@ array['ADMIN','ACCOUNTING','APPROVE','SENIOR','CLOSE','PAY','EXPENSE_EDIT']::text[]);

-- Verify the real organization membership before granting scoped accounting capabilities.
create function finance.accounting_workflow_actor(p_org uuid, p_actor uuid, p_permission text default null)
returns finance.reimbursement_members
language plpgsql stable security invoker set search_path = '' as $$
declare
  member finance.reimbursement_members;
begin
  member := finance.workflow_actor(p_org, p_actor);
  if p_permission is not null and not (
    member.permissions && array['ADMIN', p_permission]
    or ('ACCOUNTING'=any(member.permissions) and p_permission in ('ADMIN', 'APPROVE', 'PAY', 'EXPENSE_EDIT'))
  ) then
    raise exception '이 회계 업무를 처리할 권한이 없습니다.';
  end if;
  return member;
end;
$$;

revoke all on function finance.accounting_workflow_actor(uuid,uuid,text) from public, anon, authenticated;
grant execute on function finance.accounting_workflow_actor(uuid,uuid,text) to service_role;

-- Keep the existing state, version, approval-line, tenant and audit checks in each command.
-- The allowlist confines the new role to expense, payment and accounting routines.
do $migration$
declare
  signature text;
  original text;
  revised text;
  trust_signature constant regprocedure := 'finance.trust_command(uuid,uuid,text,jsonb,text)'::regprocedure;
  file_guard constant text := $query$if p_command='FILE_REGISTER' and not m.permissions && array['ADMIN','APPROVE','PAY'] then$query$;
begin
  foreach signature in array array[
    'finance.accounting_workspace(uuid,uuid)',
    'finance.accounting_legacy_check(uuid,uuid,text)',
    'finance.accounting_command(uuid,uuid,text,jsonb,text)',
    'finance.accounting_batch_confirm(uuid,uuid,jsonb,text)',
    'finance.accounting_create_bank_account_subject(uuid,uuid,uuid,text,text)',
    'finance.accounting_correct_voucher_accounts(uuid,uuid,jsonb,text)',
    'finance.legacy_expense_command_before_period_policy(uuid,uuid,text,text,jsonb,jsonb,text)',
    'finance.assert_expense_approval_period(jsonb,uuid,uuid,jsonb,boolean)',
    'finance.repair_expense_approval_period(uuid,uuid,text,jsonb,integer,text,text,text)',
    'finance.approved_expense_correction_options(uuid,uuid,text)',
    'finance.correct_approved_expense_resolution(uuid,uuid,text,integer,text,jsonb,text)',
    'finance.assert_expense_accounting_reviewer(finance.expense_resolutions,uuid)',
    'finance.expense_accounting_review_options(uuid,uuid,text)',
    'finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)',
    'finance.prepare_bank_draft_submissions(uuid,uuid,date,date,jsonb)',
    'finance.review_expense_vat(uuid,uuid,jsonb,text)',
    'finance.configure_expense_vat(uuid,uuid,date)',
    'finance.save_bank_transaction_review(uuid,uuid,uuid,uuid,text,text)',
    'finance.payment_workspace(uuid,uuid)',
    'finance.workflow_read(uuid,uuid)',
    'finance.workflow_command(uuid,uuid,text,jsonb,text)',
    'finance.trust_read(uuid,uuid)'
  ] loop
    original := pg_get_functiondef(signature::regprocedure);
    revised := replace(original, 'finance.workflow_actor(', 'finance.accounting_workflow_actor(');
    revised := regexp_replace(revised, $pattern$array\['ADMIN',\s*$pattern$, $replacement$array['ADMIN','ACCOUNTING',$replacement$, 'g');
    revised := regexp_replace(revised, $pattern$'ADMIN'\s*=\s*any\(([a-z_]+\.permissions)\)$pattern$,
      $replacement$(\1 && array['ADMIN','ACCOUNTING'])$replacement$, 'gi');
    revised := replace(revised, $query$'ADMIN'=any((finance.accounting_workflow_actor(p_org,p_actor)).permissions)$query$,
      $query$((finance.accounting_workflow_actor(p_org,p_actor)).permissions && array['ADMIN','ACCOUNTING'])$query$);
    if revised = original then
      raise exception 'Accounting permission guard not found in %', signature;
    end if;
    execute revised;
  end loop;

  original := pg_get_functiondef('finance.finance_task_sources(uuid,uuid)'::regprocedure);
  revised := replace(original, $query$array['ADMIN','APPROVE','PAY','CLOSE','SENIOR']$query$,
    $query$array['ADMIN','ACCOUNTING','APPROVE','PAY','CLOSE','SENIOR']$query$);
  if revised = original then
    raise exception 'Finance task visibility guard not found';
  end if;
  execute revised;

  -- Payment evidence uses the trust file registry. Limit the accounting grant to that purpose.
  original := pg_get_functiondef(trust_signature);
  if strpos(original, file_guard) = 0 then
    raise exception 'Payment evidence permission guard not found in %', trust_signature;
  end if;
  execute replace(original, file_guard,
    $query$if p_command='FILE_REGISTER' and not (m.permissions && array['ADMIN','APPROVE','PAY']
      or ('ACCOUNTING'=any(m.permissions) and coalesce(p_data->>'purpose','')='PAYMENT')) then$query$);
end;
$migration$;

notify pgrst, 'reload schema';
