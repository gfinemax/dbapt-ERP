-- Set app.operating_org locally in a transaction. This one-time cutover
-- refuses drift, partial allocations, stale document mappings or a second run.
do $postal$
declare
  org constant uuid:=current_setting('app.operating_org')::uuid;
  target uuid;
  comm uuid;
  affected integer;
  linked integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(org::text,739));
  select id into strict target from finance.account_subjects where organization_id=org
    and name='도서인쇄비' and code='OPERATING-PRINT' and is_active and is_primary and subject_type='지출';
  select id into strict comm from finance.account_subjects where organization_id=org
    and name='통신비' and code='OPERATING-COMM' and is_active and is_primary;

  insert into finance.postal_classifications_2026
    (organization_id,source_kind,source_id,account_id,previous_account_id,previous_state)
  select org,'RULE',r.id::text,target,r.account_subject_id,to_jsonb(r)
    from finance.bank_transaction_counterparty_rules r
    where r.organization_id=org and r.status='ACTIVE' and r.direction='WITHDRAWAL'
      and r.match_text='우정사업본부(우체국)' and r.account_subject_id=comm for update;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'Postal rule changed'; end if;

  insert into finance.postal_classifications_2026
    (organization_id,source_kind,source_id,account_id,previous_account_id,previous_classified_at,previous_state)
  select org,'BANK',b.id::text,target,comm,b.classified_at,
    jsonb_build_object('amount',b.withdrawal_amount,'status',b.classification_status,
      'evidence',case when b.description ~ '우편물?발송' then 'POSTAGE' else 'MERCHANT_COMM' end)
    from finance.bank_transactions b where b.organization_id=org and b.deleted_at is null
      and b.transacted_at>='2026-01-01 00:00+09' and b.transacted_at<'2027-01-01 00:00+09'
      and b.withdrawal_amount>0 and b.deposit_amount=0
      and b.classification_status='CONFIRMED' and b.confirmed_account_subject_id=comm
      and b.description ~ '우정사업본부|우체국|우편물?발송'
      and b.description !~ '보험|예금|적금|송금|금융|이체|알뜰폰|전화요금|인터넷요금|법무|소유권|등기부|부동산|수수료|쇼핑'
    for update;
  get diagnostics affected=row_count;
  if affected<>31 or (select sum((previous_state->>'amount')::numeric)
    from finance.postal_classifications_2026 where organization_id=org and source_kind='BANK')<>620190
    then raise exception 'Postal withdrawal set changed'; end if;

  insert into finance.postal_classifications_2026
    (organization_id,source_kind,source_id,account_id,previous_account_id,previous_state)
  select org,'RESOLUTION',a.resolution_id,target,a.account_id,to_jsonb(a)
    from finance.operating_document_accounts_2026 a
    join finance.expense_resolutions e on e.organization_id=org and e.id=a.resolution_id
    cross join lateral (
      select count(*) n,count(p.source_id) matched,sum((p.previous_state->>'amount')::numeric) total
      from finance.vat_bank_ids(e) t(id)
      left join finance.postal_classifications_2026 p on p.organization_id=org
        and p.source_kind='BANK' and p.source_id=t.id::text
    ) w
    where a.organization_id=org and e.deleted_at is null and e.resolution_no like '지결-2026-%'
      and a.stamp=finance.operating_account_stamp_2026(e)
      and ((a.account_id=comm and w.n>0 and w.n=w.matched and w.total=e.total_payment_amount)
        or (e.resolution_no='지결-2026-0007' and w.n=0 and e.total_payment_amount=40120
          and e.subject='납입금 확인 2차 안내문 우편발송' and finance.operating_account_2026(e)='지급임차료'))
    for update of a,e;
  get diagnostics affected=row_count;
  select count(distinct t.id) into linked from finance.postal_classifications_2026 p
    join finance.expense_resolutions e on e.organization_id=p.organization_id and e.id=p.source_id
    cross join lateral finance.vat_bank_ids(e) t(id)
    where p.organization_id=org and p.source_kind='RESOLUTION';
  if affected<>19 or linked<>30 then raise exception 'Check postal allocation totals (%, %)',affected,linked; end if;

  update finance.operating_document_accounts_2026 a set account_id=target,installed_at=now()
    from finance.postal_classifications_2026 p where a.organization_id=org and p.organization_id=org
      and p.source_kind='RESOLUTION' and p.source_id=a.resolution_id;
  update finance.bank_transaction_counterparty_rules r set status='INACTIVE',updated_at=now()
    from finance.postal_classifications_2026 p where r.organization_id=org and p.organization_id=org
      and p.source_kind='RULE' and p.source_id=r.id::text;
end $postal$;
