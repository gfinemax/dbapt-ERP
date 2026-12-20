-- Extend the existing reviewer transaction, keeping its version, audit and retry checks.
do $migration$
declare
  original text := pg_get_functiondef('finance.amend_expense_accounting_review(uuid,uuid,text,integer,text,jsonb,text)'::regprocedure);
  allowed constant text := $a$'banks','postage'] <> '{}'$a$;
  fields constant text := $a$  foreach field in array array['subject','reason','memo'] loop$a$;
  label constant text := $a$else '내부메모' end$a$;
  assignment constant text := $a$set subject=after_data->>'subject',resolution_data=after_data$a$;
  revised text;
begin
  if strpos(original,allowed)=0 or strpos(original,fields)=0 or strpos(original,label)=0
    or strpos(original,assignment)=0 or strpos(original,'finance.assert_expense_accounting_reviewer(source,p_actor)')=0 then
    raise exception 'Unexpected accounting review function version';
  end if;
  revised := replace(original,allowed,$a$'banks','postage','missingEvidenceReason'] <> '{}'$a$);
  revised := replace(revised,fields,$code$  if p_patch ? 'missingEvidenceReason' then
    if p_patch->>'missingEvidenceReason' !~ '[^[:space:]]' then
      raise exception '영수증 미첨부 사유를 입력해 주세요.';
    end if;
    if exists (
      select 1 from (
        select coalesce(nullif(e.ocr_data->>'normalizedEvidenceType',''),e.evidence_type) as kind
          from finance.expense_resolution_evidence e where e.resolution_id=p_id
        union all
        select coalesce(nullif(f#>>'{ocrData,normalizedEvidenceType}',''),f->>'evidenceType')
          from jsonb_array_elements(coalesce(nullif(before_data->'evidenceFiles','null'),'[]')) f
      ) files where kind in ('영수증','현금영수증','카드매출전표','신용카드매출전표')
    ) then raise exception '이미 영수증이 첨부된 결의서입니다.'; end if;
  end if;
  foreach field in array array['subject','reason','memo','missingEvidenceReason'] loop$code$);
  revised := replace(revised,label,$a$when 'missingEvidenceReason' then '영수증 미첨부 사유' else '내부메모' end$a$);
  revised := replace(revised,assignment,assignment||$a$,
    missing_evidence_reason=case when p_patch ? 'missingEvidenceReason'
      then after_data->>'missingEvidenceReason' else missing_evidence_reason end$a$);
  execute revised;
end $migration$;
