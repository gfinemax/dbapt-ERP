// @vitest-environment node
import { describe,expect,it } from "vitest";
import read from "read-excel-file/node";
import write from "write-excel-file/node";
import { allocate, classify, draftCheck, ledger, net, rateAt, suggest, workbook } from "./hr-payroll-data";
import { entry,fixture,person,source } from "./payroll.fixture";

describe("payroll reconciliation",()=>{
  const link = {entry:entry.id,amount:800000,mine:false,changed:false,checked:true};
  it("distinguishes gross, actual deductions, partial payments and source drift",()=>{
    const line = ledger({...fixture,entries:[{...entry,tax:100000,insurance:50000,other:10000}],bank:[{...source,links:[link]}]})[0];
    expect(net(line)).toBe(3340000);
    expect(line.remaining).toBe(2540000);
    expect(line.status).toBe("일부 지급");
    const changed=ledger({...fixture,bank:[{...source,links:[{...link,changed:true}]}]})[0];
    expect(changed.status).toBe("원본 확인");
    expect(changed.paid).toBe(0);
  });
  it("applies effective monthly rates independent of row order",()=>{
    expect(rateAt(fixture.rates,person.id,"2026-06").gross).toBe(2300000);
    expect(rateAt(fixture.rates,person.id,"2026-07").gross).toBe(3500000);
  });
  it("avoids inferring a recipient from an amount, typo, or ambiguous alias",()=>{
    const lines=ledger(fixture);
    expect(suggest(source,[person],lines)).toEqual([{entry:entry.id,amount:3500000}]);
    for(const description of ["12월 급여","장현재급여","장이사급여차용금","장이사 미지급 급여"]) {
      expect(suggest({...source,description},[person],lines)).toEqual([]);
    }
    expect(classify(source,[person,{...person,id:"other"}]).person).toBeUndefined();
    expect(classify({...source,account:"차입금상환"},[person]).loan).toBe(true);
  });
  it("proposes prior partial balances oldest first, never going over",()=>{
    const lines=ledger({...fixture,entries:[entry,{...entry,id:"old",period:"2025-12-01"}]});
    expect(allocate(lines,5000000)).toEqual([{entry:"old",amount:3500000},{entry:entry.id,amount:1500000}]);
    expect(allocate(lines,8000000)).toEqual([]);
  });
  it("blocks automatic double charges and unreviewed or mismatched transfers",()=>{
    const linked={...source,links:[{...link,amount:source.amount}]};
    expect(draftCheck(fixture,linked)).toBe("");
    expect(draftCheck(fixture,{...linked,links:[{...link,checked:false}]})).toBeTruthy();
    expect(draftCheck({...fixture,entries:[{...entry,prior_ref:"old"}]},linked)).toContain("추가 예산 차감 제외");
    expect(draftCheck({...fixture,budgets:[{...fixture.budgets[0],status:"POLICY_REVIEW"}]},linked)).toContain("기준 확인");
    expect(draftCheck(fixture,{...linked,date:"2027-01-01"})).toContain("귀속월");
  });
  it("round-trips actual amounts to Excel",async()=>{
    const lines=ledger({...fixture,bank:[{...source,links:[link]}]});
    const [book,bank]=await read(await write(workbook(lines,2026)).toBuffer());
    expect(book.data[1][10]).toBe(2700000);
    expect(bank.data[1][4]).toBe(800000);
  });
});
