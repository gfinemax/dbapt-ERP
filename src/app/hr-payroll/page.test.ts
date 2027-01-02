import { describe, expect, it } from "vitest";
import { parseHrPayrollSection } from "./page";

describe("parseHrPayrollSection", () => {
  it("keeps valid hr payroll sections from search params", () => {
    expect(parseHrPayrollSection("employees")).toBe("employees");
    expect(parseHrPayrollSection("matching")).toBe("matching");
    expect(parseHrPayrollSection("payroll-entry")).toBe("payroll-entry");
    expect(parseHrPayrollSection("bonus")).toBe("bonus");
    expect(parseHrPayrollSection(["payroll-ledger"])).toBe("payroll-ledger");
  });

  it("falls back to the payroll dashboard for unknown sections", () => {
    expect(parseHrPayrollSection(undefined)).toBe("summary");
    expect(parseHrPayrollSection("unknown")).toBe("summary");
  });
});
