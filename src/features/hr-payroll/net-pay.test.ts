import { describe, expect, it } from "vitest";
import table from "./withholding-2026.json";
import { estimatePay, standardBasis } from "./net-pay";
import { person } from "./payroll.fixture";

const staff={...person, insuredFrom:"2026-07-01",joined:"2026-07-01"};
const exec={...person, insuredFrom:"2027-01-01",feePeriod:{start:"2025-07",end:"2026-12",gross:3500000}};

describe("gross to net salary",()=>{
  it("uses the personal share of each insurance in its effective year",()=>{
    expect(estimatePay(staff,"2026-07",3500000)).toEqual({income:127220,local:12720,tax:139940,
      pension:166250,health:125820,care:16530,employment:31500,insurance:340100,net:3019960});
    expect(estimatePay(exec,"2027-01",3500000)).toEqual({income:127220,local:12720,tax:139940,
      pension:175000,health:125820,care:17480,employment:35000,insurance:353300,net:3006760});
    expect(estimatePay(exec,"2027-01",4300000)).toEqual({income:236010,local:23600,tax:259610,
      pension:215000,health:154580,care:21480,employment:43000,insurance:434060,net:3606330});
  });
  it("checks eligibility and leaves nonstandard months and amounts for manual entry",()=>{
    expect(estimatePay(person,"2027-01",3500000)).toBeUndefined();
    expect(estimatePay(exec,"2026-12",3500000)).toBeUndefined();
    expect(estimatePay(staff,"2026-06",3500000)).toBeUndefined();
    expect(estimatePay(staff,"2028-01",3500000)).toBeUndefined();
    expect(estimatePay(staff,"2027-01",3500000,{...standardBasis,exempt:3500000})).toBeUndefined();
    expect(estimatePay(staff,"2027-01",10000001)).toBeUndefined();
    expect(estimatePay(staff,"2027-01",7000000)?.pension).toBe(329500);
    expect(estimatePay(staff,"2027-07",7000000)).toBeUndefined();
  });
  it("uses exact lower bounds for the 11 family columns of the withholding schedule",()=>{
    expect(table).toHaveLength(589);
    for (const [i,row] of table.entries()) {
      if (row.length!==12 || row.some(v=>!Number.isSafeInteger(v)||v<0) ||
        (i>0 && row[0]-table[i-1][0] !== (row[0]<=1500?5:row[0]<=3000?10:20))) throw Error("invalid bracket "+row[0]);
      for (let family=1;family<=11;family++) {
        const result=estimatePay(staff,"2026-07",row[0]*1000,{...standardBasis,family});
        if(result?.income!==row[family]) throw Error("incorrect tax "+row[0]+" / "+family);
      }
    }
    expect(estimatePay(staff,"2026-07",1059999)?.income).toBe(0);
    expect(estimatePay(staff,"2026-07",3519999)?.income).toBe(127220);
    expect(estimatePay(staff,"2026-07",3520000)?.income).not.toBe(127220);
  });
  it("changes the taxable basis and family deductions independently of the cash gross",()=>{
    const basis={...standardBasis,family:3,children:2,exempt:200000,employment:false};
    expect(estimatePay(staff,"2027-01",3700000,basis)).toMatchObject({
      income:16630,local:1660,pension:175000,health:125820,care:17480,employment:0,net:3363410});
    expect(estimatePay(staff,"2027-01",3700000,{...basis,taxPercent:80})?.income).toBe(13300);
    expect(estimatePay(staff,"2027-01",3500000,{...standardBasis,family:4,children:3})?.tax).toBe(0);
    expect(estimatePay(staff,"2027-01",3500000,{...standardBasis,health:false})).toMatchObject({health:0,care:0});
  });
});
