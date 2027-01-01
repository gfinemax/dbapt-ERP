-- Read-only. Check report visibility and reconciliation without changing any live documents.
do $test$
declare
  org constant uuid := '9641e5ba-4640-4db1-bf18-23aa7acadf83';
  actor uuid;
  report jsonb;
  approved numeric;
  pending numeric;
  reviews bigint;
  doc_count bigint;
  unique_count bigint;
  rpc regprocedure;
begin
  foreach rpc in array array[
    'finance.project_budget_report(uuid,uuid)'::regprocedure,
    'finance.meeting_draft_candidates(uuid)'::regprocedure,
    'finance.save_project_budget_target(uuid,uuid,text,integer,numeric,text)'::regprocedure,
    'finance.classify_meeting_drafts(uuid,uuid,text,jsonb)'::regprocedure
  ] loop
    if has_function_privilege('anon',rpc,'EXECUTE')
        or has_function_privilege('authenticated',rpc,'EXECUTE')
        or not has_function_privilege('service_role',rpc,'EXECUTE') then
      raise exception 'Unexpected report privileges for %',rpc;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid='finance.project_budget_targets'::regclass)
      or has_table_privilege('authenticated','finance.project_budget_targets','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Unexpected project target access';
  end if;
  select user_id into actor from finance.reimbursement_members
    where organization_id=org and active and 'ADMIN'=any(permissions) limit 1;
  if actor is null then return; end if;
  report:=finance.project_budget_report(org,actor);
  select count(*),count(distinct item->>'id'),
    coalesce(sum((item->>'amount')::numeric) filter(where item->>'source'='INCIDENTAL' and item->>'state'='APPROVED'),0),
    coalesce(sum((item->>'amount')::numeric) filter(where item->>'source'='INCIDENTAL' and item->>'state'='PENDING'),0),
    count(*) filter(where item->>'source'='REVIEW')
    into doc_count,unique_count,approved,pending,reviews
    from jsonb_array_elements(report->'documents') item;
  if doc_count<>unique_count or (report#>>'{summary,projectApproved}')::numeric is distinct from approved
      or (report#>>'{summary,projectPending}')::numeric is distinct from pending
      or (report#>>'{summary,reviewCount}')::bigint is distinct from reviews then
    raise exception 'Duplicate or inconsistent business budget entries';
  end if;
  if exists(select from jsonb_array_elements(report->'documents') item
    where item->>'source'='CANDIDATE' and (item->>'approval' is distinct from '작성중'
      or item->>'paid' is distinct from 'true' or item->>'version' is null
      or item->>'updatedAt' is null or item->>'state' is distinct from 'DRAFT')) then
    raise exception 'Invalid meeting candidate';
  end if;
end $test$;
