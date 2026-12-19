-- Run once in a transaction with SET LOCAL app.operating_org = '<organization UUID>'.
-- No adjustment, policy confirmation, bank categorization or posting is performed.
do $install$
declare
  org constant uuid:=current_setting('app.operating_org')::uuid;
  line record;
  prior finance.account_subjects;
  saved finance.account_subjects;
begin
  perform set_config('TimeZone','UTC',true);
  perform pg_advisory_xact_lock(hashtextextended(org::text,739));
  perform pg_advisory_xact_lock(hashtextextended(org::text,0));
  perform 1 from finance.operating_decision_2026 d
    join core.organizations o on o.id=d.organization_id and o.status='active'
    join approval.budget_plan_versions v on v.id=d.plan_id and v.organization_id=d.organization_id
      and v.status='ACTIVE' and v.fiscal_year=2026
    where d.organization_id=org and d.status='PENDING' and d.activated_at is null
      and d.proposal=(select jsonb_agg(to_jsonb(c)||jsonb_build_object('budget',b.budget_item,'budgetId',b.id)
        order by pos,code) from finance.operating_chart_2026() c join approval.budgets b
        on b.organization_id=org and b.fiscal_year=2026 and b.budget_code=c.code)
    for update of d;
  if not found or exists(select from finance.operating_subjects_2026 where organization_id=org)
    then raise exception 'Check organization, pending proposal and previous installation'; end if;
  for line in select account,section,min(pos) first_pos,row_number() over(order by min(pos)) seq
    from finance.operating_chart_2026() group by account,section order by min(pos)
  loop
    if (select count(*) from finance.account_subjects where organization_id=org and subject_type='지출'
      and name=line.account)>1 then raise exception 'Duplicate account %',line.account; end if;
    select * into prior from finance.account_subjects where organization_id=org and subject_type='지출'
      and name=line.account for update;
    if not found then
      insert into finance.account_subjects(organization_id,code,name,subject_type,normal_balance,
        business_category,source,sort_order,is_active,is_primary,primary_order)
      values(org,'OP26-'||lpad(line.first_pos::text,2,'0'),line.account,'지출','차변',
        line.section,'운영비 예산안',line.first_pos,true,true,line.seq) returning * into saved;
    elsif prior.is_active and prior.normal_balance='차변' then
      update finance.account_subjects set is_primary=true,primary_order=line.seq,updated_at=now()
        where id=prior.id returning * into saved;
    else raise exception 'Inactive or credit account %',line.account;
    end if;
    insert into finance.operating_subjects_2026(organization_id,account_id,original,applied)
      values(org,saved.id,case when prior.id is not null then to_jsonb(prior) end,to_jsonb(saved));
  end loop;
  if (select count(*) from finance.operating_subjects_2026 where organization_id=org)<>17
    then raise exception 'Unexpected chart'; end if;

  with docs as materialized (
    select e.id,finance.operating_account_stamp_2026(e) source_stamp,finance.operating_check_2026(e) r
    from finance.expense_resolutions e where e.organization_id=org and e.deleted_at is null
      and extract(year from finance.expense_vat_month(e))=2026
  ), aliases(old_title,title) as (
    select distinct account,account from finance.operating_chart_2026()
    union all values ('복리후생비(식대)','복리후생비'),('여비교통비(주유)','여비교통비'),
      ('여비교통비(주차료)','여비교통비'),('임대료','지급임차료'),('사무용품비','소모품비')
    union all values ('사업추진비','업무추진비'), ('운영비','소모품비'), ('운영비','지급임차료')
  )
  insert into finance.operating_document_accounts_2026(organization_id,resolution_id,account_id,original_title,stamp)
    select org,d.id,s.account_id,r->>'account',d.source_stamp from docs d
    join aliases x on x.old_title=r->>'account'
    join finance.operating_subjects_2026 s on s.organization_id=org and s.applied->>'name'=x.title
    where r->>'blocked' is null
      and (r->>'split' is null or x.title='소모품비')
      and (x.old_title<>'사업추진비' or (r->>'code'='PROMOTION-BUSINESS' and r->>'debits'=x.title
        and exists(select from jsonb_array_elements(r->'withdrawals') w where w->>'account'=x.title)))
      and (x.old_title<>'운영비' or (x.title='소모품비' and r->>'split' is not null)
        or (x.title='지급임차료' and r->>'budget'='운영비 > 임대료' and r->>'split' is null))
      and (r->>'budgetId' is null or exists(select from finance.operating_chart_2026() c
        where c.code=r->>'code' and c.pos=(r->>'suggestion')::int and c.account=x.title))
      and not exists(select from jsonb_array_elements(r->'withdrawals') w
        cross join lateral (values(w->>'account'),(w->>'debit')) t(label)
        where label is not null and label not in (x.title,x.old_title));
end $install$;
