-- Detach only review uploads. The original Storage object and audit snapshots are retained.
do $migration$
declare
  original text := pg_get_functiondef('finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)'::regprocedure);
  allowed constant text := $a$'missingEvidenceReason','receipt'] <> '{}'$a$;
  boundary constant text := $a$  if p_patch ? 'receipt' then
    declare
      proof jsonb$a$;
  assignment constant text := $a$evidence_kind=case when p_patch ? 'receipt' and evidence_status<>'QUALIFIED'
      then 'SIMPLE_RECEIPT' else evidence_kind end,
    evidence_status=case when p_patch ? 'receipt' and evidence_status<>'QUALIFIED'
      then 'GENERAL' else evidence_status end,
    missing_evidence_reason=case when p_patch ? 'receipt' then null when p_patch ? 'missingEvidenceReason'
      then after_data->>'missingEvidenceReason' else missing_evidence_reason end$a$;
  revised text;
begin
  if strpos(original,allowed)=0 or strpos(original,boundary)=0 or strpos(original,assignment)=0
    or strpos(original,'finance.assert_expense_accounting_reviewer(source,p_actor)')=0 then
    raise exception 'Unexpected accounting review function version';
  end if;
  revised := replace(original,allowed,$a$'missingEvidenceReason','receipt','removeReceiptIds'] <> '{}'$a$);
  revised := replace(revised,boundary,$code$  if p_patch ? 'removeReceiptIds' then
    declare
      ids jsonb := p_patch->'removeReceiptIds';
      target text;
      filename text;
      file_index integer;
      material_index integer;
      baseline jsonb;
      files jsonb := coalesce(nullif(before_data->'evidenceFiles','null'),'[]');
      materials jsonb := coalesce(nullif(before_data->'evidenceMaterials','null'),'[]');
    begin
      if jsonb_typeof(ids) is distinct from 'array' or p_patch ? 'missingEvidenceReason' then
        raise exception '삭제할 영수증을 확인해 주세요.';
      end if;
      if jsonb_array_length(ids) not between 1 and jsonb_array_length(files) then
        raise exception '삭제할 영수증을 확인해 주세요.';
      end if;
      for target in select jsonb_array_elements_text(ids) loop
        select (f.ord-1)::integer,e.original_filename into file_index,filename
          from jsonb_array_elements(files) with ordinality f(doc,ord)
          join finance.expense_resolution_evidence e on e.id=f.doc->>'id' and e.storage_path=f.doc->>'storagePath'
          where e.resolution_id=p_id and e.id=target and e.id ~ '^[0-9a-f]{64}$'
            and e.storage_bucket='expense-evidence' and e.evidence_type='영수증'
            and e.item_id is null and exists (
              select 1 from finance.expense_workflow_audit_logs l
              where l.resolution_id=p_id and l.action='AMEND_ACCOUNTING_REVIEW'
                and l.after_data#>'{history,-1,changes}' @> '[{"label":"영수증 첨부"}]'
                and l.after_data->'evidenceFiles' @> jsonb_build_array(jsonb_build_object('id',target))
                and not coalesce(l.before_data->'evidenceFiles' @> jsonb_build_array(jsonb_build_object('id',target)),false)
            );
        if not found then raise exception '이 결의서의 보완 창에서 추가한 영수증만 삭제할 수 있습니다.'; end if;
        delete from finance.expense_resolution_evidence where resolution_id=p_id and id=target;
        if not found then raise exception '영수증이 변경되었습니다. 다시 열어 주세요.'; end if;
        files := files - file_index;
        -- Only remove one appended filename, even when two receipts share a name.
        select (max(m.ord)-1)::integer into material_index
          from jsonb_array_elements_text(materials) with ordinality m(name,ord) where m.name=filename;
        if material_index is not null then materials := materials - material_index; end if;
        changes := changes || jsonb_build_array(jsonb_build_object(
          'label','영수증 삭제','before',filename,'after','결의서에서 삭제'));
      end loop;
      after_data := after_data || jsonb_build_object('evidenceFiles',files,'evidenceMaterials',materials);

      -- Restore the evidence fields from before the first upload in this series,
      -- including when the first receipt was removed earlier than the others.
      if not p_patch ? 'receipt' and not exists (
        select 1 from jsonb_array_elements(files) f where f->>'id' ~ '^[0-9a-f]{64}$' and f->>'evidenceType'='영수증'
      ) then
        select l.before_data into baseline from finance.expense_workflow_audit_logs l
          where l.resolution_id=p_id and l.action='AMEND_ACCOUNTING_REVIEW'
            and l.after_data#>'{history,-1,changes}' @> '[{"label":"영수증 첨부"}]'
            and not exists (
              select 1 from jsonb_array_elements(coalesce(nullif(l.before_data->'evidenceFiles','null'),'[]')) f
                where f->>'id' ~ '^[0-9a-f]{64}$' and f->>'evidenceType'='영수증'
            )
          order by l.created_at desc, jsonb_array_length(l.after_data->'history') desc limit 1;
        if not found then raise exception '첨부 전 증빙 정보를 확인하지 못했습니다.'; end if;
        after_data := (after_data - 'missingEvidenceReason') || jsonb_build_object(
          'evidenceAttached',jsonb_array_length(files)>0 or coalesce((baseline->>'evidenceAttached')::boolean,false),
          'evidenceKind',coalesce(baseline->>'evidenceKind','NONE'),
          'evidenceStatus',coalesce(baseline->>'evidenceStatus','NONE'));
        if coalesce(baseline->>'missingEvidenceReason','')<>'' then
          after_data := after_data || jsonb_build_object('missingEvidenceReason',baseline->>'missingEvidenceReason');
          changes := changes || jsonb_build_array(jsonb_build_object(
            'label','영수증 미첨부 사유','before','','after',baseline->>'missingEvidenceReason'));
        end if;
      end if;
    end;
  end if;

$code$||boundary);
  revised := replace(revised,assignment,$a$evidence_kind=case when p_patch ?| array['receipt','removeReceiptIds']
      then coalesce(after_data->>'evidenceKind',evidence_kind) else evidence_kind end,
    evidence_status=case when p_patch ?| array['receipt','removeReceiptIds']
      then coalesce(after_data->>'evidenceStatus',evidence_status) else evidence_status end,
    missing_evidence_reason=case when p_patch ?| array['receipt','removeReceiptIds','missingEvidenceReason']
      then after_data->>'missingEvidenceReason' else missing_evidence_reason end$a$);
  execute revised;
end $migration$;
