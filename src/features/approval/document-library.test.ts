import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadLibrary } from "./document-library";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";

const { from, eq, actions } = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), actions: vi.fn() }));
vi.mock("./approval-authorization", () => ({ approvalDb: () => ({ schema: () => ({ from }) }) }));
const actor: ReimbursementMember = { user_id: "user", organization_id: "org", display_name: "동명이인", permissions: ["ADMIN"], active: true };
const request = { kind: "", page: 1, status: "", q: "" };

beforeEach(() => {
  vi.clearAllMocks();
  from.mockImplementation((table: string) => {
    const query = {
      select: () => query, is: () => query, order: () => query,
      eq: (...args: string[]) => { eq(table, ...args); return query; },
      in: (key: string, list: string[]) => { actions(table, key, list); return query; },
      maybeSingle: async () => ({ data: null }),
      range: async () => ({ data: [{ id: table, amount: 100, updated_at: "2026-01-01", expense_date: "2026-01-01" }] }),
    };
    return query;
  });
});

describe("문서함 범위", () => {
  it("조직과 작성자 계정으로 세 유형을 구분한다", async () => {
    const result = await loadLibrary(actor, { ...request, scope: "mine" });
    expect(result.rows).toHaveLength(3);
    for (const table of ["documents", "expense_resolutions", "small_expenses"]) expect(eq).toHaveBeenCalledWith(table, "organization_id", "org");
    expect(eq).toHaveBeenCalledWith("documents", "owner.drafter_user_id", "user");
    expect(eq).toHaveBeenCalledWith("expense_resolutions", "owner.author_user_id", "user");
    expect(eq).toHaveBeenCalledWith("small_expenses", "registered_by", "user");
  });
  it("처리 이력은 실제 처리자의 결재 기록으로 제한한다", async () => {
    await loadLibrary(actor, { ...request, scope: "processed" });
    expect(eq).toHaveBeenCalledWith("documents", "decision.auth_actor_id", "user");
    expect(eq).toHaveBeenCalledWith("expense_resolutions", "decision.actor_id", "user");
    expect(eq).toHaveBeenCalledWith("expense_resolutions", "decision.before_data->>approvalStatus", "승인대기");
    expect(actions).toHaveBeenCalledWith("small_expenses", "decision.action", ["CONFIRM", "RETURN"]);
  });
  it("담당자와 조회 권한이 없으면 문서를 조회하지 않는다", async () => {
    const result = await loadLibrary({ ...actor, permissions: [] }, { ...request, scope: "all" });
    expect(result.rows).toEqual([]);
    expect(from.mock.calls).toEqual([["small_expense_roles"]]);
  });
});
