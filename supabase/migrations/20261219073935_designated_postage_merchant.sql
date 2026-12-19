-- The organization that installed the postal chart has designated this exact
-- withdrawal description as postage. Older, reviewed transactions retain
-- their original bank confirmation and their existing operating assignment.
create function finance.classify_postage_merchant()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  target uuid;
begin
  if new.deleted_at is not null or new.withdrawal_amount<=0 or new.deposit_amount<>0
    or new.transacted_at<'2026-01-01 00:00+09'
    or new.classification_status not in ('UNREVIEWED','RECOMMENDED')
    or new.confirmed_account_subject_id is not null
    or regexp_replace(new.description,'[[:space:]]','','g')<>'우정사업본부(우체국)'
    then return new; end if;

  -- A later explicit administrator rule takes priority via the AFTER trigger.
  if exists (select from finance.bank_transaction_counterparty_rules r
    where r.organization_id=new.organization_id and r.direction='WITHDRAWAL' and r.status='ACTIVE'
      and r.normalized_match_text=finance.normalize_bank_transaction_rule_key(new.description))
    then return new; end if;

  select s.id into target from finance.postal_classifications_2026 p
    join finance.account_subjects s on s.organization_id=p.organization_id and s.id=p.account_id
    where p.organization_id=new.organization_id and p.source_kind='RULE'
      and s.is_active and s.is_primary and s.subject_type='지출' and s.normal_balance='차변'
      and s.name='도서인쇄비' and s.code='OPERATING-PRINT';
  if target is not null then
    new.recommended_account_subject_id:=target;
    new.recommended_account_subject_name:='도서인쇄비';
    new.match_status:='자동추천';
    new.recommendation_reason:='자동 분류 · 우정사업본부(우체국) 출금 · 우편발송비';
    new.confirmed_account_subject_id:=target;
    new.classification_status:='CONFIRMED';
    new.classified_at:=now();
    -- This is a system import, never a review by the former rule author.
    new.classified_by:=null;
  end if;
  return new;
end $$;
revoke all on function finance.classify_postage_merchant() from public,anon,authenticated;

-- BEFORE triggers run alphabetically. The general recommendation trigger
-- skips rows already classified by this exact match.
create trigger classify_postage_merchant before insert on finance.bank_transactions
  for each row when (new.withdrawal_amount>0 and new.deposit_amount=0)
  execute function finance.classify_postage_merchant();
