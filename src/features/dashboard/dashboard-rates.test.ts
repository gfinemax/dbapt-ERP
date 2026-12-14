import { afterEach, expect, it, vi } from "vitest";
import { budgetRate, collectionRate, disconnected, landRate, restricted, unavailable } from "./dashboard-rates";
import { dashboardRates } from "./dashboard-rate-repository";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/reimbursement-repository", () => ({
  reimbursementDb: () => ({ schema: () => ({ rpc }) }),
}));
const member: ReimbursementMember = { active: true, user_id: "id", organization_id: "org", display_name: "담당", permissions: ["ADMIN"] };
const today = "2026-12-15";
const row = { status: "ACTIVE" as const, due_date: today, assessed_amount: 100, satisfied_amount: 25 };

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("includes today's active assessments, caps credits per assessment and excludes future or undated rows", () => {
  expect(collectionRate([row, { ...row, satisfied_amount: 200 }, { ...row, due_date: "2026-12-16" },
    { ...row, status: "CANCELLED" }, { ...row, due_date: null }], today, 3)).toEqual({
    used: 125, total: 200, percent: 62.5, note: "납기 미지정 1건 제외 · 조합원 단위 인정 3건 제외",
  });
  expect(collectionRate([{ ...row, satisfied_amount: 0 }], today)).toMatchObject({ percent: 0 });
  expect(collectionRate([], today).percent).toBeNull();
});

it("uses executed amounts, keeps overruns visible and handles absent denominators", () => {
  expect(budgetRate({ approved: 100, executed: 110, reserved: 10, available: -20 })).toMatchObject({ percent: 110 });
  expect(budgetRate(null)).toEqual(unavailable);
  expect(landRate({ totalAreaM2: 0, securedAreaM2: 0 }).percent).toBeNull();
  expect(landRate({ totalAreaM2: 10, securedAreaM2: 11 })).toEqual(unavailable);
  expect(landRate({ totalAreaM2: 15389, securedAreaM2: 3976 })).toMatchObject({ percent: 25.8 });
});

it("does not query finance records without permission or send a token for a different organization", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("DB_LANDON_ERP_TOKEN", "test");
  vi.stubEnv("DB_LANDON_ERP_ORG_ID", "other");
  const values = dashboardRates({ ...member, permissions: [] }, Promise.resolve(null));
  expect(await values.land).toEqual(restricted);
  expect(values.collection).toEqual(restricted);
  expect(values.budget).toEqual(restricted);
  expect(request).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  vi.stubEnv("DB_LANDON_ERP_TOKEN", "");
  expect(await dashboardRates(member, Promise.resolve(null)).land).toEqual(disconnected);
});

it("reads only the authorized organization and isolates failures between sources", async () => {
  vi.stubEnv("DB_LANDON_ERP_TOKEN", "test");
  vi.stubEnv("DB_LANDON_ERP_ORG_ID", "org");
  const request = vi.fn().mockResolvedValue(Response.json({ securedAreaM2: 1, totalAreaM2: 4 }));
  vi.stubGlobal("fetch", request);
  rpc.mockResolvedValue({ error: { message: "offline" } });
  const values = dashboardRates(member, Promise.resolve(null));
  expect(await values.land).toMatchObject({ percent: 25 });
  expect(request).toHaveBeenCalledWith("https://db-landon.vercel.app/api/erp/land-summary",
    expect.objectContaining({ headers: { Authorization: "Bearer test" }, redirect: "error" }));
  expect(await values.collection).toEqual(unavailable);
  expect(rpc).toHaveBeenCalledWith("collection_ledger_read", { p_org: "org", p_actor: "id" });
});
