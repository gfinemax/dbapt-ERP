-- An already counted, matched bank withdrawal can enter review without increasing
-- annual load. Keep BUDGET_SHORTAGE for adjustment RPCs and expose the underlying
-- route state separately. Unlinked drafts and non-bank expenses remain blocked.
do $migration$
declare
  preview regprocedure := 'finance.bank_draft_budget_preview(uuid,uuid,date,date,text,text[])';
  preparation regprocedure := 'finance.prepare_bank_draft_budget_workflow(uuid,uuid,date,date,jsonb,text,text[])';
  supplement regprocedure := 'finance.supplement_bank_drafts(uuid,uuid,date,date,text[],jsonb,jsonb)';
  definition text;
begin
  definition := pg_get_functiondef(preview);
  if position('''reviewDetail'',case when d.review is null then' in definition)=0
    or position('''shortageSubmissionState''' in definition)>0 then
    raise exception 'Unexpected bank draft preview definition';
  end if;
  definition := replace(definition, $old$'reviewDetail',case when d.review is null then$old$,
    $new$'shortageSubmissionState',case
        when d.review is null and not d.excluded and s.id is not null
          and d.budget_id=d.target_id and d.budget_month=d.month_start and d.expense_detail_id=d.detail_id
          and d.row_data->>'state' in ('PREPARE','READY')
          and exists(select 1 from entries paid where paid.source_kind='RESOLUTION' and paid.source_id=d.id
            and paid.budget_id=d.target_id and paid.month=d.month_start and paid.amount=d.amount
            and paid.state='PENDING' and paid.paid_at is not null)
        then d.row_data->>'state' end,
      'reviewDetail',case when d.review is null then$new$);
  execute definition;

  -- Re-read the server preview under the existing locks on both sides of
  -- preparation. Never use a client-provided flag to waive an eligibility check.
  definition := pg_get_functiondef(preparation);
  if position($old$chosen->>'state' is distinct from 'PREPARE'$old$ in definition)=0
    or position($old$where r->>'state'='READY'$old$ in definition)=0 then
    raise exception 'Unexpected bank draft preparation definition';
  end if;
  definition := replace(definition, $old$chosen->>'state' is distinct from 'PREPARE'$old$,
    $new$coalesce(chosen->>'shortageSubmissionState',chosen->>'state') is distinct from 'PREPARE'$new$);
  definition := replace(definition, $old$where r->>'state'='READY'$old$,
    $new$where coalesce(r->>'shortageSubmissionState',r->>'state')='READY'$new$);
  execute definition;

  definition := pg_get_functiondef(supplement);
  if position($old$v->>'state' in ('READY','PREPARE')$old$ in definition)=0 then
    raise exception 'Unexpected bank draft supplement definition';
  end if;
  execute replace(definition, $old$v->>'state' in ('READY','PREPARE')$old$,
    $new$coalesce(v->>'shortageSubmissionState',v->>'state') in ('READY','PREPARE')$new$);
end
$migration$;

-- Only the transition from a draft to pending review may defer the limit.
-- Keep the organization lock, period and source checks and enforce the full
-- capacity check on final approval, including auto-voucher transactions.
CREATE OR REPLACE FUNCTION finance.guard_annual_resolution_budget()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  target_id uuid;
begin
  if tg_op='UPDATE' and row(old.approval_status,old.budget_id,old.budget_month,old.total_payment_amount,old.approval_document_id)
    is not distinct from row(new.approval_status,new.budget_id,new.budget_month,new.total_payment_amount,new.approval_document_id)
    then return new; end if;
  if new.deleted_at is not null or new.approval_status not in ('승인대기','승인완료') then return new; end if;
  if new.budget_id is not null and not exists(select 1 from approval.budgets b where b.id=new.budget_id
    and b.organization_id=new.organization_id and b.fiscal_year=extract(year from new.budget_month))
    then raise exception '결의서 귀속연도에 맞는 예산항목을 확인해주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,0));
  if tg_op='UPDATE' and old.approval_status='작성중' and new.approval_status='승인대기'
    and new.expense_kind='BANK_POST_APPROVAL' and new.resolution_data->>'resolutionType'='SINGLE'
    and new.approval_document_id is null and new.expense_detail_id is not null
    and new.total_payment_amount>0 and new.budget_id is not null and new.budget_month is not null
    and old.deleted_at is null and old.disbursed_at is null and old.payment_status='지급전'
    and row(old.organization_id,old.expense_kind,old.budget_id,old.budget_month,old.expense_detail_id,
            old.total_payment_amount,old.actual_expense_date,old.bank_transaction_id,old.approval_document_id)
      is not distinct from row(new.organization_id,new.expense_kind,new.budget_id,new.budget_month,new.expense_detail_id,
            new.total_payment_amount,new.actual_expense_date,new.bank_transaction_id,new.approval_document_id)
    and exists(select 1 from approval.budgets b join finance.expense_detail_items d on d.budget_id=b.id
      where b.id=new.budget_id and b.organization_id=new.organization_id and b.mapping_status='CONFIRMED'
        and d.id=new.expense_detail_id and d.is_active and d.status='CONFIRMED')
    and exists(select 1 from finance.expense_payment_facts(new.organization_id) f
      where f.id=new.id and f.paid_at is not null and f.issue is null and f.returned=0)
    and exists(select 1 from finance.annual_budget_entries(new.organization_id) e
      where e.source_kind='RESOLUTION' and e.source_id=new.id and e.budget_id=new.budget_id
        and e.month=new.budget_month and e.amount=new.total_payment_amount and e.paid_at is not null and e.state='PENDING')
    then return new; end if;
  for target_id in select distinct e.budget_id from finance.annual_budget_entries(new.organization_id) e
    where e.source_kind='RESOLUTION' and e.source_id=new.id
  loop
    perform finance.assert_annual_budget_capacity(new.organization_id,target_id);
  end loop;
  return new;
end;
$function$;
