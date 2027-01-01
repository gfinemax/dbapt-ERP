import { beforeEach, expect, it, vi } from "vitest";
import { saveGuide } from "./actions";
import { catalog } from "./catalog";

const { admin, lookup, insert, refresh, eq } = vi.hoisted(() => ({
  admin: vi.fn(), lookup: vi.fn(), insert: vi.fn(), refresh: vi.fn(), eq: vi.fn().mockReturnThis(),
}));
vi.mock("next/cache", () => ({ revalidatePath: refresh }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: admin,
  expenseDb: () => ({ schema: () => ({ from: () => ({
    select: vi.fn().mockReturnThis(), eq, not: vi.fn().mockReturnThis(), maybeSingle: lookup, order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), insert,
  }) }) }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  eq.mockReturnThis();
  admin.mockResolvedValue({ organization_id: "our", user_id: "u", display_name: "담당자" });
});
function form() {
  const data = new FormData();
  Object.entries({ ...catalog["업무추진비"], reason: "증빙 정리", revision: "1", id: "b", organization_id: "other" })
    .forEach(([key,value]) => data.set(key,value));
  return data;
}
it("denies non-admin requests before querying", async () => {
  admin.mockRejectedValue(new Error("권한 없음"));
  await expect(saveGuide("", form())).rejects.toThrow("권한 없음");
  expect(admin).toHaveBeenCalledWith("ADMIN");
  expect(lookup).not.toHaveBeenCalled();
});
it("rejects a foreign budget and a stale revision", async () => {
  lookup.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { id: "b" } }).mockResolvedValueOnce({ data: { revision: 2 } });
  expect(await saveGuide("",form())).toContain("예산항목");
  expect(eq).toHaveBeenCalledWith("organization_id","our");
  expect(await saveGuide("",form())).toContain("먼저 저장");
  expect(insert).not.toHaveBeenCalled();
});
it("appends a revision under the logged-in identity and detects a unique constraint race", async () => {
  lookup.mockResolvedValue({ data: { id: "b", revision: 1 } });
  insert.mockResolvedValueOnce({ error: { code: "23505" } }).mockResolvedValueOnce({ error: null });
  expect(await saveGuide("",form())).toContain("먼저 저장");
  expect(refresh).not.toHaveBeenCalled();
  expect(await saveGuide("",form())).toBe("saved");
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ revision: 2, budget_id: "b", organization_id: "our", author_id: "u" }));
  expect(refresh).toHaveBeenCalledWith("/basic-info/operating-guide");
});
