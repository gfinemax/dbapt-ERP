import table from "./withholding-2026.json";
import type { Person } from "./hr-payroll-data";
import { eligible, feeAt } from "./settlement";

export type PayBasis = {
  family: number;
  children: number;
  taxPercent: 80 | 100 | 120;
  exempt: number;
  pension: boolean;
  health: boolean;
  employment: boolean;
};

export const standardBasis: PayBasis = {
  family:1, children:0, taxPercent:100, exempt:0, pension:true, health:true, employment:true,
};

export function canEstimate(person:Person, month:string) {
  return !!person.insuredFrom && eligible(person,month) && !feeAt(person,month)
    && /^202[67]-(0[1-9]|1[0-2])$/.test(month) && month>="2026-03";
}

const tens = (won:number) => Math.floor(won/10)*10;

// 소득세법 시행령 별표 2 (2026.2.27), 제6호. First column: inclusive lower
// bound in thousands of won. Next columns: monthly tax in won for 1–11 people.
// The zero-only brackets below 1,060,000 are omitted.
// https://www.law.go.kr/LSW/flDownload.do?flSeq=171804457
function withholding(pay:number, basis:PayBasis) {
  let lo=0, hi=table.length;
  while (lo<hi) {
    const mid=Math.floor((lo+hi)/2);
    if (table[mid][0]*1000>pay) hi=mid;
    else lo=mid+1;
  }
  const base=lo ? table[lo-1][basis.family] : 0;
  const credit=basis.children===0 ? 0 : basis.children===1 ? 20830 : 45830+(basis.children-2)*33330;
  const income=tens(Math.max(0,base-credit)*basis.taxPercent/100);
  return {income, local:tens(income/10)};
}

// 소득세법 제136조. The user supplies the actual period, regular taxable pay
// and national income tax withheld. Ledger tax includes local tax and cannot
// be used for the subtraction. Four rounds do not imply three-month periods.
// https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1032467609
export function estimateBonusTax(bonus:number, months:number, taxablePay:number, withheld:number) {
  if (![bonus,months,taxablePay,withheld].every(Number.isSafeInteger)
    || months<1 || months>12 || bonus<=0 || taxablePay<0 || withheld<0 || withheld>taxablePay) return;
  const monthly = (taxablePay + bonus) / months;
  if (monthly<1000000 || monthly>10000000) return;
  const income = withholding(monthly,standardBasis).income * months - withheld;
  if (income<0) return;
  const local = tens(income / 10);
  return {income, local, tax:income+local};
}

// Only employee deductions. Use the actual bill for a different reported pay base,
// a partial month, exemptions, or amounts outside the supported range.
// https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0016M0.do?menuId=MN24001108
// https://edi.nhis.or.kr/portal/images/popup/20261208_pop01longdesc.html
// https://m.korea.kr/briefing/pressReleaseView.do?newsId=156795800
export function estimatePay(person:Person, month:string, gross:number, basis=standardBasis) {
  const pay=gross-basis.exempt;
  if (!canEstimate(person,month) || !Number.isSafeInteger(gross) ||
      !Number.isSafeInteger(basis.exempt) || basis.exempt<0 || pay<1000000 || pay>10000000 ||
      !Number.isInteger(basis.family) || basis.family<1 || basis.family>11 ||
      !Number.isInteger(basis.children) || basis.children<0 || basis.children>=basis.family ||
      (basis.pension && month>="2027-07" && pay>6590000)) return;

  const nextYear=month.startsWith("2027");
  const pensionBase=Math.min(month<"2026-07"?6370000:6590000,Math.floor(pay/1000)*1000);
  const pension=basis.pension ? tens(pensionBase*(nextYear?500:475)/10000) : 0;
  const health=basis.health ? tens(pay*719/20000) : 0;
  const care=tens(health*(nextYear?9994:9448)/71900);
  const employment=basis.employment ? tens(pay*(nextYear?10:9)/1000) : 0;
  const {income,local}=withholding(pay,basis);
  const tax=income+local;
  const insurance=pension+health+care+employment;
  return {income,local,tax,pension,health,care,employment,insurance,net:gross-tax-insurance};
}
export type PayEstimate = NonNullable<ReturnType<typeof estimatePay>>;
