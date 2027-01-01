import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { parseExpenseResolutionListRequest } from "./expense-resolution-list";
import { listExpenseResolutionPageFromSupabase } from "./expense-resolution-repository";
import { expenseResolutionFixture, legacyPendingSecretaryExpenseFixture } from "./expense-resolution-test-fixture";

const db = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: db }));

it.each(["same", "outside"])("starts target and page reads together and merges the %s target once", async target => {
  const reads: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const client = createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/expense_resolutions")) return Response.json([]);
      const detail = url.searchParams.get("id") === "eq." + target;
      if (!detail) {
        expect(url.searchParams.get("select")).toContain("subject:resolution_data->subject");
        expect(url.searchParams.get("select")).not.toContain("resolution_data->history");
        expect(url.searchParams.get("select")).not.toContain("resolution_data->evidenceFiles");
      }
      reads.push(detail ? "detail" : "list");
      await blocked;
      const data = expenseResolutionFixture({ id: detail ? target : "same", subject: detail ? "상세" : "목록" });
      const row = detail ? { resolution_data: data } : { id: data.id, subject: data.subject };
      return Response.json([row], { headers: { "content-range": "0-0/1" } });
    } },
  });
  db.mockReturnValue(client);
  const result = listExpenseResolutionPageFromSupabase({ ...parseExpenseResolutionListRequest({}), includeId: target }, {
    user_id: "user", organization_id: "org", active: true, display_name: "담당자", permissions: ["ADMIN"],
  });
  try {
    await vi.waitFor(() => expect(reads.sort()).toEqual(["detail", "list"]));
  } finally {
    release();
  }
  const page = await result;
  expect(page?.items.map(row => row.id)).toEqual(target === "same" ? ["same"] : ["outside", "same"]);
  expect(page?.items[0].subject).toBe("상세");
  expect(page?.detail?.id).toBe(target);
  if (target === "outside") expect(page?.items[1]).not.toHaveProperty("budgetSnapshot");
  expect(page?.pagination.total).toBe(1);
});

it.each([
  [undefined, "예산항목 선택 필요", "예산 귀속 확인"],
  ["linked", "예산초과", "예산 부족"],
  ["linked", "정상", "초안 확인·상신"],
] as const)("checks actionable candidates by identity, approval step and budget (%s, %s)", async (budgetId, budgetCheckStatus, label) => {
  const viewer = { user_id: "viewer", organization_id: "org", active: true, display_name: "담당자", permissions: ["APPROVE" as const] };
  const binding = { author_user_id: "author", steps: [{ order: 2, approver_user_id: viewer.user_id }], version: 1 };
  const rows = [
    {
      ...expenseResolutionFixture({ id: "own-draft", approvalStatus: "작성중", budgetId }),
      budgetSnapshot: undefined, budgetCheckStatus,
      binding: { ...binding, author_user_id: viewer.user_id },
    },
    {
      ...expenseResolutionFixture({ id: "future-step", approvalStatus: "승인대기", approvalLine: [
        { order: 1, approver: "담당자 A", role: "검토", status: "결재대기" },
        { order: 2, approver: "담당자", role: "최종결재", status: "대기" },
      ] }),
      binding,
    },
  ];
  const fetchPage = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.searchParams.has("id")) {
      expect(url.searchParams.get("id")).toBe("in.(own-draft)");
      expect(url.searchParams.get("organization_id")).toBe("eq.org");
      expect(url.searchParams.get("select")).toContain("expenseItems:resolution_data->expenseItems");
      return Response.json([rows[0]]);
    }
    expect(url.searchParams.get("own.author_user_id")).toBe("eq.viewer");
    expect(url.searchParams.get("assigned.steps")).toBe('cs.[{"approver_user_id":"viewer"}]');
    expect(url.searchParams.get("or")).toContain("assigned.not.is.null");
    expect(url.searchParams.get("select")).not.toContain("expenseItems");
    expect(url.searchParams.get("select")).not.toContain("history");
    return Response.json(rows);
  });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "actionable-test" },
    global: { fetch: fetchPage },
  }));
  const page = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({ scope: "actionable" }), viewer);
  expect(page?.items.map(row => [row.id, row.workLabel])).toEqual([["own-draft", label]]);
  expect(page?.pagination.total).toBe(1);
  expect(fetchPage).toHaveBeenCalledTimes(2);
});

