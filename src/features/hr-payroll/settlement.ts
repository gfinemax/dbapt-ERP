import type { Person, Source } from "./hr-payroll-data";

export const premiums = ["국민연금", "건강보험", "장기요양", "고용보험", "산재보험"] as const;
export type NoticeLine = {
  person: string; gross: number; tax: number; other: number;
  employee: number[]; employer: number[];
};
export type Notice = {
  id: string; period: string; reference: string; rows: NoticeLine[];
  personal: number; employer: number;
};
export type Settlement = {
  kind: "salary" | "insurance"; notice: string; expense: number; cash: number;
  personal: number; tax: number; other: number; checked: boolean;
};
export type NoticeCommand =
  | { op: "notice"; month: string; reference: string; billed: number; rows: NoticeLine[] }
  | { op: "cancelNotice"; id: string }
  | { op: "remit"; id: string; stamp: string; notice: string };

export function eligible(person:Person, month:string) {
  return person.active && (!person.joined || person.joined.slice(0,7)<=month)
    && (!person.insuredFrom || person.insuredFrom.slice(0,7)<=month);
}

// Reference only for the reported historical payments, never a salary deduction.
export function feeAt(person:Person,month:string) {
  const period=person.feePeriod;
  if (!period || month<period.start || month>period.end) return;
  const {gross,start,end}=period;
  const income=gross*3/100, local=income/10;
  return {gross,income,local,net:gross-income-local,start,end};
}

export function previousPeriod(person:Person,month:string) {
  if (person.joined && month<person.joined.slice(0,7)) return "입사 전";
  if (feeAt(person,month)) return "지급수수료";
  if (person.insuredFrom && month<person.insuredFrom.slice(0,7)) return "별도 확인";
}

export const sum = (values: number[]) => values.reduce((a,b) => a+b,0);
export function breakdown(line: NoticeLine) {
  const personal = sum(line.employee), employer = sum(line.employer);
  return { personal, employer, pay: line.gross - personal - line.tax - line.other,
    expense: line.gross + employer, billed: personal + employer };
}

export function checkNotice(input: Extract<NoticeCommand, {op:"notice"}>) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(input.month) || !input.reference.trim() || input.reference.length>100)
    return "귀속월과 고지서 관리번호를 확인해 주세요.";
  if (!input.rows.length || input.rows.length>50 || new Set(input.rows.map(l=>l.person)).size!==input.rows.length)
    return "대상자를 한 명 이상 선택하고 중복된 임직원을 확인해 주세요.";
  for (const row of input.rows) {
    if (!row.person || row.employee.length!==4 || row.employer.length!==5 ||
      [row.gross,row.tax,row.other,...row.employee,...row.employer].some(n=>!Number.isSafeInteger(n)||n<0||n>99999999999))
      return "고지서 금액은 0원 이상의 정수로 입력하세요.";
    const b=breakdown(row);
    if (b.pay<=0 || !b.employer) return "실수령액과 조합 부담금이 양수인 건만 등록할 수 있습니다. 감면·환급은 별도로 확인하세요.";
  }
  if (sum(input.rows.map(l=>breakdown(l).billed))!==input.billed) return "고지서 납부액과 본인·조합 부담금 합계가 다릅니다.";
  return "";
}

export const headings=["성명","세전급여","세금","기타공제",...premiums.slice(0,4).map(p=>"본인 "+p),...premiums.map(p=>"조합 "+p)];
export function parseNoticeRows(cells: unknown[][], people: Person[]): NoticeLine[] {
  const [header,...rows]=cells.filter(row=>row.some(v=>String(v??"").trim()));
  if (!header || header.length!==headings.length || headings.some((v,i)=>String(header[i]??"").trim()!==v))
    throw new Error("양식의 열 이름과 순서를 유지해 주세요.");
  if (!rows.length || rows.length>50) throw new Error("한 번에 1~50명을 등록할 수 있습니다.");
  const used=new Set<string>();
  return rows.map((row,i)=>{
    const matches=people.filter(p=>p.active && p.name===String(row[0]??"").trim());
    if(matches.length!==1 || used.has(matches[0].id)) throw new Error((i+2)+"행의 성명 또는 중복 여부를 확인하세요.");
    used.add(matches[0].id);
    const values=headings.slice(1).map((_,j)=>String(row[j+1]??"").trim());
    if(row.length!==headings.length || values.some(v=>!/^([0-9]+|[0-9]{1,3}(,[0-9]{3})+)$/.test(v)))
      throw new Error((i+2)+"행의 금액을 확인하세요. 부담하지 않는 항목은 0을 입력하세요.");
    const [gross,tax,other,...insurance]=values.map(v=>Number(v.replaceAll(",","")));
    return { person:matches[0].id,gross,tax,other,employee:insurance.slice(0,4),employer:insurance.slice(4) };
  });
}

export function remittanceCandidates(notice:Notice, bank:Source[]) {
  return bank.filter(b=>b.valid && !b.links.length && !b.settlement && b.date.slice(0,4)===notice.period.slice(0,4) && b.date.slice(0,7)>=notice.period.slice(0,7)
    && b.amount===notice.personal+notice.employer && (!b.account||b.account==="보험료")
    && /4대보험|사회보험|건강보험|국민연금|고용보험|산재보험|통합징수/.test([b.recipient,b.description].join("").replace(/\s/g,""))
    && b.documents.every(d=>d.status==="작성중" && !d.voucher && !d.budget && d.direct));
}

// A cash withdrawal remains the bank reconciliation amount. Only the expense line uses budget.
export function journal(s: Pick<Settlement,"kind"|"expense"|"personal"|"tax"|"other"|"cash">) {
  const salary=s.kind==="salary";
  return [
    { label:salary?"급여":"보험료", debit:s.expense, credit:0 },
    { label:"예수금 · 사회보험", debit:salary?0:s.personal, credit:salary?s.personal:0 },
    { label:"예수금 · 세금", debit:0, credit:s.tax },
    { label:"예수금 · 기타", debit:0, credit:s.other },
    { label:"출금계좌", debit:0, credit:s.cash },
  ].filter(l=>l.credit||l.debit);
}
