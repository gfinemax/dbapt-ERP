-- Operating classifications are separate from bank confirmations and signed postings.
create table finance.postal_classifications_2026 (
  organization_id uuid not null,
  source_kind text not null check (source_kind in ('BANK','RESOLUTION','RULE')),
  source_id text not null,
  account_id uuid not null,
  previous_account_id uuid not null,
  previous_classified_at timestamptz,
  previous_state jsonb not null,
  installed_by text not null default session_user,
  installed_at timestamptz not null default now(),
  primary key (organization_id,source_kind,source_id),
  foreign key (organization_id,account_id) references finance.operating_subjects_2026
);
alter table finance.postal_classifications_2026 enable row level security;
revoke all on finance.postal_classifications_2026 from public,anon,authenticated,service_role;
grant select (organization_id,source_kind,source_id,account_id,previous_account_id,previous_classified_at)
  on finance.postal_classifications_2026 to service_role;

-- PostgREST computed field. A new bank review supersedes this one-time mapping.
create function finance.operating_bank_account_2026(finance.financial_activity_feed)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',s.id,'name',s.name)
  from finance.postal_classifications_2026 p
  join finance.account_subjects s on s.organization_id=p.organization_id and s.id=p.account_id
  join finance.bank_transactions b on b.organization_id=p.organization_id and b.id=case when p.source_kind='BANK' then p.source_id::uuid end
  where $1.origin_type='BANK_TRANSACTION' and p.organization_id=$1.organization_id
    and p.source_kind='BANK' and p.source_id=$1.source_record_id
    and b.deleted_at is null and b.withdrawal_amount>0 and b.classification_status='CONFIRMED'
    and b.confirmed_account_subject_id=p.previous_account_id
    and b.classified_at is not distinct from p.previous_classified_at
    and s.is_active and s.subject_type='지출' and s.normal_balance='차변'
$$;
revoke all on function finance.operating_bank_account_2026(finance.financial_activity_feed) from public,anon,authenticated;
grant execute on function finance.operating_bank_account_2026(finance.financial_activity_feed) to service_role;

-- Include direct ledger imports. Do not create a confirmation on behalf of a
-- previous reviewer. An explicit active admin rule still takes precedence.
create function finance.recommend_postal_account_on_insert()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  description_key text;
  target uuid;
begin
  if new.deleted_at is not null or new.withdrawal_amount<=0 or new.deposit_amount>0
    or new.classification_status not in ('UNREVIEWED','RECOMMENDED')
    or new.confirmed_account_subject_id is not null
    or coalesce(trim(new.uploaded_account_title),'') not in ('','통신비','우편료','우편비','우편발송비')
    or new.transacted_at<'2026-01-01 00:00+09' then return new; end if;
  description_key:=regexp_replace(regexp_replace(new.description,'[[:space:]]','','g'),'전자우편|우편번호','','g');
  if not (description_key ~ '일반우편|등기우편|우편(물|발송|요금|료|비|배달|접수)|우표(구매|구입|대금)|준등기|빠른등기|익일특급|등기(발송|발신|소포)|내용증명(우편|발송|송달)|국제특급우편'
    or (description_key ~ '우편$|우편송부|우편으로발송|우편대금|우편반송|우편취급|우편수발|보통등기|일반등기|^우표$|^내용증명$|우체국|우정사업본부'
      and description_key !~ '보험|예금|적금|송금|금융|이체|알뜰폰|전화요금|인터넷요금|법무|소유권|등기부|부동산|수수료|쇼핑'))
    then return new; end if;
  select s.id into target from finance.postal_classifications_2026 p
    join finance.account_subjects s on s.id=p.account_id and s.organization_id=p.organization_id
    where p.organization_id=new.organization_id and p.source_kind='RULE'
      and s.is_active and s.name='도서인쇄비' and s.is_primary and s.subject_type='지출';
  if target is not null then
    new.recommended_account_subject_id:=target;
    new.recommended_account_subject_name:='도서인쇄비';
    new.match_status:='자동추천';
    new.classification_status:='RECOMMENDED';
    new.recommendation_reason:='우편 발송 추천 · 인쇄·우편비 (우체국 거래는 발송 여부 확인)';
  end if;
  return new;
end $$;
revoke all on function finance.recommend_postal_account_on_insert() from public,anon,authenticated;
create trigger recommend_postal_account_on_insert before insert on finance.bank_transactions
  for each row execute function finance.recommend_postal_account_on_insert();
