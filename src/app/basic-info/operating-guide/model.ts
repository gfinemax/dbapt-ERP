import { catalog, fieldKeys, type Entry, type Guidance, type Revision } from "./catalog";

// The budget code is stable when an administrator renames a budget.
// A newly introduced code must never inherit a similarly named policy.
const templates = new Map([
  ["OPERATING-WELFARE","복리후생비"], ["PROMOTION-BUSINESS","업무추진비"],
  ["OPERATING-ADVERTISING","기타운영비"], ["PROMOTION-MEETING","회의비>이사회비"],
  ["PROMOTION-AUDIT","회의비>감사비"], ["OPERATING-SUPPLIES","일반운영비>사무용품비"],
  ["OPERATING-CONSUMABLE","일반운영비>소모품비"], ["OPERATING-PRINT","일반운영비>도서인쇄비"],
  ["OPERATING-RENT","일반운영비>지급임차료"], ["OPERATING-REPAIR","일반운영비>수선비"],
  ["OPERATING-REGISTRATION","일반운영비>사무등록비"], ["OPERATING-COMM","제세공과금>통신비"],
  ["OPERATING-TRAVEL","제세공과금>여비교통비"], ["OPERATING-UTILITY","제세공과금>수도광열비"],
  ["OPERATING-FEE","제세공과금>지급수수료"], ["LABOR-CHAIR","인건비>급여>조합장"],
  ["LABOR-EXEC","인건비>급여>상근임원"], ["LABOR-STAFF","인건비>급여>직원"],
  ["LABOR-BONUS","인건비>상여금"], ["LABOR-RETIREMENT","인건비>퇴직금"],
  ["LABOR-STATUTORY","인건비>기타인건비"], ["OPERATING-RESERVE","예비비"],
]);

export interface Budget {
  id: string;
  budget_code?: string;
  budget_item: string;
  fiscal_year: number;
  calculation_basis: string | null;
  mapping_status: string;
  mapping_note?: string | null;
}

type Detail = { budget_id:string; name:string; policy_note?:string|null; status?:string; aliases?:string[]|null };
type Account = { id:string; name:string; code?:string; description?:string|null; aliases?:string[]|null;
  business_category?:string; subject_type?:string };
const unique = (list:string[]) => [...new Set(list.map(v=>v.trim()).filter(Boolean))];
const cleanName = (name:string) => name.replace(/\s*>\s*/g,">").trim();

function pending(purpose:string):Guidance {
  return { purpose, examples:"사용 예시 등록 전입니다.", caution:"적용 범위와 예산 연결을 담당자에게 확인하세요.",
    proof:"승인 근거, 거래 명세와 결제 기록을 확인하세요.", sample:"[기간] [업무 목적]에 필요한 [지출 내용] 비용을 지급함." };
}