it.each(["ADMIN", "ACCOUNTING"] as const)("excludes ledger work from the %s writer queue", async permission => {
  const binding = { author_user_id: "another-author", steps: [], version: 1 };
  const rows = [
    { ...expenseResolutionFixture({ id: "budget", expenseKind: "BANK_POST_APPROVAL" }), binding },
    { ...expenseResolutionFixture({ id: "returned", approvalStatus: "반려" }), binding },
    { ...expenseResolutionFixture({ id: "ledger", approvalStatus: "승인완료", paymentStatus: "지급완료", voucherStatus: "전표초안", voucherNo: "지출-1" }), binding },
    { ...expenseResolutionFixture({ id: "ordinary" }), budgetSnapshot: undefined, binding },
    { ...expenseResolutionFixture({ id: "complete", approvalStatus: "승인완료", paymentStatus: "지급완료", voucherStatus: "전표확정" }), binding },
  ];
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `shared-queue-${permission}` },
    global: { fetch: async input => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/workflow_transactions")) {
        expect(url.searchParams.get("source_id")).toBe("in.(ledger)");
        return Response.json([{ source_id: "ledger", id: "integrated" }]);
      }
      if (url.searchParams.has("id")) {
        expect(url.searchParams.get("id")).toBe("in.(budget,returned)");
        return Response.json(rows.slice(0, 2).reverse());
      }
      expect(url.searchParams.get("or")).not.toContain("voucher_status.neq.전표확정");
      expect(url.searchParams.get("select")).toContain("budgetCheckStatus:resolution_data->budgetSnapshot->>budgetCheckStatus");
      return Response.json(rows);
    } },
  }));
  const page = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({ scope: "actionable" }), {
    user_id: "manager", organization_id: "org", active: true, display_name: "담당자", permissions: [permission],
  });
  expect(page?.items.map(row => [row.id, row.workLabel])).toEqual([
    ["budget", "예산 귀속 확인"], ["returned", "반려 후 수정"],
  ]);
  expect(page?.pagination.total).toBe(2);
});

it("reads approval history only for legacy candidates and keeps an outdated approval route out of the work list", async () => {
  const legacy = legacyPendingSecretaryExpenseFixture();
  const { history, ...candidate } = legacy;
  const binding = { author_user_id: "author", steps: [{ order: 1, approver_user_id: "chair" }], version: 1 };
  const fetchPage = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.searchParams.has("id")) {
      expect(url.searchParams.get("select")).toBe("id,history:resolution_data->history");
      expect(url.searchParams.get("organization_id")).toBe("eq.org");
      return Response.json([{ id: legacy.id, history }]);
    }
    return Response.json([{ ...candidate, approvalPolicy: null, binding }]);
  });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "actionable-legacy-history" },
    global: { fetch: fetchPage },
  }));
  const result = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({ scope: "actionable" }), {
    user_id: "chair", organization_id: "org", active: true, display_name: "안동연", permissions: ["APPROVE"],
  });
  expect(result?.items).toEqual([]);
  expect(fetchPage).toHaveBeenCalledTimes(2);
});

it("filters a custom project and orders before pagination in one query", async () => {
  const project = "총회 & 안내";
  const fetchPage = vi.fn(async (input: RequestInfo | URL) => {
    const params = new URL(String(input)).searchParams;
    expect(params.get("project_name")).toBe("eq." + project);
    expect(params.get("order")).toBe("project_name.desc.nullslast,resolution_no.asc,id.asc");
    expect(params.get("offset")).toBe("25");
    expect(params.get("limit")).toBe("25");
    return Response.json([], { headers: { "content-range": "*/27" } });
  });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "project-" + project },
    global: { fetch: fetchPage },
  }));
  const page = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({
    project, page: "2", sort: "project_desc",
  }), { user_id: "user", organization_id: "org", active: true, display_name: "담당자", permissions: ["PAY"] });
  expect(page?.pagination).toMatchObject({ project, sort: "project_desc", total: 27, totalPages: 2 });
  expect(fetchPage).toHaveBeenCalledTimes(1);
});

it.each([
  ["evidence", "resolution_data->>evidenceAttached.is.null"],
  ["budget", "budget_id.is.null"],
  ["accounting", "voucher_status.neq.전표확정"],
])("filters %s before fetching the requested range", async (attention, criterion) => {
  const fetchPage = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    expect(url.searchParams.get("offset")).toBe("25");
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("organization_id")).toBe("eq.org");
    expect(url.searchParams.get("or")).toContain(criterion);
    return Response.json([], { headers: { "content-range": "*/27" } });
  });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `attention-${attention}` },
    global: { fetch: fetchPage },
  }));
  const result = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({ attention, page: "2" }), {
    user_id: "user", organization_id: "org", active: true, display_name: "담당자", permissions: ["ADMIN"],
  });
  expect(result?.pagination).toMatchObject({ attention, total: 27, totalPages: 2 });
});

