-- Preserve existing payroll reasons and the verified general operating project.
-- No change to approval, budget, withdrawal, or voucher records during migration.
CREATE OR REPLACE FUNCTION finance.supplement_bank_drafts(p_org uuid, p_actor uuid, p_from date, p_through date, p_excluded text[], p_expected jsonb, p_fields jsonb)
 RETURNS integer
 LANGUAGE plpgsql SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare
  preview jsonb;
  rec record;
  doc jsonb;
  after_doc jsonb;
  changed_at timestamptz;
  saved integer := 0;
  project text := btrim(p_fields->>'projectName');
  skip_reason text := btrim(p_fields->>'approvalSkipReason');
  post_reason text := btrim(p_fields->>'postApprovalReason');
  missing_reason text := btrim(p_fields->>'missingEvidenceReason');
begin
  if jsonb_typeof(p_expected) is distinct from 'array' or jsonb_array_length(p_expected) not between 1 and 500
    or exists(select 1 from jsonb_array_elements(p_expected) e group by e->>'id' having count(*)>1)
    or coalesce(length(project),0) not between 1 and 100
    or coalesce(skip_reason,'') not in ('승인 예산 내 일상 지출','2026년 정기총회 의결 사업비 예산 집행','정기·반복 지출','기존 계약에 따른 지급')
    or coalesce(length(post_reason),0) not between 1 and 500
    or coalesce(length(missing_reason),0) not between 1 and 500
  then raise exception '보완 대상과 필수 항목을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  -- Also checks the active author, reviewers, bank source, accounting period and budget.
  preview := finance.bank_draft_budget_preview(p_org,p_actor,p_from,p_through,null,p_excluded);
  for rec in
    select r.id,r.resolution_data,b.version,
      case when btrim(r.approval_skip_reason)<>'' then r.approval_skip_reason else skip_reason end as saved_skip,
      case when btrim(r.post_approval_reason)<>'' then r.post_approval_reason else post_reason end as saved_post
    from jsonb_array_elements(p_expected) e
    join jsonb_array_elements(preview->'rows') v on v->>'id'=e->>'id'
    join finance.expense_resolutions r on r.id=e->>'id' and r.organization_id=p_org
    join finance.expense_authorization_bindings b on b.organization_id=p_org and b.resolution_id=r.id
    where coalesce(v->>'shortageSubmissionState',v->>'state') in ('READY','PREPARE') and preview->>'date'=e->>'referenceDate'
      and r.updated_at=(e->>'updatedAt')::timestamptz and r.updated_at=(v->>'updatedAt')::timestamptz
      and b.author_user_id=p_actor and b.version=(e->>'version')::integer and b.version=(v->>'version')::integer
      and r.deleted_at is null and r.approval_status='작성중' and r.payment_status='지급전'
      and r.expense_kind='BANK_POST_APPROVAL' and r.approval_document_id is null and r.current_approver_label is null
      and r.evidence_kind='BANK_TRANSFER' and r.evidence_status='GENERAL'
      and r.bank_transaction_id::text=r.resolution_data->>'bankTransactionId'
      and r.resolution_data @> '{"creationSource":"DIRECT","resolutionType":"SINGLE","expenseBurdenType":"ORGANIZATION_PAID",
        "evidenceKind":"BANK_TRANSFER","evidenceStatus":"GENERAL","evidenceAttached":false}'
      and coalesce(r.resolution_data->'evidenceFiles','[]')='[]'
      and (
        -- Ordinary bank drafts must still have all four fields blank.
        not exists(select 1 from unnest(array[r.project_name,r.approval_skip_reason,r.post_approval_reason,r.missing_evidence_reason,
        r.resolution_data->>'projectName',r.resolution_data->>'approvalSkipReason',
        r.resolution_data->>'postApprovalReason',r.resolution_data->>'missingEvidenceReason']) val where btrim(val)<>'')
        or (
          -- A verified payroll draft may already have its project and some reasons.
          -- Both persisted representations must agree. Never reassign its project.
          project = to_char(r.actual_expense_date, 'YYYY') || '년 일반운영'
          and coalesce(r.project_name,'') in ('',project)
          and coalesce(r.project_name,'')=coalesce(r.resolution_data->>'projectName','')
          and coalesce(r.approval_skip_reason,'')=coalesce(r.resolution_data->>'approvalSkipReason','')
          and coalesce(r.post_approval_reason,'')=coalesce(r.resolution_data->>'postApprovalReason','')
          and coalesce(btrim(r.missing_evidence_reason),'')=''
          and coalesce(btrim(r.resolution_data->>'missingEvidenceReason'),'')=''
          and r.resolution_data->>'expenseType'='운영비'
          and r.resolution_data->>'representativeAccountTitle'='급여'
          and jsonb_array_length(r.resolution_data->'accountAllocations')=1
          and r.resolution_data#>>'{accountAllocations,0,accountTitle}'='급여'
          and btrim(r.resolution_data#>>'{accountAllocations,0,salaryRecipientName}')<>''
          and coalesce(r.resolution_data#>>'{accountAllocations,0,salaryRecipientDeferred}','false')='false'
          and v#>>'{budget,projectFund}' is null and (v#>>'{budget,remaining}')::numeric >= 0
          and v#>>'{budget,id}'=r.budget_id::text and v#>>'{budget,id}'=r.resolution_data->>'budgetId'
          and v#>>'{budget,detailId}'=r.expense_detail_id::text and v#>>'{budget,detailId}'=r.resolution_data->>'expenseDetailId'
          and v#>>'{budget,name}' in ('인건비>급여>조합장','인건비>급여>상근임원','인건비>급여>직원')
          and v#>>'{budget,name}'=r.resolution_data->>'budgetItem'
          and v#>>'{budget,name}'=r.resolution_data#>>'{accountAllocations,0,budgetItem}'
        )
      )
      and not exists(select 1 from finance.expense_workflow_audit_logs l where l.resolution_id=r.id and l.action='AUTH:APPROVAL')
      and not exists(select 1 from jsonb_array_elements(r.resolution_data->'history') h
        where coalesce(h->>'actionType','') not in ('CREATED','UPDATED','SAVED_DRAFT'))
    order by r.id for update of r,b
  loop
    doc := rec.resolution_data;
    changed_at := clock_timestamp();
    after_doc := doc || jsonb_build_object('projectName',project,'approvalSkipReason',rec.saved_skip,
      'postApprovalReason',rec.saved_post,'missingEvidenceReason',missing_reason,'evidenceStatus','ALTERNATIVE',
      'history',coalesce(doc->'history','[]') || jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'actionType','UPDATED','actionLabel','상신 전 필수 항목 일괄 보완',
        'actionAt',to_char(changed_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI:SS'),
        'actorName',(finance.workflow_actor(p_org,p_actor)).display_name,'actorTitle','','comment','프로젝트·기안 생략·사후결의 사유 및 통장 대체증빙 확인')));
    perform set_config('finance.legacy_expense_command_org',p_org::text,true);
    perform set_config('finance.legacy_expense_command_id',rec.id,true);
    update finance.expense_resolutions set project_name=project,approval_skip_reason=rec.saved_skip,
      post_approval_reason=rec.saved_post,missing_evidence_reason=missing_reason,evidence_status='ALTERNATIVE',
      resolution_data=after_doc,updated_at=changed_at where id=rec.id and organization_id=p_org;
    update finance.expense_authorization_bindings set version=version+1
      where resolution_id=rec.id and organization_id=p_org and author_user_id=p_actor and version=rec.version;
    if not found then raise exception '작성자 또는 결재선이 변경되었습니다.'; end if;
    insert into finance.expense_workflow_audit_logs(resolution_id,action,actor_label,actor_id,before_data,after_data)
      values(rec.id,'AUTH:SUBMISSION_PREPARE',(finance.workflow_actor(p_org,p_actor)).display_name,p_actor,doc,after_doc);
    perform set_config('finance.legacy_expense_command_org','',true);
    perform set_config('finance.legacy_expense_command_id','',true);
    saved := saved+1;
  end loop;
  if saved<>jsonb_array_length(p_expected) then raise exception '보완 대상이 변경되었습니다. 다시 검증해 주세요.'; end if;
  return saved;
end $function$;

revoke all on function finance.supplement_bank_drafts(uuid,uuid,date,date,text[],jsonb,jsonb) from public,anon,authenticated;
grant execute on function finance.supplement_bank_drafts(uuid,uuid,date,date,text[],jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
