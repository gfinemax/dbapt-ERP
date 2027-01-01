-- Disposable PostgreSQL fixture only, never run against an operational organization.
begin;
do $$
declare org uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); person uuid:=gen_random_uuid();
 bank uuid:=gen_random_uuid(); loan uuid:=gen_random_uuid(); rev bigint:=0; s jsonb; a uuid; b uuid; src text; cmd jsonb;
begin
 insert into core.organizations(id) values(org);
 insert into finance.reimbursement_members(organization_id,user_id,display_name,permissions,active)
 values(org,u,'작성자',array['ADMIN'],true),(org,peer,'검토자',array['ADMIN'],true);
 insert into finance.payroll_people(organization_id,id,name,title,member_id) values(org,person,'직원','테스트',u);
 insert into finance.bank_transactions(id,organization_id,description,withdrawal_amount,deposit_amount,transacted_at)
 values(bank,org,'미지급급여',500,0,'2026-10-01'),(loan,org,'급여 차용금',300,0,'2026-10-01');
 begin
   perform finance.payroll_snapshot(org,gen_random_uuid(),2026);
   raise exception 'unexpected access';
 exception when others then if sqlerrm not like '%권한%' then raise; end if; end;
 rev:=finance.payroll_change(org,u,rev,jsonb_build_object('op','rate','person',person,'month','2026-01','gross',350,'code','LABOR-STAFF','basis','테스트'));
 cmd:=jsonb_build_object('op','entry','kind','salary','person',person,'month','2026-06','gross',350,'tax',30,'insurance',20);
 rev:=finance.payroll_change(org,u,rev,cmd);
 begin perform finance.payroll_change(org,u,rev,cmd); raise exception 'duplicate salary'; exception when unique_violation then null; end;
 begin perform finance.payroll_change(org,u,0,cmd); raise exception 'stale revision'; exception when others then if sqlerrm not like '%새로고침%' then raise; end if; end;
 rev:=finance.payroll_change(org,u,rev,cmd||'{"month":"2026-07"}'::jsonb);
 begin
   perform finance.payroll_change(org,u,rev,jsonb_build_object('op','month','month','2026-08','rows',jsonb_build_array(cmd,cmd)));
   raise exception 'batch duplicate';
 exception when unique_violation then null; end;
 if exists(select from finance.payroll_entries where organization_id=org and period='2026-08-01') then raise exception 'partial batch'; end if;
 s:=finance.payroll_snapshot(org,u,2026);
 a:=(s#>>'{entries,1,id}')::uuid; b:=(s#>>'{entries,0,id}')::uuid;
 select finance.payroll_stamp(t) into src from finance.bank_transactions t where id=bank;
 cmd:=jsonb_build_object('op','match','id',bank,'stamp',src,'parts',jsonb_build_array(jsonb_build_object('entry',a,'amount',300),jsonb_build_object('entry',b,'amount',200)));
 begin perform finance.payroll_change(org,u,rev,jsonb_set(cmd,'{parts,0,amount}','301')); raise exception 'overpay'; exception when others then if sqlerrm not like '%초과%' then raise; end if; end;
 begin perform finance.payroll_change(org,u,rev,jsonb_set(cmd,'{parts,0,amount}','299')); raise exception 'partial'; exception when others then if sqlerrm not like '%합계%' then raise; end if; end;
 begin perform finance.payroll_change(org,u,rev,cmd||jsonb_build_object('id',loan,'stamp',(select finance.payroll_stamp(t) from finance.bank_transactions t where id=loan)));
 raise exception 'loan'; exception when others then if sqlerrm not like '%차입금%' then raise; end if; end;
 rev:=finance.payroll_change(org,u,rev,cmd);
 begin perform finance.payroll_change(org,u,rev,cmd); raise exception 'bank reused'; exception when others then if sqlerrm not like '%이미 연결%' then raise; end if; end;
 cmd:=cmd||'{"op":"review"}'::jsonb;
 begin perform finance.payroll_change(org,u,rev,cmd); raise exception 'self review'; exception when others then if sqlerrm not like '%지급 대상자%' then raise; end if; end;
 rev:=finance.payroll_change(org,peer,rev,cmd);
 s:=finance.payroll_snapshot(org,u,2026);
 if (select sum(amount) from finance.payroll_matches where organization_id=org and checked_by=peer) is distinct from 500::numeric
    or jsonb_array_length(s->'bank')<>2 then raise exception 'wrong total'; end if;
 rev:=finance.payroll_change(org,u,rev,cmd||'{"op":"unmatch"}'::jsonb);
 if exists (select from finance.payroll_matches where organization_id=org) then raise exception 'unexpected remaining link'; end if;
 rev:=finance.payroll_change(org,u,rev,jsonb_build_object('op','month','month','2026-08',
   'rows',jsonb_build_array(jsonb_build_object('person',person,'gross',350,'tax',20))));
 if not exists(select from finance.payroll_entries where organization_id=org and period='2026-08-01' and tax=20)
 then raise exception 'missing month'; end if;
end $$;
rollback;
