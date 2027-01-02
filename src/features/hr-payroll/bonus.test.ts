import { describe, expect, it } from "vitest";
import { bonusGross, bonusForYear, checkBonus, nextRound, type BonusRound } from "./bonus";
import { draftCheck, ledger, type Entry } from "./hr-payroll-data";
import { estimateBonusTax } from "./net-pay";
import { entry, fixture, person, source } from "./payroll.fixture";

const bonus: Entry = {...entry,kind:"bonus",budget_code:"LABOR-BONUS",period:"2026-03-01"};
const row = {person:person.id,gross:1000000,tax:50000,insurance:0,other:0,note:"직접 입력"};
const command: BonusRound = {op:"bonusRound",month:"2026-12",installment:1,rows:[row]};

describe("연 4회 상여금",()=>{
  it("keeps yearly installments distinct from salary, other years and other people",()=>{
    const entries=bonusForYear([bonus,entry,{...bonus,period:"2025-12-01"}],2026);
    expect(entries).toEqual([bonus]);
    expect(nextRound(entries,[person])).toBe(2);
    expect(nextRound(entries,[person,{...person,id:"other"}])).toBe(1);
    expect(nextRound(entries,[person,{...person,id:"other",joined:"2026-07-01"}])).toBe(2);
    expect(checkBonus({...fixture,entries},2026,command)).toMatch(/중복/);
    expect(checkBonus({...fixture,entries},2026,{...command,installment:4})).toBeUndefined();
    expect(checkBonus({...fixture,entries},2027,{...command,month:"2027-01"})).toBeUndefined();
  });
  it("requires an eligible person, valid month, round, and positive take-home amount",()=>{
    for (const installment of [0,1.5,5]) expect(checkBonus(fixture,2026,{...command,installment})).toBeTruthy();
    for (const month of ["2026-13","2026-01-01","2027-02"]) expect(checkBonus(fixture,2026,{...command,month})).toBeTruthy();
    for (const change of [{active:false},{joined:"2027-01"},{insuredFrom:"2027-01"},
      {feePeriod:{start:"2025-07",end:"2026-12",gross:3500000}}]) {
      expect(checkBonus({...fixture,people:[{...person,...change}]},2026,command)).toBeTruthy();
    }
    for (const change of [{person:"missing"},{gross:0},{tax:-1},{tax:row.gross},{other:0.1},{insurance:NaN}]) {
      expect(checkBonus(fixture,2026,{...command,rows:[{...row,...change}]})).toBeTruthy();
    }
  });
  it("does not assume a percentage or a quarter for withholding",()=>{
    expect(bonusGross(3500000,"")).toBeUndefined();
    expect(bonusGross(undefined,"100")).toBeUndefined();
    expect(bonusGross(3500000,"12.34")).toBe(431900);
    expect(bonusGross(3500001,"50")).toBe(1750001);
    expect(estimateBonusTax(1600000,2,7000000,254440)).toEqual({income:217580,local:21750,tax:239330});
    expect(estimateBonusTax(1600000,0,7000000,254440)).toBeUndefined();
    expect(estimateBonusTax(1600000,2,7000000,500000)).toBeUndefined();
    expect(estimateBonusTax(1600000,1,10000000,0)).toBeUndefined();
  });
  it("shows paid net separately and prevents drafting the net alone as a gross expense",()=>{
    const bank = {...source,amount:3400000,date:"2026-03-20",description:"장이사 상여금",
      links:[{entry:bonus.id,checked:true,changed:false,mine:false,amount:3400000}]};
    const data = {...fixture,entries:[{...bonus,tax:100000}],bank:[bank],
      budgets:[{...fixture.budgets[0],code:bonus.budget_code}]};
    expect(ledger(data)[0]).toMatchObject({status:"지급완료",gross:3500000,paid:3400000});
    expect(draftCheck(data,bank)).toMatch(/분개/);
    expect(draftCheck({...data,entries:[{...bonus,gross:3400000}]},bank)).toBe("");
  });
});
