import { expect, it } from "vitest";
import { accounts, matchesSummary, projects, totals, type Entry, type Report } from "./model";
import { workbook } from "./settlement";

const paid: Entry = {
  id: "1",
  date: "2026-04-18",
  number: "지결-1",
  project: "2026 정기총회",
  account: "인쇄비",
  vendor: null,
  subject: null,
  approval: "작성중",
  source: "INCIDENTAL",
  state: "PENDING",
  issue: null,
  gross: 5000,
  returned: 500,
  amount: 4500,
  paid: true,
  evidence: false,
  version: null,
  updatedAt: null,
  suggestion: null,
};
const report: Report = {
  asOf: "2027-01-01T00:00:00Z",
  summary: {
    ceiling: 1_000_000_000,
    approved: 5000,
    pending: 4500,
    projectApproved: 4500,
    projectPending: 4500,
    external: null,
    revision: 0,
  },
  history: [2, 1].map((revision) => ({
    kind: "TARGET",
    label: "2026년 정기총회",
    amount: revision * 4000,
    revision,
    at: "2027-01-01T00:00:00Z",
    note: null,
    by: null,
  })),
  documents: [
    paid,
    { ...paid, id: "2", project: "2026년 정기총회", approval: "승인완료", state: "APPROVED" },
    { ...paid, id: "3", account: "우편료", state: "DRAFT", paid: false, amount: 5000, returned: 0 },
    { ...paid, id: "4", source: "REVIEW" },
    { ...paid, id: "5", source: "CANDIDATE" },
  ],
};

it("counts paid drafts and net refunds once, excluding operating supplements, reviews and unclassified drafts", () => {
  expect(matchesSummary(report)).toBe(true);
  const [regular, extra] = projects(report);
  expect(regular).toMatchObject({
    approved: 4500,
    pending: 4500,
    total: 9000,
    paid: 9000,
    returned: 1000,
    target: 8000,
    balance: -1000,
    unpaidDrafts: 5000,
  });
  expect(extra).toMatchObject({ name: "2026년 임시총회", total: 0, target: null, balance: null });
  expect(accounts(regular.rows).map((a) => a.total)).toEqual([9000, 0]);
  expect(totals(regular.rows).missing).toBe(3);
  const [summary, byAccount, ledger] = workbook([regular], report.asOf);
  expect(summary.data[3]).toEqual(["합계", 3, "", 4500, 4500, 9000, "", 9000, 1000]);
  expect(byAccount.data[1]).toEqual([regular.name, "인쇄비", 2, 4500, 4500, 9000, 9000]);
  expect(ledger.data).toHaveLength(4);
  expect(ledger.data[3].slice(-2)).toEqual([0, 0]);
});

it("fails closed on duplicates, invalid external confirmation and mismatched reservation totals", () => {
  expect(matchesSummary({ ...report, documents: [...report.documents, report.documents[2]] })).toBe(false);
  for (const update of [{ projectPending: 0 }, { approved: 0 }, { external: 0 }, { revision: 1 }]) {
    expect(matchesSummary({ ...report, summary: { ...report.summary, ...update } })).toBe(false);
  }
});
