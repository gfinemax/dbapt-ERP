-- Read-only checks. No approvals, budget confirmations or vouchers are created.
do $test$
declare
  org constant uuid := '9641e5ba-4640-4db1-bf18-23aa7acadf83';
  r finance.expense_resolutions;
  s jsonb;
  pending numeric;
  approved numeric;
begin
  r.organization_id := org;
  r.actual_expense_date := '2026-12-18';
  r.budget_month := '2026-12-01';
  r.resolution_data := '{"expenseType":"운영비","budgetItem":"일반운영비>도서인쇄비"}';
  r.subject := '임시총회책자비용';
  if finance.project_expense_source(r) is distinct from 'INCIDENTAL' then
    raise exception 'Unambiguous meeting was missed';
  end if;
  r.project_name := '사무국 운영관리';
  if finance.project_expense_source(r) is not null then raise exception 'General alias misrouted'; end if;
  r.project_name := '2026년 일반운영';
  if finance.project_expense_source(r) is not null then raise exception 'General project misrouted'; end if;
  r.project_name := 'ERP 구축';
  if finance.project_expense_source(r) is distinct from 'INCIDENTAL' then raise exception 'Custom project missed'; end if;
  r.subject := '사업비 대출 이자';
  if finance.project_expense_source(r) is distinct from 'REVIEW' then raise exception 'Finance review missed'; end if;
  r.project_name := '사업부지 매입';
  r.subject := '계약금';
  if finance.project_expense_source(r) is distinct from 'REVIEW' then raise exception 'Land review missed'; end if;
  r.actual_expense_date := '2027-01-01';
  if finance.project_expense_source(r) is not null then raise exception 'Year leaked'; end if;
  r.actual_expense_date := '2026-12-18';
  r.organization_id := '00000000-0000-0000-0000-000000000000';
  if finance.project_expense_source(r) is not null then raise exception 'Organization leaked'; end if;

  if exists (select from finance.annual_budget_entries(org) e join finance.project_expense_entries(org) p
       on e.source_kind='RESOLUTION' and e.source_id=p.id)
     or exists (select from finance.project_expense_entries(org) group by id having count(*)>1)
    then raise exception 'Duplicate project charge'; end if;
  select coalesce(sum(amount) filter(where state='PENDING'),0),
         coalesce(sum(amount) filter(where state='APPROVED'),0)
    into pending,approved from finance.project_expense_entries(org) where source='INCIDENTAL';
  s := finance.incidental_funding_summary(org);
  if (s->>'projectPending')::numeric is distinct from pending
    or (s->>'projectApproved')::numeric is distinct from approved
    or ((s->>'revision')::integer=0 and s->>'external' is not null)
    then raise exception 'Inconsistent project totals or confirmation'; end if;
end $test$;
