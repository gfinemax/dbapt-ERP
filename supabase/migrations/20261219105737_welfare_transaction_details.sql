-- Only a recommendation. The account, budget, duplicate, and voucher checks
-- in the bank draft manifest still apply before a draft can be prepared.
create function finance.welfare_detail_code(p_text text,p_merchant text)
returns text language sql immutable security invoker set search_path='' as $$
  with normalized as (
    select regexp_replace(lower(regexp_replace(normalize(coalesce(p_text,''),NFKC),'\s','','g')),
      '복리후생비\(식대\)|식대·간식비','','g') as body,
      lower(regexp_replace(normalize(coalesce(p_merchant,''),NFKC),'\s','','g')) as vendor
  ), inputs as (
    select case when length(vendor)>=3 then replace(body,vendor,'') else body end as item, vendor from normalized
  ), candidates as (
    select item, item||' '||vendor as full_text from inputs
  ), rules(code,product,merchant) as (values
    ('WELFARE-DRINK','커피|음료|생수|아메리카노|카페라[떼테]|녹차|홍차|탄산수|주스|에스프레소',
      '스타벅스|starbucks|메가mgc커|메가엠지씨커피|컴포즈커피|투썸플레이스|빽다방|이디야|커피빈|coffee'),
    ('WELFARE-SNACK','간식|다과|과자|과일|쿠키|케이크|식빵|빵구입|빵구매|^빵$',
      '파리바게뜨|파리바게트|뚜레쥬르|뚜레주르|베이커리|빵집|제과점'),
    ('WELFARE-MEAL','식대|식사|식비|도시락|점심|중식비|석식비','식당|해장국|국밥|설렁탕|갈비|국수|김밥|찌개|한솥')
  )
  select case when count(*) filter(where item ~ product)=1 then min(code) filter(where item ~ product)
              when count(*)=1 then min(code) end
  from candidates cross join rules
  where full_text !~ '회의|이사회|총회|운영회|대의원|업무추진|접대|상품권|기프티콘|선불|충전|커피머신|커피기계|커피포트|커피필터|음료수납|렌탈|수리|비품|임대|환불|취소'
    and full_text !~ '회식|건강검진|건강진단|경조사|축의금|조의금|피복비|근무복|유니폼'
    and (item ~ product or full_text ~ product or full_text ~ merchant)
$$;

-- Read the actual saved detail rather than inferring a purchase from a store
-- name again. Only a single live document may supply a display label.
create function finance.linked_welfare_detail(finance.financial_activity_feed)
returns text language sql stable security invoker set search_path='' as $$
  select case when count(*)=1 then min(case d.code
    when 'WELFARE-DRINK' then '음료' when 'WELFARE-SNACK' then '간식'
    when 'WELFARE-GATHERING' then '회식' when 'WELFARE-HEALTH' then '건강검진'
    when 'WELFARE-CLOTHING' then '피복' when 'WELFARE-CONDOLENCE' then '경조사'
    when 'WELFARE-OTHER' then '기타' when 'WELFARE-MEAL' then '식대' end) end
  from finance.expense_resolutions e
  left join finance.expense_detail_items d on d.id=e.expense_detail_id and d.budget_id=e.budget_id
  where $1.origin_type='BANK_TRANSACTION' and $1.withdrawal_amount>0
    and e.organization_id=$1.organization_id and e.deleted_at is null and e.approval_status not in ('취소','반려')
    and (e.bank_transaction_id=case when $1.origin_type='BANK_TRANSACTION' then $1.source_record_id::uuid end
      or e.id in (select l.resolution_id from finance.expense_resolution_bank_transactions l
        where l.organization_id=$1.organization_id
          and l.bank_transaction_id=case when $1.origin_type='BANK_TRANSACTION' then $1.source_record_id::uuid end))
$$;
revoke all on function finance.welfare_detail_code(text,text),finance.linked_welfare_detail(finance.financial_activity_feed) from public,anon,authenticated;
grant execute on function finance.welfare_detail_code(text,text),finance.linked_welfare_detail(finance.financial_activity_feed) to service_role;

