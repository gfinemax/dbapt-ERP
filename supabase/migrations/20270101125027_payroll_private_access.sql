-- Access is restricted to server-side operations with verified organization and administrator.
create policy payroll_server_only on finance.payroll_people as restrictive for all to anon,authenticated using (false) with check (false);
create policy payroll_server_only on finance.payroll_rates as restrictive for all to anon,authenticated using (false) with check (false);
create policy payroll_server_only on finance.payroll_entries as restrictive for all to anon,authenticated using (false) with check (false);
create policy payroll_server_only on finance.payroll_matches as restrictive for all to anon,authenticated using (false) with check (false);
create policy payroll_server_only on finance.payroll_log as restrictive for all to anon,authenticated using (false) with check (false);
create index payroll_matches_bank on finance.payroll_matches(bank_id);
