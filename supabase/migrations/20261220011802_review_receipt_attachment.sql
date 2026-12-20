-- Attach an immutable receipt in the same transaction as the review history and version.
do $migration$
declare
  original text := pg_get_functiondef('finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)'::regprocedure);
  allowed constant text := $a$'postage','missingEvidenceReason'] <> '{}'$a$;
  boundary constant text := $a$  if changes='[]' then raise exception '변경된 항목이 없어.';$a$;
  assignment constant text := $a$missing_evidence_reason=case when p_patch ? 'missingEvidenceReason'$a$;
  revised text;
begin
  if strpos(original,allowed)=0 or strpos(original,boundary)=0 or strpos(original,assignment)=0
    or strpos(original,'finance.assert_expense_accounting_reviewer(source,p_actor)')=0 then
    raise exception 'Unexpected accounting review function version';
  end if;
  revised := replace(original,allowed,$a$'postage','missingEvidenceReason','receipt'] <> '{}'$a$);
  revised := replace(revised,boundary,$code$  if p_patch ? 'receipt' then
    declare
      proof jsonb := p_patch->'receipt';
      path text := proof->>'storagePath';
      filename text := proof->>'fileName';
      attachment jsonb;
    begin
      if p_patch ? 'missingEvidenceReason' or jsonb_typeof(proof) is distinct from 'object'
        or coalesce(proof->>'id','') !~ '^[0-9a-f]{64}$'
        or coalesce(path,'') !~ ('^'||p_org||'/'||p_actor||'/expense-resolutions/[A-Za-z0-9_-]+/'||(proof->>'id')||'[.](pdf|jpg|png|webp)$')
        or coalesce(proof->>'contentType','') not in ('application/pdf','image/jpeg','image/png','image/webp')
        or coalesce((proof->>'fileSize')::bigint,0) not between 1 and 4194304
        or btrim(coalesce(filename,''))='' then
        raise exception '영수증 파일을 확인해 주세요.';
      end if;
      insert into finance.expense_resolution_evidence(id,resolution_id,evidence_type,storage_bucket,storage_path,
        original_filename,content_type,file_size,ocr_status,uploaded_by_label,uploaded_at)
      values(proof->>'id',p_id,'영수증','expense-evidence',path,filename,proof->>'contentType',
        (proof->>'fileSize')::bigint,'REVIEW_REQUIRED',member.display_name,changed_at);
      attachment := jsonb_build_object('id',proof->>'id','fileName',filename,'contentType',proof->>'contentType',
        'fileSize',(proof->>'fileSize')::bigint,'storageBucket','expense-evidence','storagePath',path,
        'uploadedBy',member.display_name,'uploadedAt',changed_at,'evidenceType','영수증',
        'ocrStatus','REVIEW_REQUIRED','ocrData','{}'::jsonb);
      after_data := (after_data - 'missingEvidenceReason') || jsonb_build_object(
        'evidenceAttached',true,
        'evidenceMaterials',coalesce(nullif(after_data->'evidenceMaterials','null'),'[]')||jsonb_build_array(filename),
        'evidenceFiles',coalesce(nullif(after_data->'evidenceFiles','null'),'[]')||jsonb_build_array(attachment));
      if source.evidence_status <> 'QUALIFIED' then
        after_data := after_data || '{"evidenceKind":"SIMPLE_RECEIPT","evidenceStatus":"GENERAL"}'::jsonb;
      end if;
      changes := changes || jsonb_build_array(jsonb_build_object('label','영수증 첨부','before','','after',filename));
      if btrim(coalesce(before_data->>'missingEvidenceReason',''))<>'' then
        changes := changes || jsonb_build_array(jsonb_build_object('label','영수증 미첨부 사유',
          'before',before_data->>'missingEvidenceReason','after',''));
      end if;
    end;
  end if;

$code$||boundary);
  revised := replace(revised,assignment,$a$evidence_kind=case when p_patch ? 'receipt' and evidence_status<>'QUALIFIED'
      then 'SIMPLE_RECEIPT' else evidence_kind end,
    evidence_status=case when p_patch ? 'receipt' and evidence_status<>'QUALIFIED'
      then 'GENERAL' else evidence_status end,
    missing_evidence_reason=case when p_patch ? 'receipt' then null when p_patch ? 'missingEvidenceReason'$a$);
  execute revised;
end $migration$;
