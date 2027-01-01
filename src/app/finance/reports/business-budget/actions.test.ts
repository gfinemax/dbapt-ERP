import { beforeEach, expect, it, vi } from "vitest";
import { businessBudgetOrganization as org, checkProjectApprovals } from "@/features/finance/incidental-funding";
import { changeTarget, classifyMeetings, confirmExternalFunding } from "./actions";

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

it("guards optional targets by organization and revision, keeping zero distinct from removal", async () => {
  const input = { project: "2026 임시총회", amount: "0", revision: 0, note: " 기준 " };
  await changeTarget({ ...input, project: "일반운영" });
  await changeTarget({ ...input, project: "2027년 임시총회" });
  await changeTarget({ ...input, amount: null });
  await changeTarget({ ...input, amount: "-1" });
  db.actor.mockResolvedValueOnce({ organization_id: "outside" });
  await expect(changeTarget(input)).rejects.toThrow(/권한/);
  expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({ data: 1 }).mockResolvedValueOnce({ data: null, error: "stale" });
  expect((await changeTarget(input)).message).toContain("저장");
  expect(db.actor).toHaveBeenCalledWith("ADMIN");
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("save_project_budget_target", {
    p_org: org, p_actor: "admin", p_project: "2026년 임시총회", p_amount: 0, p_note: "기준", p_revision: 0,
  });
  expect((await changeTarget({ ...input, amount: null, revision: 1 })).error).toMatch(/새로고침/);
});

it("classifies only unique meeting drafts and requires a full result", async () => {
  const project = "2026년 정기총회";
  const row = { id: "d1", version: 2, updatedAt: "2026-04-18T12:30:00Z", amount: 1200 };
  await classifyMeetings(project, [row, row]);
  await classifyMeetings("일반운영", [row]);
  await classifyMeetings(project, []);
  expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValueOnce({ data: 1 }).mockResolvedValueOnce({ data: 0 });
  const untrusted = { ...row, subject: "ignored" };
  expect((await classifyMeetings(project, [untrusted])).message).toMatch(/1건/);
  expect(db.actor).toHaveBeenCalledWith("ADMIN");
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("classify_meeting_drafts", {
    p_org: org, p_actor: "admin", p_project: project, p_expected: [row],
  });
  expect((await classifyMeetings(project, [row])).error).toMatch(/새로고침/);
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
