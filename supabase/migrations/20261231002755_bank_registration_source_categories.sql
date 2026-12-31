-- Additional evidence for imports with an explicit source category and no account title.
create index bank_registration_approved_vendor on finance.expense_resolutions
  (organization_id,finance.normalize_bank_transaction_rule_key(resolution_data->>'vendorName'),actual_expense_date)
  where deleted_at is null and (approval_status='승인완료' or voucher_status='전표확정');

create or replace function finance.bank_registration_choice(b finance.bank_transactions)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  category text := nullif(btrim(b.uploaded_major_category),'');
  wd boolean := b.withdrawal_amount>0;
  k text := finance.normalize_bank_transaction_rule_key(b.description);
  period_start timestamp := date_trunc('year',b.transacted_at at time zone 'Asia/Seoul');
  supplied text := nullif(btrim(b.uploaded_account_title),'');
  existing_name text := nullif(btrim(b.recommended_account_subject_name),'');
  target uuid;
  title text;
  basis text;
  certain boolean := false;
  matches integer;
  subjects integer;
  evidence text[];
  linked boolean := false;
begin
  if b.deleted_at is not null or b.classification_status not in ('UNREVIEWED','RECOMMENDED')
    or (b.id is not null and exists(select 1 from finance.bank_transaction_sheet_field_overrides o
      where o.bank_transaction_id=b.id and o.field_name='DESCRIPTION' and o.apply_status='APPLIED'))
    or b.confirmed_account_subject_id is not null or b.classified_by is not null
    or nullif(btrim(b.classification_note),'') is not null or b.resolution_status='REFUND_TARGET'
    or not ((wd and b.deposit_amount=0) or (b.withdrawal_amount=0 and b.deposit_amount>0))
    or b.transaction_kind is not null and b.transaction_kind<>(case when wd then '출금' else '입금' end)
    or exists(select 1 from finance.reimbursement_periods p where p.organization_id=b.organization_id
      and p.month=date_trunc('month',b.transacted_at at time zone 'Asia/Seoul')::date and p.status='CLOSED')
  then return null; end if;

  -- The existing administrator trigger remains responsible for explicit rule audit entries.
  select r.account_subject_id into target from finance.bank_transaction_counterparty_rules r
    where r.organization_id=b.organization_id and r.status='ACTIVE' and r.normalized_match_text=k
      and r.direction=case when wd then 'WITHDRAWAL' else 'DEPOSIT' end;
  if target is not null then
    basis:='관리자 확정 규칙';
    certain:=true;
  end if;

  if b.id is not null then
    if exists(select 1 from finance.workflow_payments where bank_transaction_id=b.id)
      or exists(select 1 from finance.workflow_transfers where withdrawal_id=b.id or deposit_id=b.id)
      or exists(select 1 from finance.personal_reimbursements where bank_transaction_id=b.id)
      or exists(select 1 from finance.expense_resolution_bank_transactions where bank_transaction_id=b.id)
    then return null; end if;
    select array_agg(distinct x.name) filter(where x.name not in ('','-','운영비','미지정','미분류')), count(*)>0
      into evidence,linked from (
        select case when jsonb_array_length(coalesce(nullif(r.resolution_data->'accountAllocations','null'),'[]'))>1
          then '복합계정' else coalesce(nullif(r.resolution_data#>>'{accountAllocations,0,accountTitle}',''),
            r.resolution_data->>'representativeAccountTitle') end as name
        from finance.expense_resolutions r where r.organization_id=b.organization_id and r.bank_transaction_id=b.id
          and r.deleted_at is null and r.approval_status not in ('반려','취소')
        union all
        select s.name from finance.vouchers v left join finance.voucher_lines l on l.voucher_id=v.id
          and (case when wd then l.debit_amount else l.credit_amount end)>0
          left join finance.account_subjects s on s.organization_id=v.organization_id and s.id=l.account_subject_id
        where v.organization_id=b.organization_id and v.bank_transaction_id=b.id and v.deleted_at is null
      ) x;
    if cardinality(evidence)>1 then return null; end if;
    if evidence[1] is not null and target is null then
      title:=evidence[1]; basis:='연결된 결의서·전표의 계정';
    end if;
  end if;
  if basis is null and supplied is not null then
    title:=supplied; basis:='업로드 계정 일치';
  end if;

  -- A specific source classification is never a pretext to post to a different account.
  -- Retain legacy names with no current chart entry as unconfirmed candidates.
  if basis is null and existing_name is null and category is not null
    and length(category) between 2 and 100 and category !~ '^(미분류|미지정|확인 ?필요|운영비|수입|지출|사업비|기타|지출-|수입-|계좌대체|예비비|이체|입금$|출금$)'
  then
    if exists(select 1 from finance.account_subjects s where s.organization_id=b.organization_id and s.name=category) then
      title:=category; basis:='원본 항목구분 일치';
    elsif category in ('지구단위설계용역','신탁수수료','세무용역비','변호사비') and wd then
      title:=case category when '지구단위설계용역' then '지구단위(도시설계)용역비'
        when '신탁수수료' then '신탁관련비용' when '세무용역비' then '세무회계용역비'
        when '변호사비' then '소송 및 법무용역비' end;
      basis:='원본 항목구분 추천';
    elsif category ~ '^(동일관련자|동일대여금|분양선수금|예비조합원|조합원$|차입금|가수금상계|토지매입대금|[가-힣]{2,4}토지매입대금|소방설비설계용역|지급이자|설계용역비|철거비|사무실비품외)' then
      return jsonb_build_object('id',null,'name',category,'reason','원본 항목구분 · 계정 연결 필요','confirmed',false);
    end if;
  end if;

  if basis is null and length(k)>=2 and k !~ '이체|대체|환불|취소|반환|상환|가수금|차입|총회|이사회|회의|접대|예비비|^[0-9]+$' then
    select count(*),count(distinct h.confirmed_account_subject_id),min(h.confirmed_account_subject_id::text)::uuid
      into matches,subjects,target
    from finance.bank_transactions h
    where h.organization_id=b.organization_id and h.deleted_at is null and h.classification_status='CONFIRMED'
      and h.confirmed_account_subject_id is not null and h.classified_by is not null
      and coalesce(h.recommendation_reason,'') not like '관리자 확정 자동 규칙%'
      and finance.normalize_bank_transaction_rule_key(h.description)=k
      and h.transacted_at>=period_start at time zone 'Asia/Seoul'
      and h.transacted_at<(period_start+interval '1 year') at time zone 'Asia/Seoul'
      and (case when wd then h.withdrawal_amount>0 and h.deposit_amount=0 else h.deposit_amount>0 and h.withdrawal_amount=0 end)
      and not exists(select 1 from finance.bank_transaction_sheet_field_overrides o
        where o.bank_transaction_id=h.id and o.field_name='DESCRIPTION' and o.apply_status='APPLIED');
    if subjects>1 then return null; end if;
    if subjects=1 then
      basis:='같은 연도·적요·입출금 방향의 확정 이력 '||matches||'건';
      certain:=wd and matches>=2 and k !~ '쿠팡|다이소|마켓|마트|편의점|네이버|페이|관리단|홈플러스|지에스25|세븐일레븐|씨유|^[가-힣]{2,3}$';
    end if;
  end if;

  if basis is null and wd and length(k)>=2 and k !~ '이체|대체|환불|취소|반환|상환|가수금|차입|총회|이사회|회의|접대|예비비|^[0-9]+$' then
    select count(distinct account),min(account) into subjects,title from (
      select coalesce(nullif(e.resolution_data#>>'{accountAllocations,0,accountTitle}',''),
                      e.resolution_data->>'representativeAccountTitle') as account
      from finance.expense_resolutions e
      where e.organization_id=b.organization_id and e.deleted_at is null
        and e.actual_expense_date>=period_start::date and e.actual_expense_date<(period_start+interval '1 year')::date
        and finance.normalize_bank_transaction_rule_key(e.resolution_data->>'vendorName')=k
        and (e.approval_status='승인완료' or e.voucher_status='전표확정')
        and e.resolution_data->>'resolutionType'='SINGLE'
        and jsonb_array_length(coalesce(nullif(e.resolution_data->'accountAllocations','null'),'[]'))<=1
    ) h where account not in ('','-','운영비','미지정','미분류');
    if subjects>1 then return null; end if;
    if subjects=1 then basis:='같은 연도 거래처의 승인·전표확정 이력'; end if;
  end if;
  if basis is null and existing_name is not null then
    title:=existing_name; basis:='기존 추천 계정 일치';
  end if;
  if basis is null and k<>'' then
    title:=case
      when not wd and k ~ '캐시백|캐쉬백' then '기타수입(캐쉬백)'
      when not wd and k ~ '^(예금)?결산이자$' then '기타수입'
      when not wd then null
      when k ~ '환불|취소|이체|대체|반환|상환|가수금|차입|이사회|총회|회의|접대|상품권|예비비' then null
      when k ~ '주차|아이파킹' then '여비교통비(주차료)'
      when k ~ '택시|한국철도공사|고속버스|통행료' then '여비교통비'
      when k ~ '주유소|주유비' then '여비교통비(주유)'
      when k ~ '수수료|발급비용' then '지급수수료'
      when k ~ 'lg유풀러스|전화|인터넷|통신비|kt요금|lg요금|lgu[+]|sms이용료|쳇gpt|챗gpt|쳇지피티|chatgpt' then '통신비'
      when k ~ '한전요금|전기요금|전기세금|수도요금|도시가스' then '수도광열비'
      when k ~ '인쇄비|봉투제작|명함제작|직원명함|봉투[0-9]+매' then '도서인쇄비'
      when k ~ '사무용품|문구점' then '사무용품비'
      when k ~ '복사용지|토너|소모품|화장지' then '소모품비'
      when k ~ '세무기장|세무정리|세무회계' then '세무회계용역비'
      when k='지구단위용역비' then '지구단위(도시설계)용역비'
      when k ~ '급여$' then '급여'
      when k='임대료' then '임대료'
      when finance.welfare_detail_code(b.description,b.description) is not null
        or k ~ '순대국|감자탕|커피팩토리|밥상|바나프레소|맘스터치|갈비|쭈꾸미|커피전문점' then '복리후생비'
    end;
    basis:='입출금 방향·적요 추천';
  end if;

  select count(*),min(s.id::text)::uuid,min(s.name) into subjects,target,title
    from finance.account_subjects s where s.organization_id=b.organization_id and s.is_active
      and (case when wd then s.subject_type='지출' and s.normal_balance='차변' else s.subject_type='수입' and s.normal_balance='대변' end)
      and (case when target is not null then s.id=target else s.name=title end);
  if subjects<>1 or title='예비비' or (evidence[1] is not null and evidence[1]<>title)
    or (supplied is not null and supplied<>title)
    or (b.recommended_account_subject_id is not null and b.recommended_account_subject_id<>target)
    or (existing_name is not null and existing_name<>title)
  then return null; end if;
  certain:=certain and not linked;
  if not certain and b.classification_status='RECOMMENDED' and b.recommended_account_subject_id is not null then return null; end if;
  return jsonb_build_object('id',target,'name',title,'reason',basis,'confirmed',certain);
end $$;

create or replace function finance.classify_bank_registration()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  choice jsonb;
  candidate finance.bank_transactions;
begin
  -- AFTER INSERT applies explicit administrator rules, including its existing audit trail.
  candidate:=new;
  candidate.id:=null;
  choice:=finance.bank_registration_choice(candidate);
  if choice is null or choice->>'reason'='관리자 확정 규칙' then return new; end if;
  new.recommended_account_subject_id:=(choice->>'id')::uuid;
  new.recommended_account_subject_name:=choice->>'name';
  new.match_status:=case when choice->>'id' is null then '신규후보' when nullif(btrim(new.uploaded_account_title),'') is null then '자동추천' else '업로드분류' end;
  new.recommendation_reason:='은행 등록 자동분류 · '||(choice->>'reason');
  new.classification_status:='RECOMMENDED';
  if (choice->>'confirmed')::boolean then
    new.confirmed_account_subject_id:=new.recommended_account_subject_id;
    new.classified_at:=clock_timestamp();
    new.classification_status:='CONFIRMED';
  end if;
  return new;
end $$;

create or replace function finance.preview_bank_registration(p_org uuid,p_rows jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('line',e->'line','choice',finance.bank_registration_choice(
    jsonb_populate_record(null::finance.bank_transactions,jsonb_build_object(
      'organization_id',p_org,'description',e->>'description','transacted_at',e->>'date',
      'withdrawal_amount',case when e->>'direction'='출금' then 1 else 0 end,
      'deposit_amount',case when e->>'direction'='입금' then 1 else 0 end,
      'uploaded_major_category',e->>'category','uploaded_account_title',e->>'title','recommended_account_subject_name',e->>'recommendation',
      'classification_status','UNREVIEWED'))))),'[]')
  from jsonb_array_elements(p_rows) e
$$;
notify pgrst,'reload schema';