create or replace view finance.bank_expense_draft_manifest as
with direct_links as (
  select r.organization_id, r.id as resolution_id, r.resolution_no,
    r.approval_document_id, r.bank_transaction_id
  from finance.expense_resolutions r
  where r.deleted_at is null and r.bank_transaction_id is not null
), grouped_links as (
  select r.organization_id, r.id as resolution_id, r.resolution_no,
    r.approval_document_id, l.bank_transaction_id
  from finance.expense_resolution_bank_transactions l
  join finance.expense_resolutions r
    on r.organization_id=l.organization_id and r.id=l.resolution_id
  where r.deleted_at is null
), all_links as (
  select * from direct_links
  union
  select * from grouped_links
), source_rows as (
  select b.*,
    coalesce(nullif(b.raw_payload->>'transaction_date','')::date,
      (b.transacted_at at time zone 'Asia/Seoul')::date) as source_transaction_date
  from finance.bank_transactions b
  where b.deleted_at is null and b.withdrawal_amount>0
)
select
  b.organization_id,
  b.id as bank_transaction_id,
  b.source_transaction_date,
  b.withdrawal_amount as amount,
  b.counterparty,
  b.description,
  b.classification_status,
  b.confirmed_account_subject_id as account_subject_id,
  subject.name as account_subject_name,
  budgets.candidate_count as budget_candidate_count,
  case when budgets.candidate_count=1 then budgets.candidate_ids[1] end as budget_id,
  case when budgets.candidate_count=1 then budgets.candidate_names[1] end as budget_name,
  details.candidate_count as expense_detail_candidate_count,
  case when budgets.candidate_count=1 and details.candidate_count=1 then details.candidate_ids[1] end as expense_detail_id,
  case when budgets.candidate_count=1 and details.candidate_count=1 then details.candidate_names[1] end as expense_detail_name,
  linked.resolution_id as existing_resolution_id,
  linked.resolution_no as existing_resolution_no,
  linked.approval_document_id,
  voucher.id as voucher_id,
  voucher.voucher_no,
  duplicate.resolution_id as duplicate_resolution_id,
  duplicate.resolution_no as duplicate_resolution_no,
  case
    when linked.resolution_id is not null then 'EXISTING_LINK'
    when voucher.id is not null then 'HOLD'
    when b.classification_status<>'CONFIRMED' or b.confirmed_account_subject_id is null then 'HOLD'
    when coalesce(budgets.candidate_count,0)<>1 then 'HOLD'
    when coalesce(details.candidate_count,0)<>1 then 'HOLD'
    when duplicate.resolution_id is not null then 'HOLD'
    when concat_ws(' ',b.counterparty,b.description,b.memo) ~ '(차용|상환|급여|세금|법률|임대료)' then 'HOLD'
    else 'REVIEW_REQUIRED'
  end as eligibility,
  case when linked.resolution_id is null
      and voucher.id is null
      and b.classification_status='CONFIRMED'
      and b.confirmed_account_subject_id is not null
      and budgets.candidate_count=1
      and details.candidate_count=1
      and duplicate.resolution_id is null
      and concat_ws(' ',b.counterparty,b.description,b.memo) !~ '(차용|상환|급여|세금|법률|임대료)'
    then md5(concat_ws('|',
      date_trunc('month',b.source_transaction_date)::date::text,
      b.confirmed_account_subject_id::text,
      budgets.candidate_ids[1]::text,
      details.candidate_ids[1]::text,
      lower(regexp_replace(trim(concat_ws(' ',b.counterparty,b.description)),'\s+',' ','g'))
    ))
  end as recommendation_group_key,
  case
    when linked.resolution_id is not null then '기존 지출결의 연결을 우선 사용'
    when voucher.id is not null then '기존 전표 연결 검토 필요'
    when b.classification_status<>'CONFIRMED' or b.confirmed_account_subject_id is null then '계정과목 확정 필요'
    when coalesce(budgets.candidate_count,0)=0 then '활성 예산 연결 없음'
    when budgets.candidate_count>1 then '활성 예산이 여러 개라 선택 필요'
    when coalesce(details.candidate_count,0)=0 then '활성 세부항목 연결 없음'
    when details.candidate_count>1 then '활성 세부항목이 여러 개라 선택 필요'
    when duplicate.resolution_id is not null then '동일 일자·금액의 기존 결의서 연결 여부 확인 필요'
    when concat_ws(' ',b.counterparty,b.description,b.memo) ~ '(차용|상환|급여|세금|법률|임대료)' then '고위험 거래 별도 검토 필요'
    else '같은 회계월·계정과목 UUID·예산 UUID·세부항목 UUID·정확한 목적 문구 후보; 승인근거·증빙·세무 기준 확인 필요'
  end as recommendation_basis,
  case
    when linked.resolution_id is not null then '이미 지출결의에 연결됨'
    when voucher.id is not null then '기존 전표가 있음'
    when b.classification_status<>'CONFIRMED' or b.confirmed_account_subject_id is null then '미분류'
    when coalesce(budgets.candidate_count,0)<>1 then '예산 확정 필요'
    when coalesce(details.candidate_count,0)<>1 then '세부항목 확정 필요'
    when duplicate.resolution_id is not null then '중복 의심'
    when concat_ws(' ',b.counterparty,b.description,b.memo) ~ '(차용|상환|급여|세금|법률|임대료)' then '고위험 거래'
  end as hold_reason
