import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { listExpenseProjectNames } from "./project-names";

const { actor, db } = vi.hoisted(() => ({ actor: vi.fn(), db: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({ requireExpenseActor: actor, expenseDb: db }));

beforeEach(() => {
  vi.resetAllMocks();
  actor.mockResolvedValue({ organization_id: "org" });
});

it("loads only project names in the current organization, deduplicating across pages and defaults", async () => {
  const requests: URL[] = [];
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      requests.push(url);
      return Response.json(requests.length === 1
        ? Array.from({ length: 500 }, () => ({ project_name: "2026 임시총회" }))
        : [{ project_name: "주민  설명회 " }, { project_name: "주민 설명회" }, { project_name: "  " }]);
    } },
  }));
  expect(await listExpenseProjectNames()).toEqual(["주민 설명회"]);
  expect(requests).toHaveLength(2);
  for (const { searchParams } of requests) {
    expect(searchParams.get("select")).toBe("project_name");
    expect(searchParams.get("organization_id")).toBe("eq.org");
    expect(searchParams.get("deleted_at")).toBe("is.null");
  }
  expect(requests[1].searchParams.get("project_name")).toBe("gt.2026 임시총회");
});

it("includes annual names from other pages and distinct custom projects when filtering", async () => {
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const params = new URL(String(input)).searchParams;
      expect(params.get("organization_id")).toBe("eq.org");
      expect(params.get("deleted_at")).toBe("is.null");
      expect(params.get("order")).toBe("id.asc");
      return Response.json(params.get("offset") === "0"
        ? Array.from({ length: 500 }, () => ({ actualExpenseDate: "2027-02-01", projectName: "사무국 운영관리" }))
        : [{ projectName: "주민 설명회" }, { expenseType: "운영비", plannedPaymentDate: "2026-01-01", projectName: null }]);
    } },
  }));
  expect(await listExpenseProjectNames(true)).toEqual(["2026년 일반운영", "2027년 일반운영", "주민 설명회"]);
});

it("checks access before reading project names", async () => {
  actor.mockRejectedValue(new Error("접근 권한 없음"));
  await expect(listExpenseProjectNames()).rejects.toThrow("권한");
  expect(db).not.toHaveBeenCalled();
});
