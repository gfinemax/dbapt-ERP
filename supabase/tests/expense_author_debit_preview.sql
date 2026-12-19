-- Read-only checks against existing documents, independent of any particular member.
begin read only;
do $$
begin
  if has_function_privilege('authenticated','finance.expense_author_debit_preview(uuid,uuid,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','finance.match_expense_debit(finance.expense_resolutions)','EXECUTE')
  then raise exception 'draft preview must only be available through the server'; end if;

  if exists (
    select 1 from finance.expense_resolutions r
    join finance.expense_authorization_bindings b on b.resolution_id=r.id
    join finance.reimbursement_members m on m.organization_id=r.organization_id and m.active
    where r.expense_kind='BANK_POST_APPROVAL' and r.deleted_at is null
      and (r.approval_status not in ('작성중','반려') or m.user_id is distinct from b.author_user_id
        or m.user_id is distinct from (select a.actor_id from finance.expense_workflow_audit_logs a
          where a.resolution_id=r.id and a.action='AUTH:SAVE' and a.before_data is null
          order by a.created_at,a.id limit 1))
      and finance.expense_author_debit_preview(r.organization_id,m.user_id,r.id,null) is not null
  ) then raise exception 'preview available outside original author drafting'; end if;

  if exists (
    select 1 from finance.expense_resolutions r
    cross join lateral finance.expense_auto_debit(r.organization_id,r.id) d
    where r.approval_status in ('작성중','반려')
  ) then raise exception 'preview enabled premature posting'; end if;
end $$;
rollback;