from source_rows b
left join finance.account_subjects subject
  on subject.organization_id=b.organization_id
 and subject.id=b.confirmed_account_subject_id and subject.is_active
left join lateral (
  select count(*)::integer as candidate_count,
    array_agg(link.budget_id order by link.budget_id) as candidate_ids,
    array_agg(budget.budget_item order by link.budget_id) as candidate_names
  from finance.account_subject_budget_links link
  join approval.budgets budget
    on budget.organization_id=link.organization_id and budget.id=link.budget_id
   and budget.fiscal_year=extract(year from b.source_transaction_date)::integer
  where link.organization_id=b.organization_id
    and link.account_subject_id=b.confirmed_account_subject_id
    and link.status='ACTIVE'
) budgets on true
left join lateral (
  select count(*)::integer as candidate_count,
    array_agg(detail.id order by detail.id) as candidate_ids,
    array_agg(detail.name order by detail.id) as candidate_names
  from finance.expense_detail_items detail
  where budgets.candidate_count=1
    and detail.budget_id=budgets.candidate_ids[1]
    and detail.is_active
    and detail.status='CONFIRMED'
    -- Narrow the candidates only for a uniquely linked welfare budget.
    -- Missing or ambiguous evidence leaves the original manual review in place.
    and (subject.name is distinct from '복리후생비' or budgets.candidate_names[1] is distinct from '복리후생비'
      or detail.code=coalesce((
        select d.code from finance.expense_detail_items d
        where d.budget_id=budgets.candidate_ids[1] and d.is_active and d.status='CONFIRMED'
          and d.code=finance.welfare_detail_code(concat_ws(' ',b.description,b.memo),b.counterparty)
      ),detail.code))
) details on true
left join lateral (
  select link.resolution_id, link.resolution_no, link.approval_document_id
  from all_links link
  where link.organization_id=b.organization_id and link.bank_transaction_id=b.id
  order by link.resolution_id
  limit 1
) linked on true
left join lateral (
  select v.id, v.voucher_no
  from finance.vouchers v
  where v.organization_id=b.organization_id and v.bank_transaction_id=b.id
    and v.deleted_at is null and v.approval_status<>'취소'
  order by v.created_at desc, v.id desc
  limit 1
) voucher on true
left join lateral (
  select r.id as resolution_id, r.resolution_no
  from finance.expense_resolutions r
  where r.organization_id=b.organization_id and r.deleted_at is null
    and r.actual_expense_date=b.source_transaction_date
    and r.total_payment_amount=b.withdrawal_amount
    and r.id is distinct from linked.resolution_id
  order by r.created_at, r.id
  limit 1
) duplicate on true;

revoke all on finance.bank_expense_draft_manifest from public, anon, authenticated;
grant select on finance.bank_expense_draft_manifest to service_role;
notify pgrst,'reload schema';
