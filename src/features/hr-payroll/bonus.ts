import { net, type Entry, type Person, type Snapshot } from "./hr-payroll-data";
import { previousPeriod } from "./settlement";

export const bonusRounds = [1, 2, 3, 4];
export type BonusRow = Pick<Entry, "person" | "gross" | "tax" | "insurance" | "other" | "note">;
export type BonusRound = { op: "bonusRound"; month: string; installment: number; rows: BonusRow[] };

export function bonusForYear(entries: Entry[], year: number) {
  return entries.filter(e => e.kind === "bonus" && e.period.startsWith(year + "-"));
}

export function nextRound(entries: Entry[], people: Person[]) {
  // Finish an open round before suggesting a new one. Historical exceptions
  // (e.g. a July hire) should not leave January permanently open.
  return bonusRounds.find(i => {
    const saved = entries.filter(e => e.installment === i);
    return !saved.length || people.some(p => p.active && !saved.some(e => e.person === p.id)
      && saved.some(e => !previousPeriod(p, e.period.slice(0, 7))));
  }) ?? 4;
}

export function bonusGross(base: number | undefined, percent: string) {
  if (!base || !/^\d+(\.\d{1,2})?$/.test(percent)) return;
  const points = Math.round(Number(percent) * 100);
  if (points <= 0 || !Number.isSafeInteger(base * points)) return;
  const gross = Math.round(base * points / 10000);
  if (gross > 0 && gross <= 99999999999) return gross;
}

export function checkBonus(data: Snapshot, year: number, input: BonusRound) {
  const { month, installment, rows } = input;
  if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)
    || !month.startsWith(year + "-") || !bonusRounds.includes(installment)) return "귀속월과 상여금 회차를 확인하세요.";
  if (!Array.isArray(rows) || !rows.length || rows.length > data.people.length) return "등록할 대상자를 확인하세요.";
  const saved = new Set(bonusForYear(data.entries, year).filter(e => e.installment === installment).map(e => e.person));
  for (const row of rows) {
    const person = data.people.find(p => p.id === row?.person);
    if (!person?.active || previousPeriod(person, month)) return "대상자의 재직 상태와 해당 월 지급 기준을 확인하세요.";
    if (saved.has(row.person)) return person.name + "님의 " + installment + "회 상여금이 중복됩니다.";
    saved.add(row.person);
    if (![row.gross, row.tax, row.insurance, row.other].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 99999999999)
      || net(row) <= 0 || typeof row.note !== "string" || row.note.length > 200) {
      return person.name + "님의 세전 상여금과 공제액을 확인하세요. 실지급액은 0원보다 커야 합니다.";
    }
  }
}
