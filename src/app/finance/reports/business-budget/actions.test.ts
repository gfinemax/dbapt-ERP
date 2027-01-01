import { beforeEach, expect, it, vi } from "vitest";
import { businessBudgetOrganization as org, checkProjectApprovals } from "@/features/finance/incidental-funding";
import { confirmExternalFunding } from "./actions";

const db = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/features/finance/expense-authorization", () => ({
  requireExpenseActor: db.actor, expenseDb: () => ({ schema: () => ({ rpc: db.rpc }) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const assembly = { actualExpenseDate: "2026-12-18", projectName: "2026 임시총회" };
const fund = { ceiling: 1000000000, external: null, approved: 0, pending: 1592478, revision: 0 };
beforeEach(() => {
  vi.resetAllMocks();
  db.actor.mockResolvedValue({ organization_id: org, user_id: "admin", permissions: ["ADMIN"] });
});

it("checks final approvals against one authoritative summary per batch, including paid pending charges once", async () => {
  const check = checkProjectApprovals(org);
  expect(await check({ ...assembly, projectName: "사무국 운영관리" })).toBeUndefined();
  expect(await check({ ...assembly, projectName: "사업부지 매입" })).toMatch(/별도/);
  expect(await checkProjectApprovals("other")(assembly)).toBeUndefined();
  expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({ data: fund });
  expect(await check(assembly)).toMatch(/ERP 외/);
  expect(await check({ ...assembly, projectName: "ERP 구축" })).toMatch(/ERP 외/);
  expect(db.rpc).toHaveBeenCalledTimes(1);
  db.rpc.mockResolvedValueOnce({ data: { ...fund, revision: 1, external: fund.ceiling - fund.pending } });
  expect(await checkProjectApprovals(org)(assembly)).toBeUndefined();
  db.rpc.mockResolvedValueOnce({ data: { ...fund, revision: 1, external: fund.ceiling - fund.pending + 1 } });
  expect(await checkProjectApprovals(org)(assembly)).toMatch(/부족/);
  db.rpc.mockResolvedValueOnce({ error: { code: "offline" } });
  expect(await checkProjectApprovals(org)(assembly)).toMatch(/보류/);
});

it("requires an explicit nonnegative integer, basis, confirmation and admin before recording a new revision", async () => {
  const form = new FormData();
  form.set("basis", "외부 장부 확인");
  form.set("amount", "0");
  await confirmExternalFunding(0, "", form);
  form.set("confirmed", "on");
  for (const value of ["", "-1", "0.2", "1000000001"]) {
    form.set("amount", value);
    await confirmExternalFunding(0, "", form);
  }
  expect(db.rpc).not.toHaveBeenCalled();
  form.set("amount", "0");
  db.rpc.mockResolvedValueOnce({ data: 1 });
  await expect(confirmExternalFunding(0, "", form)).resolves.toMatch(/확인했습니다/);
  expect(db.actor).toHaveBeenCalledWith("ADMIN");
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("confirm_project_external_amount", {
    p_org: org, p_actor: "admin", p_revision: 0, p_amount: 0, p_basis: "외부 장부 확인",
  });
  db.rpc.mockResolvedValueOnce({ error: { code: "stale" } });
  expect(await confirmExternalFunding(0, "", form)).toMatch(/새로고침/);
});
