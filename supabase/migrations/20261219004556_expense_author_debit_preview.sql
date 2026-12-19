-- Share one exact-match rule between the writer's preview and final posting.
create function finance.match_expense_debit(p_doc finance.expense_resolutions)
returns table(subject_id uuid,subject_name text,budget_name text,detail_name text)
language sql stable security invoker set search_path='' as $$
  with matches as (
    select distinct s.id,s.name,b.budget_item,d.name detail
    from (select (p_doc).*) r
    join finance.bank_transactions t on t.organization_id=r.organization_id and t.id in (select finance.vat_bank_ids(p_doc))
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
    where jsonb_array_length(coalesce(r.resolution_data->'expenseItems','[]'))=0
      and t.deleted_at is null and t.withdrawal_amount=r.total_payment_amount and t.withdrawal_amount>0
      and t.classification_status in ('UNREVIEWED','RECOMMENDED') and t.confirmed_account_subject_id is null
      and (t.recommended_account_subject_id is null or t.recommended_account_subject_id=s.id)
      and coalesce(nullif(r.resolution_data->>'correctedAccountSubjectId',''),s.id::text)=s.id::text
      and b.fiscal_year=extract(year from finance.expense_vat_month(p_doc))
      and (parent.id=s.id or (d.id is not null and (s.parent_id is null or s.parent_id=parent.id)
        and (s.name=parent.name||'('||d.name||')'
          or (parent.name='복리후생비' and s.name='복리후생비(식대)' and d.name='식대·간식비')
          or (parent.name='여비교통비' and s.name='여비교통비(주차료)' and d.name='여비·교통·주차비'))))
      and not exists(select 1 from finance.account_subject_budget_links other
        join approval.budgets ob on ob.id=other.budget_id and ob.organization_id=r.organization_id
        where other.organization_id=r.organization_id and other.account_subject_id=s.id and ob.fiscal_year=b.fiscal_year
          and (other.status='ACTIVE' and other.budget_id<>b.id or other.status='ENDED' and other.budget_id=b.id))
  )
  select * from matches where (select count(*) from matches)=1
$$;

create or replace function finance.expense_auto_debit(p_org uuid,p_id text)
returns table(subject_id uuid,subject_name text,budget_name text,detail_name text)
language sql stable security invoker set search_path='' as $$
  select m.* from finance.expense_resolutions r
  cross join lateral finance.match_expense_debit(r) m
  where r.organization_id=p_org and r.id=p_id and r.deleted_at is null
    and r.expense_kind='BANK_POST_APPROVAL' and r.approval_status in ('승인대기','승인완료')
$$;

-- Read-only preview. Never accept the author or a corrected account from the form.
create function finance.expense_author_debit_preview(p_org uuid,p_actor uuid,p_id text,p_form jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  r finance.expense_resolutions;
  tx finance.bank_transactions;
  account_name text;
  result jsonb;
begin
  if not exists (select 1 from finance.reimbursement_members
    where organization_id=p_org and user_id=p_actor and active) then return null; end if;
  if p_id is not null then
    select e.* into r from finance.expense_resolutions e
      join finance.expense_authorization_bindings b on b.organization_id=e.organization_id and b.resolution_id=e.id
      where e.organization_id=p_org and e.id=p_id and e.deleted_at is null
        and b.author_user_id=p_actor and e.approval_status in ('작성중','반려')
        and e.expense_kind='BANK_POST_APPROVAL'
        and p_actor=(select a.actor_id from finance.expense_workflow_audit_logs a
          where a.resolution_id=e.id and a.action='AUTH:SAVE' and a.before_data is null
          order by a.created_at,a.id limit 1);
    if not found then return null; end if;
  elsif p_form is null then return null;
  end if;

  if p_form is not null then
    r.organization_id:=p_org;
    r.bank_transaction_id:=(p_form->>'bankId')::uuid;
    r.budget_id:=(p_form->>'budgetId')::uuid;
    r.expense_detail_id:=(p_form->>'detailId')::uuid;
    r.budget_month:=(p_form->>'month')::date;
    r.total_payment_amount:=(p_form->>'amount')::numeric;
    r.resolution_data:=jsonb_build_object('representativeAccountTitle',p_form->>'title',
      'correctedAccountSubjectId',r.resolution_data->>'correctedAccountSubjectId');
    if exists(select 1 from finance.expense_resolutions e where e.organization_id=p_org
      and e.deleted_at is null and e.id is distinct from p_id and (e.bank_transaction_id=r.bank_transaction_id
      or exists(select 1 from finance.expense_resolution_bank_transactions l
        where l.resolution_id=e.id and l.bank_transaction_id=r.bank_transaction_id))) then return null; end if;
  end if;
  if (select count(*) from finance.vat_bank_ids(r))<>1 or
     jsonb_array_length(coalesce(r.resolution_data->'expenseItems','[]'))<>0 then return null; end if;
  select * into tx from finance.bank_transactions t where t.organization_id=p_org and t.deleted_at is null
    and t.id in (select finance.vat_bank_ids(r)) and t.withdrawal_amount=r.total_payment_amount and t.withdrawal_amount>0;
  if not found then return null; end if;
  if tx.confirmed_account_subject_id is not null then
    select s.name into account_name from finance.account_subjects s
      where s.organization_id=p_org and s.is_active and s.id=tx.confirmed_account_subject_id;
    if found then return jsonb_build_object('status','linked','name',account_name); end if;
  end if;
  select jsonb_build_object('status','automatic','name',m.subject_name,'budget',m.budget_name,'detail',m.detail_name)
    into result from finance.match_expense_debit(r) m;
  return coalesce(result,jsonb_build_object('status',case when r.budget_id is null then 'budget' else 'check' end));
end $$;

revoke all on function finance.match_expense_debit(finance.expense_resolutions),
  finance.expense_author_debit_preview(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function finance.match_expense_debit(finance.expense_resolutions),
  finance.expense_author_debit_preview(uuid,uuid,text,jsonb) to service_role;
