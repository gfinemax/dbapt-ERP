-- Preview with p_expected = null. On apply, recompute the plan under the same
-- locks as the approval workflow. This command never requests approval or changes a budget.
create function finance.cleanup_bank_drafts(
  p_org uuid, p_actor uuid, p_from date, p_through date, p_expected jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  base jsonb;
  rec record;
  src finance.expense_resolutions;
  doc jsonb;
  changes jsonb := '[]';
  plan jsonb;
  prior boolean;
  repair boolean;
  choice jsonb;
  changed_at timestamptz;
  reviewer uuid;
  chair uuid;
  new_line constant jsonb := '[{"approver":"장현제","order":1,"role":"회계검토","status":"대기"},{"approver":"안동연","order":2,"role":"최종결재","status":"대기"}]';
  old_line constant jsonb := '[{"approver":"안동연","order":1,"role":"최종결재","status":"결재대기"}]';
  new_steps jsonb;
  after_doc jsonb;
  next_steps jsonb;
begin
  if p_expected is not null then
    if jsonb_typeof(p_expected) <> 'array' or jsonb_array_length(p_expected)=0
      or exists(select 1 from jsonb_array_elements(p_expected) s group by s->>'id' having s->>'id' is null or count(*)>1)
    then raise exception '정리할 문서를 다시 선택해 주세요.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
    perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  end if;

  -- Reuse organization, writer, active approvers, date and document checks.
  base := finance.prepare_bank_draft_submissions(p_org,p_actor,p_from,p_through);
  select user_id into strict reviewer from finance.reimbursement_members where organization_id=p_org
    and active and display_name='장현제' and permissions && array['ADMIN','APPROVE'];
  select user_id into strict chair from finance.reimbursement_members where organization_id=p_org
    and active and display_name='안동연' and permissions && array['ADMIN','APPROVE'];
  new_steps := jsonb_build_array(
    jsonb_build_object('order',1,'approver_user_id',reviewer,'legacy_step',(new_line->0)-'status'),
    jsonb_build_object('order',2,'approver_user_id',chair,'legacy_step',(new_line->1)-'status'));

  for rec in
    select r as src, b.steps, b.version, v->>'state' as initial_state
    from jsonb_array_elements(base->'rows') v
    join finance.expense_resolutions r on r.id=v->>'id' and r.organization_id=p_org
    join finance.expense_authorization_bindings b on b.organization_id=p_org and b.resolution_id=r.id
    where b.author_user_id=p_actor and r.deleted_at is null and r.approval_status='작성중'
      and r.expense_kind='BANK_POST_APPROVAL' and r.payment_status='지급전'
      and r.updated_at=(v->>'updatedAt')::timestamptz and b.version=(v->>'version')::integer
      and (p_expected is null or exists(select 1 from jsonb_array_elements(p_expected) s where s->>'id'=r.id))
    order by r.id
  loop
    src := rec.src;
    doc := src.resolution_data;
    prior := exists(select 1 from finance.expense_workflow_audit_logs l
        where l.resolution_id=src.id and l.action='AUTH:APPROVAL')
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'history','null'),'[]')) h
        where h->>'actionType' in ('REQUESTED_APPROVAL','APPROVED','REJECTED','CANCELLED','APPROVAL_CANCELLED'));
    if prior then
      if p_expected is null then
        changes := changes || jsonb_build_array(jsonb_build_object('id',src.id,'prior',true));
      end if;
      continue;
    end if;
    if rec.initial_state not in ('PREPARE','BUDGET_REVIEW') or src.current_approver_label is not null
      or nullif(doc->>'currentApprover','') is not null or src.approval_document_id is not null
      or doc->>'originalResolutionId' is not null or doc->>'resolutionType' is distinct from 'SINGLE'
      or doc->>'approvalRoute' is distinct from 'SECRETARY_CHAIR'
      or coalesce(doc#>>'{approvalPolicy,kind}','CURRENT') <> 'CURRENT'
      or nullif(btrim(doc->>'budgetOverReason'),'') is not null
      or exists(select 1 from finance.budget_source_assignments a where a.organization_id=p_org
        and a.source_kind='RESOLUTION' and a.source_id=src.id and a.state<>'CANCELLED')
      or exists(select 1 from jsonb_array_elements(coalesce(nullif(doc->'history','null'),'[]')) h
        where coalesce(h->>'actionType','') not in ('CREATED','UPDATED'))
    then continue; end if;

    -- Only these two unsigned layouts are known legacy placeholders. Reject
    -- extra step fields, mismatched identities and any non-empty signing history.
    repair := coalesce((
      doc->'approvalLine'=jsonb_set(new_line,'{0,status}','"결재대기"')
        and jsonb_array_length(rec.steps)=2 and rec.steps @> new_steps
      or doc->'approvalLine'=old_line and jsonb_array_length(rec.steps)=1
        and rec.steps @> jsonb_build_array(jsonb_build_object('order',1,'approver_user_id',chair,'legacy_step',(old_line->0)-'status'))
    ),false);
    choice := null;
    -- Some imports repeated the account title as the detail name. Only
    -- replace this placeholder when the confirmed withdrawal and the sole
    -- official classification for that account agree.
    if src.budget_id is null and src.expense_detail_id is null
      and doc->>'budgetId' is null and doc->>'expenseDetailId' is null
      and doc->>'operationExpenseDetail'=doc#>>'{accountAllocations,0,accountTitle}'
      and doc->>'budgetItem'=('예산 미편성 > '||(doc->>'operationExpenseDetail'))
      and jsonb_array_length(doc->'accountAllocations')=1
      and (repair or (rec.steps='[]' and doc->'approvalLine'=old_line) or (rec.steps @> new_steps and doc->'approvalLine'=new_line))
    then
      select jsonb_build_object('budgetId',c.budget_id,'name',c.budget_name,'detailId',c.detail_id,'detail',c.detail_name)
      into choice
      from (select x.*, count(*) over() as matches from finance.expense_review_classification_choices(src) x
        where x.account_name=doc->>'operationExpenseDetail') c
      join finance.bank_transactions t on t.organization_id=p_org and t.id=src.bank_transaction_id
        and t.deleted_at is null and t.classification_status='CONFIRMED' and t.confirmed_account_subject_id=c.account_id
        and t.withdrawal_amount=src.total_payment_amount and t.withdrawal_amount>0 and coalesce(t.deposit_amount,0)=0
      join finance.expense_account_allocations a on a.resolution_id=src.id and a.id=doc#>>'{accountAllocations,0,id}'
        and a.account_title=c.account_name and a.amount=src.total_payment_amount
      where c.matches=1 and c.detail_name<>c.account_name
        and (select count(*) from finance.vat_bank_ids(src))=1
        and coalesce(nullif(doc->>'correctedAccountSubjectId',''),c.account_id::text)=c.account_id::text;
    end if;
    if not repair and choice is null then continue; end if;
    plan := jsonb_build_object('id',src.id,'version',rec.version,'updatedAt',src.updated_at,
      'referenceDate',base->>'date','repairRoute',repair,'choice',choice);
    if p_expected is null then
      changes := changes || jsonb_build_array(plan);
      continue;
    end if;
    if not exists(select 1 from jsonb_array_elements(p_expected) item where item=plan) then
      raise exception '문서나 예산 후보가 변경되었습니다. 다시 확인해 주세요.';
    end if;
    changed_at := clock_timestamp();
    after_doc := doc;
    next_steps := rec.steps;
    if repair then
      next_steps := new_steps;
      after_doc := jsonb_set(after_doc,'{approvalLine}',new_line);
    end if;
    if choice is not null then
      after_doc := jsonb_set(after_doc,'{operationExpenseDetail}',choice->'detail');
    end if;
    after_doc := jsonb_set(after_doc,'{history}',coalesce(nullif(doc->'history','null'),'[]') ||
      jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'actionType','UPDATED','actionLabel','초안 자동 정리',
      'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
      'actorName','오학동','actorTitle','','comment',concat_ws(' · ',case when repair then '미상신 결재선 정리' end,choice->>'detail'))));
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',src.id,true);
    update finance.expense_resolutions set resolution_data=after_doc,updated_at=changed_at
      where organization_id=p_org and id=src.id and deleted_at is null and approval_status='작성중'
        and updated_at=src.updated_at and resolution_data=doc;
    if not found then raise exception '결의서가 변경되었습니다.'; end if;
    update finance.expense_authorization_bindings set steps=next_steps,version=version+1,
      bound_by=case when repair then p_actor else bound_by end, bound_at=case when repair then changed_at else bound_at end,
      binding_reason=case when repair then '미상신 결재선 정리' else binding_reason end
      where organization_id=p_org and resolution_id=src.id and author_user_id=p_actor and version=rec.version and steps=rec.steps;
    if not found then raise exception '작성자 또는 결재선이 변경되었습니다.'; end if;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
      values(src.id,'AUTH:SUBMISSION_PREPARE','오학동',p_actor,
        doc||jsonb_build_object('authorizationSteps',rec.steps),after_doc||jsonb_build_object('authorizationSteps',next_steps));
    perform set_config('finance.legacy_expense_command_org','',true);
    perform set_config('finance.legacy_expense_command_id','',true);
    changes := changes || jsonb_build_array(jsonb_build_object('id',src.id,'version',rec.version+1,'updatedAt',changed_at));
  end loop;
  if p_expected is not null and jsonb_array_length(changes)<>jsonb_array_length(p_expected) then
    raise exception '정리 대상이 변경되었습니다. 다시 확인해 주세요.';
  end if;
  return changes;
end $$;

revoke all on function finance.cleanup_bank_drafts(uuid,uuid,date,date,jsonb) from public,anon,authenticated;
grant execute on function finance.cleanup_bank_drafts(uuid,uuid,date,date,jsonb) to service_role;
notify pgrst,'reload schema';