export function manualEntries(budgets: Budget[], details: Detail[],
  links: { budget_id: string; account_subject_id: string }[], accounts: Account[],
  revisions: (Revision & { budget_id: string })[]): Entry[] {
  const order = Object.keys(catalog);
  const rank = (title: string) => order.includes(title) ? order.indexOf(title) : order.length;
  const linked = new Set(links.map(l=>l.account_subject_id));
  const entries = budgets.map((b): Entry => {
    const title = cleanName(b.budget_item);
    const template = b.budget_code ? templates.get(b.budget_code) : title;
    const basis = b.calculation_basis?.trim() || "등록된 산출근거가 없습니다.";
    const ids = new Set(links.filter(l=>l.budget_id===b.id).map(l=>l.account_subject_id));
    const subjects = accounts.filter(a=>ids.has(a.id));
    const items = details.filter(d=>d.budget_id===b.id);
    const rules = unique([b.mapping_note ?? "",
      ...subjects.map(a=>a.description?.trim() ? a.name+" · "+a.description.trim() : ""),
      ...items.flatMap(d=>{
        const note = d.policy_note?.trim();
        const review = d.status && d.status!=="CONFIRMED" ? "검토 필요" : "";
        return note || review ? [[d.name,review,note].filter(Boolean).join(" · ")] : [];
      })]);
    const hasTemplate = !!template && Object.hasOwn(catalog,template);
    return {
      id:b.id, title, code:b.budget_code ?? "", basis, year:b.fiscal_year, rules, standalone:false, hasTemplate,
      initial:hasTemplate ? catalog[template!] : pending(b.calculation_basis?.trim() || rules[0] || "사용 목적 확인이 필요합니다."),
      group:title.split(">")[0], confirmed:b.mapping_status==="CONFIRMED" && !items.some(d=>d.status && d.status!=="CONFIRMED"),
      accounts:unique(subjects.map(a=>a.name)), details:unique(items.map(d=>d.name)),
      aliases:unique([template ?? "", ...subjects.flatMap(a=>[a.code??"",...(a.aliases??[])]), ...items.flatMap(d=>d.aliases??[])]),
      history:revisions.filter(row=>row.budget_id===b.id).sort((a,b)=>b.revision-a.revision),
    };
  }).sort((a,b)=>rank(templates.get(a.code)??a.title)-rank(templates.get(b.code)??b.title) || a.title.localeCompare(b.title,"ko"));

  // Show unlinked operating accounts separately. No synthetic budget or accounting link.
  for (const a of accounts) {
    if (linked.has(a.id) || a.subject_type!=="지출" ||
      !["운영비","인건비","사업추진비","예비비"].includes(a.business_category??"")) continue;
    const description=a.description?.trim().replace(/^dbapt-ledger category_id \d+ 동기화$/,"") ?? "";
    entries.push({ id:"account-"+a.id, title:a.name, code:a.code??"", standalone:true, hasTemplate:false,
      year:budgets[0]?.fiscal_year??0, group:"예산 미연결 계정", basis:"해당 연도 운영비 예산에 연결되지 않았습니다.",
      initial:pending(description || "계정 설명이 아직 없습니다."), accounts:[a.name], details:[], rules:[],
      aliases:a.aliases??[], confirmed:false, history:[] });
  }
  return entries;
}

export function findEntry(entries: Entry[], item?:string, id?:string) {
  if (id) return entries.find(r=>r.id===id);
  if (!item) return undefined;
  const name=cleanName(item);
  return entries.find(r=>r.title===name) ?? entries.find(r=>r.accounts.includes(name))
    ?? entries.find(r=>r.aliases.includes(name));
}

export function current(row: Entry) { return row.history[0] ?? row.initial; }
export function needsReview(row: Entry) {
  return !row.confirmed || !row.accounts.length || (!row.hasTemplate && !row.history.length);
}
export function keywords(row:Entry) {
  if (row.standalone) return [row.code,...row.aliases,row.initial.purpose].join(" ");
  return [row.code,row.basis,...row.accounts,...row.details,...row.rules,...row.aliases,
    ...fieldKeys.map(key=>current(row)[key])].join(" ");
}

export function matches(entry: Entry, search: string) {
  const normalize = (v: string) => v.toLowerCase().replace(/[\s·>]/g,"");
  const index = normalize(entry.title+" "+keywords(entry));
  return search.replace(/커피\s+쿠폰/g, "커피쿠폰").trim().split(/\s+/).every(word => index.includes(normalize(word)));
}

export function parseEdit(form: FormData) {
  const revision = Number(form.get("revision"));
  const id = form.get("id");
  const reason = form.get("reason");
  if (typeof id !== "string" || !id || typeof reason !== "string" || !reason.trim() || reason.trim().length > 200
    || !form.has("revision") || !Number.isSafeInteger(revision) || revision < 0) return null;
  const content = {} as Guidance;
  for (const key of fieldKeys) {
    const value = form.get(key);
    if (typeof value !== "string" || !value.trim() || value.trim().length > 600) return null;
    content[key] = value.trim();
  }
  return { id, revision, reason: reason.trim(), content };
}
