import { catalog, fieldKeys, type Entry, type Guidance, type Revision } from "./catalog";

export interface Budget {
  id: string;
  budget_item: string;
  fiscal_year: number;
  calculation_basis: string | null;
  mapping_status: string;
}

export function manualEntries(budgets: Budget[], details: { budget_id: string; name: string }[],
  links: { budget_id: string; account_subject_id: string }[], accounts: { id: string; name: string }[],
  revisions: (Revision & { budget_id: string })[]): Entry[] {
  const accountNames = new Map(accounts.map(row => [row.id, row.name]));
  const order = Object.keys(catalog);
  const rank = (title: string) => order.includes(title) ? order.indexOf(title) : order.length;
  return budgets.map(b => {
    const title = b.budget_item.replace(/\s*>\s*/g, ">");
    const basis = b.calculation_basis?.trim() || "등록된 산출근거가 없습니다.";
    const initial = Object.hasOwn(catalog, title) ? catalog[title] : {
      purpose: basis, examples: "세부항목과 편성 목적을 확인하세요.", caution: "담당자에게 적용 기준을 확인한 뒤 사용하세요.",
      proof: "승인 근거, 거래 명세와 결제 기록", sample: "[기간] [업무 목적]에 필요한 [지출 내용] 비용을 지급함.",
    };
    return {
      id: b.id, title, basis, initial, year: b.fiscal_year,
      group: title.includes(">") ? title.split(">")[0] : title,
      confirmed: b.mapping_status === "CONFIRMED",
      accounts: [...new Set(links.filter(l => l.budget_id === b.id).flatMap(l => accountNames.get(l.account_subject_id) ?? []))],
      details: [...new Set(details.filter(row => row.budget_id === b.id).map(row => row.name))],
      history: revisions.filter(row => row.budget_id === b.id).sort((a,b) => b.revision - a.revision),
    };
  }).sort((a,b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title,"ko"));
}

export function matches(entry: Entry, search: string) {
  const normalize = (v: string) => v.toLowerCase().replace(/[\s·>]/g,"");
  const text = [entry.title, entry.basis, ...entry.accounts, ...entry.details,
    ...fieldKeys.map(key => (entry.history[0] ?? entry.initial)[key])].join(" ");
  const index = normalize(text);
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
