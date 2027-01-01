// @vitest-environment node
import { describe, expect, it } from "vitest";
import read from "read-excel-file/node";
import write from "write-excel-file/node";
import { laborBudget, laborWorkbook } from "./labor-budget";

const proposal = [
  { code: "LABOR-CHAIR", amount: 51_600_000 },
  { code: "LABOR-EXEC", amount: 42_000_000 },
  { code: "LABOR-STAFF", amount: 34_800_000 },
  { code: "LABOR-BONUS", amount: 41_600_004 },
  { code: "LABOR-RETIREMENT", amount: 9_800_004 },
  { code: "LABOR-STATUTORY", amount: 11_154_960 },
].map(line => ({ ...line, section: "인건비" }));

describe("2026 personnel budget amendment", () => {
  it("uses the proposal by code and reconciles the two monthly rates to the annual total", () => {
    const plan = laborBudget([...proposal, { section: "운영비", amount: 100 }].reverse(), "PENDING");
    expect(plan.status).toBe("총회 의결 대기");
    expect(plan.lines.map(line => [line.name, line.first, line.second, line.annual])).toEqual([
      ["조합장", 4300000, 4300000, 51600000],
      ["사무장", 3500000, 3500000, 42000000],
      ["사무직원", 2300000, 3500000, 34800000],
      ["상여금", 3466667, 3466667, 41600004],
      ["보험료", 929580, 929580, 11154960],
      ["퇴직예치금", 816667, 816667, 9800004],
    ]);
    expect(plan.total).toEqual({ first: 15312914, second: 16512914, annual: 190954968, previous: 181354968 });
    expect(plan.total.annual - plan.total.previous).toBe(9600000);
    expect(laborBudget(proposal, "REJECTED").status).toContain("기존 예산 유지");
    expect(laborBudget(proposal, "APPROVED").status).toContain("가결");
  });

  it("uses the saved amounts and rejects incomplete or ambiguous rows", () => {
    const changed = [{ ...proposal[0], amount: 54_000_000 }, ...proposal.slice(1)];
    expect(laborBudget(changed, "PENDING").lines[0].second).toBe(4_500_000);
    expect(() => laborBudget([...proposal.slice(1), proposal[1]], "PENDING")).toThrow();
    expect(() => laborBudget(proposal.slice(0, 4), "PENDING")).toThrow();
    expect(() => laborBudget(proposal, null)).toThrow();
    expect(() => laborBudget([{ ...proposal[0], amount: 1 }, ...proposal.slice(1)], "PENDING")).toThrow();
  });

  it("round-trips the actual Excel sheets with numeric values and the June/July boundary", async () => {
    const file = await write(laborWorkbook(laborBudget(proposal, "PENDING"))).toBuffer();
    const [plan, monthly] = await read(file);
    expect(plan.data[0][0]).toContain("총회 의결 대기");
    expect(plan.data[8].slice(3, 6)).toEqual([16512914, 190954968, 181354968]);
    expect(monthly.data[7][3]).toBe(2300000);
    expect(monthly.data[8][3]).toBe(3500000);
    for (let col = 1; col <= 7; col++) {
      const sum = monthly.data.slice(2, 14).reduce((n, row) => n + Number(row[col]), 0);
      expect(monthly.data[14][col]).toBe(sum);
    }
    expect(monthly.data[14][7]).toBe(190954968);
  });
});
