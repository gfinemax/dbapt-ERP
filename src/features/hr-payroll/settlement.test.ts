import { describe, expect, it } from "vitest";
import { draftCheck, type Source } from "./hr-payroll-data";
import { entry, fixture, person, source } from "./payroll.fixture";
import { breakdown, checkNotice, eligible, feeAt, headings, journal, parseNoticeRows, previousPeriod, remittanceCandidates, sum } from "./settlement";

const row = {person:person.id, gross:3500000, tax:120000, other:0,
  employee:[150000,140000,10000,30000], employer:[150000,140000,10000,40000,20000]};
const input = {op:"notice" as const, month:"2026-07", reference:"test", billed:690000, rows:[row]};
const notice = {id:"n", period:"2026-07-01", reference:input.reference, rows:[row], personal:330000, employer:360000};
const bank:Source = {...source,amount:3050000,links:[{entry:entry.id, amount:3050000,checked:true,mine:false,changed:false}],
  settlement:{kind:"salary",notice:"n",expense:3500000,cash:3050000,personal:330000,tax:120000,other:0,checked:true}};

describe("payroll settlement",()=>{
  it("only applies reported fee terms to the confirmed person and months",()=>{
    const exec={...person, insuredFrom:"2027-01-01", feePeriod:{start:"2025-07",end:"2026-12",gross:3500000}};
    const chair={...person,insuredFrom:"2027-01-01"};
    const staff={...person,joined:"2026-07-01",insuredFrom:"2026-07-01"};
    expect(feeAt(exec,"2025-06")).toBeUndefined();
    expect(feeAt(exec,"2025-07")).toMatchObject({income:105000,local:10500,net:3384500});
    expect(previousPeriod(exec,"2026-12")).toBe("지급수수료");
    expect(previousPeriod(chair,"2026-12")).toBe("별도 확인");
    expect(previousPeriod(staff,"2026-06")).toBe("입사 전");
    expect(eligible(staff,"2026-07")).toBe(true);
    expect(eligible({...staff,active:false},"2026-07")).toBe(false);
    for (const p of [exec,chair]) {
      expect(eligible(p,"2026-12")).toBe(false);
      expect(eligible(p,"2027-01")).toBe(true);
      expect(feeAt(p,"2027-01")).toBeUndefined();
    }
  });
  it("uses gross salary and employer expense once and clears only insurance on remittance",()=>{
    const totals=breakdown(row);
    expect(totals).toEqual({pay:3050000,expense:3860000,personal:330000,employer:360000,billed:690000});
    const salary=journal(bank.settlement!);
    const remit=journal({kind:"insurance",expense:360000,personal:330000,other:0,tax:0,cash:690000});
    for (const lines of [salary,remit]) expect(sum(lines.map(l=>l.credit-l.debit))).toBe(0);
    expect(salary[0].debit+remit[0].debit).toBe(totals.expense);
    expect(salary[1].credit).toBe(remit[1].debit);
    expect(salary[2].credit).toBe(row.tax);
    expect(remit).toHaveLength(3);
  });
  it("rejects inconsistent bills, duplicate names, missing amounts and malformed rows",()=>{
    const cells=[person.name,"3,500,000",row.tax,0,...row.employee,...row.employer];
    expect(parseNoticeRows([headings,cells],[person])).toEqual([row]);
    expect(()=>parseNoticeRows([headings,cells,cells],[person])).toThrow();
    expect(()=>parseNoticeRows([headings,cells],[person,person])).toThrow();
    expect(()=>parseNoticeRows([headings,cells.slice(0,-1)],[person])).toThrow();
    expect(()=>parseNoticeRows([headings.slice(1),cells],[person])).toThrow();
    expect(checkNotice(input)).toBe("");
    expect(checkNotice({...input,billed:689999})).toContain("합계");
    expect(checkNotice({...input,rows:[row,row]})).toContain("중복");
    expect(checkNotice({...input,rows:[{...row,tax:-1}]})).toContain("정수");
    expect(checkNotice({...input,rows:[{...row,other:3050000}]})).toContain("실수령액");
  });
  it("requires an unused matching withdrawal with insurance evidence in the same fiscal year",()=>{
    const b={...source,description:"건강보험 통합징수",date:"2026-08-10",amount:690000};
    expect(remittanceCandidates(notice,[b,{...b,date:"2026-06-30"},{...b,date:"2027-01-02"},
      {...b,amount:360000},{...b,account:"급여"},{...b,valid:false},{...b,description:"거래"},
      {...b,links:bank.links}])).toEqual([b]);
  });
  it("blocks stale and unreviewed drafts and checks net and gross independently",()=>{
    const data={...fixture,notices:[notice],entries:[{...entry,notice_id:"n",tax:120000,insurance:330000}]};
    expect(draftCheck(data,bank)).toBe("");
    expect(draftCheck(data,{...bank,settlement:{...bank.settlement!,checked:false}})).toContain("검토");
    expect(draftCheck(data,{...bank,amount:3500000})).toContain("정산 금액");
    expect(draftCheck(data,{...bank,links:[{...bank.links[0],changed:true}]})).toContain("변경");
    expect(draftCheck(data,{...bank,settlement:null})).toContain("공제액");
    expect(draftCheck({...data,budgets:[]},bank)).toContain("공식 예산");
  });
});