it.each([
  { project: "2026년 일반운영", q: "", page: "2", ids: ["legacy"], total: 2 },
  { project: "", q: "", page: "1", ids: ["unresolved"], total: 1 },
  { project: undefined, q: "2026년 일반운영", page: "1", ids: ["blank"], total: 2 },
  { project: undefined, q: "", page: "2", ids: ["blank"], total: 4 },
])("applies display projects before pagination for $project and $q", async ({ project, q, page, ids, total }) => {
  const rows = [
    { id: "legacy", projectName: "사무국 운영관리", resolutionNo: "3" },
    { id: "previous", projectName: "사무국 운영관리", actualExpenseDate: "2025-10-01", resolutionNo: "1" },
    { id: "blank", projectName: "", resolutionNo: "2" },
    { id: "unresolved", projectName: "", subject: "총회 경비", resolutionNo: "4" },
  ].map(row => expenseResolutionFixture(row));
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "normalized-project" },
    global: { fetch: async input => {
      const params = new URL(String(input)).searchParams;
      expect(params.get("organization_id")).toBe("eq.org");
      expect(params.get("project_name")).toBeNull();
      if (project === "") expect(params.get("or")).toContain("project_name.is.null");
      if (!params.has("id")) {
        expect(params.get("select")).toContain("plannedPaymentDate");
        return Response.json(project === "" ? rows.filter(row => !row.projectName) : rows);
      }
      expect(params.get("id")).toBe("in.(" + ids.join(",") + ")");
      return Response.json(rows.filter(row => ids.includes(row.id)));
    } },
  }));
  const request = parseExpenseResolutionListRequest({ project, q, page, sort: "project_asc" });
  const result = await listExpenseResolutionPageFromSupabase({ ...request, pageSize: 1 }, {
    user_id: "user", organization_id: "org", active: true, display_name: "담당자", permissions: ["PAY"],
  });
  expect(result?.items.map(row => row.id)).toEqual(ids);
  expect(result?.pagination.total).toBe(total);
});

it.each(["actionable", "mine"] as const)("sorts all matching %s rows before taking the page and restores order after hydration", async scope => {
  const viewer = { user_id: "writer", organization_id: "org", active: true, display_name: "작성자", permissions: ["APPROVE" as const] };
  const rows = [10, 3, 2, 1].map(n => ({
    ...expenseResolutionFixture({ id: "r" + n, approvalStatus: "작성중", subject: "2026-12-01 회의 " + n,
      vendorName: "상점 " + n, resolutionNo: "지결-" + n }),
    binding: { author_user_id: viewer.user_id, steps: [], version: 1 },
  }));
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: "sort-" + scope },
    global: { fetch: async input => {
      const params = new URL(String(input)).searchParams;
      expect(params.get("organization_id")).toBe("eq.org");
      if (scope === "mine") expect(params.get("binding.author_user_id")).toBe("eq.writer");
      if (!params.has("id")) {
        expect(params.get("select")).not.toContain("expenseItems");
        expect(params.get("offset")).toBe("0");
        return Response.json(rows);
      }
      expect(params.get("id")).toBe("in.(r3,r10)");
      expect(params.get("select")).toContain("expenseItems");
      return Response.json(rows.slice(0, 2));
    } },
  }));
  const request = parseExpenseResolutionListRequest({ scope, sort: scope === "mine" ? "vendor_asc" : "subject_asc", page: "2" });
  const page = await listExpenseResolutionPageFromSupabase({ ...request, pageSize: 2 }, viewer);
  expect(page?.items.map(row => row.id)).toEqual(["r3", "r10"]);
  expect(page?.pagination).toMatchObject({ total: 4, totalPages: 2, page: 2, sort: request.sort });
});


it.each(["ACCOUNTING", "EXPENSE_EDIT", "ADMIN"] as const)("only checks outstanding paid items for the accounting list (%s)", async permission => {
  const checks: string[][] = [];
  const paid = expenseResolutionFixture({ approvalStatus: "승인완료", paymentStatus: "지급완료", voucherStatus: "전표초안" });
  db.mockReturnValue(createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: permission },
    global: { fetch: async (input, init) => {
      if (String(input).endsWith("/rpc/expense_voucher_queue")) {
        checks.push(JSON.parse(String(init?.body)).p_ids);
        return Response.json([{ id: "a", reason: "증빙 미첨부" }, { id: "b", reason: "차변 계정 확인 필요" }]);
      }
      return Response.json([{ ...paid, id: "a" }, { ...paid, id: "b" }, { ...paid, id: "c", voucherStatus: "전표확정" },
        { ...paid, id: "d", approvalStatus: "작성중" }], { headers: { "content-range": "0-3/4" } });
    } },
  }));
  const actor = { active: true, user_id: "user", display_name: "담당자", organization_id: "org", permissions: [permission] };
  const page = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({}), actor);
  const mine = await listExpenseResolutionPageFromSupabase(parseExpenseResolutionListRequest({ scope: "mine" }), actor);
  expect(mine?.pagination.accountingLabels).toBeUndefined();
  expect(checks).toEqual(permission === "EXPENSE_EDIT" ? [] : [["a", "b"]]);
  expect(page?.pagination.accountingLabels).toEqual(permission === "EXPENSE_EDIT" ? undefined
    : { a: "증빙 확인 필요", b: "계정 확인 필요" });
});
