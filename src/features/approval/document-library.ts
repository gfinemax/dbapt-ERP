import { approvalDb } from "./approval-authorization";
import { getResolutionSubject, type ExpenseSubjectFields } from "@/features/finance/expense-resolution-display";
import { expenseSubjectColumns } from "@/features/finance/expense-subject-index";
import { approvalStatusLabels, type ApprovalStatus } from "./approval-domain";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";

export const libraries = { mine: "내 작성문서", processed: "내가 처리한 문서", all: "전체 문서함" };
export type LibraryScope = keyof typeof libraries;
export const documentKinds = ["기안", "지출결의", "소액지출"];
export const states = ["작성중", "진행중", "결재완료", "반려", "지급대기", "취소"];
type Row = { kind: string; title: string; subtitle: string; date: string; amount: number; status: string; href: string };
type Request = { scope: LibraryScope; kind: string; q: string; status: string; page: number };
const size = 30;

type Base = { id: string; updated_at: string; amount: number | string };

// Fetch only the prefix needed to merge the three independently ordered sources.
async function prefix<T>(limit: number, read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const rows: (Base & T)[] = [];
  while (rows.length < limit) {
    const size = Math.min(500, limit - rows.length);
    const { data, error } = await read(rows.length, rows.length + size - 1);
    if (error) throw error;
    rows.push(...(data ?? []) as (Base & T)[]);
    if (!data || data.length < size) break;
  }
  return rows;
}

export async function loadLibrary(actor: ReimbursementMember, request: Request) {
  const { scope, kind, status, page } = request;
  const db = approvalDb();
  const org = actor.organization_id;
  const user = actor.user_id;
  const mine = scope === "mine", processed = scope === "processed";
  const canRead = actor.permissions.some(p => ["ADMIN", "APPROVE", "PAY"].includes(p));
  const term = request.q.replace(/[^\p{L}\p{N} -]/gu, " ").trim().replace(/\s+/g, "%");
  const limit = page * size + 1;

  async function general(): Promise<Row[]> {
    if (!canRead || status === "지급대기") return [];
    const join = mine ? ",owner:document_authorization_bindings!inner()" : processed ? ",decision:audit_logs!inner()" : "";
    let query = db.schema("approval").from("documents")
      .select("id,document_no,title,amount,drafter_label,approval_status,updated_at" + join)
      .eq("organization_id", org).is("deleted_at", null);
    if (mine) query = query.eq("owner.organization_id", org).eq("owner.drafter_user_id", user);
    if (processed) query = query.eq("decision.auth_actor_id", user).in("decision.action_type", ["AUTH:APPROVE", "AUTH:REJECT", "AUTH:REVISION_REQUEST"]);
    if (term) query = query.or(["title", "document_no", "drafter_label"].map(field => field + ".ilike.*" + term + "*").join(","));
    const mapping: Record<string, string[]> = { 작성중: ["DRAFT"], 진행중: ["SUBMITTED", "IN_REVIEW"], 결재완료: ["APPROVED"], 반려: ["REJECTED", "REVISION_REQUESTED"], 취소: ["WITHDRAWN", "CANCELLED"] };
    if (mapping[status]) query = query.in("approval_status", mapping[status]);
    query = query.order("updated_at", { ascending: false }).order("id");
    const data = await prefix<{ document_no: string; title: string; drafter_label: string; approval_status: ApprovalStatus }>(limit, (from, to) =>
      query.range(from, to));
    return data.map(r => ({ kind: "기안", title: r.title, subtitle: [r.document_no, r.drafter_label].join(" · "),
      date: r.updated_at, amount: Number(r.amount), status: approvalStatusLabels[r.approval_status], href: "/approval/" + r.id }));
  }

  async function expenses(): Promise<Row[]> {
    if (status === "취소" || (!canRead && !actor.permissions.includes("EXPENSE_EDIT"))) return [];
    const join = mine ? ",owner:expense_authorization_bindings!inner()" : processed ? ",decision:expense_workflow_audit_logs!inner()" : "";
    let query = db.schema("finance").from("expense_resolutions")
      .select(`id,resolution_no,${expenseSubjectColumns},author_label,approval_status,payment_status,amount:resolution_data->>totalPaymentAmount,updated_at` + join)
      .eq("organization_id", org).is("deleted_at", null);
    if (mine) query = query.eq("owner.author_user_id", user).eq("owner.organization_id", org);
    if (processed) query = query.eq("decision.actor_id", user).eq("decision.action", "AUTH:APPROVAL")
      .eq("decision.before_data->>approvalStatus", "승인대기").in("decision.after_data->>approvalStatus", ["승인대기", "승인완료", "반려"]);
    if (term) query = query.or(["subject", "resolution_no", "author_label", "resolution_data->>representativeVendorName"].map(field => field + ".ilike.*" + term + "*").join(","));
    if (status === "지급대기") query = query.eq("approval_status", "승인완료").in("payment_status", ["지급전", "지급대기"]);
    else if (status) query = query.eq("approval_status", status === "결재완료" ? "승인완료" : status === "진행중" ? "승인대기" : status);
    query = query.order("updated_at", { ascending: false }).order("id");
    const data = await prefix<ExpenseSubjectFields & { resolution_no: string; author_label: string; approval_status: string; payment_status: string }>(limit, (from, to) =>
      query.range(from, to));
    return data.map(r => ({ kind: "지출결의", title: r.subject ? getResolutionSubject(r) : r.resolution_no, subtitle: [r.resolution_no, r.author_label].join(" · "),
      date: r.updated_at, amount: Number(r.amount), status: r.approval_status === "승인완료" ? r.approval_status + " · " + r.payment_status : r.approval_status,
      href: "/finance/expense-resolutions?resolutionId=" + r.id }));
  }

  async function small(): Promise<Row[]> {
    if (status === "지급대기" || status === "작성중") return [];
    if (!actor.permissions.includes("ADMIN")) {
      const { data, error } = await db.schema("approval").from("small_expense_roles").select("director_id,chair_id").eq("organization_id", org).maybeSingle();
      if (error) throw error;
      if (!data || ![data.director_id, data.chair_id].includes(user)) return [];
    }
    let query = db.schema("approval").from("small_expenses")
      .select("id,description,amount,expense_date,updated_at,review_status" + (processed ? ",decision:small_expense_audit!inner()" : ""))
      .eq("organization_id", org).is("deleted_at", null);
    if (mine) query = query.eq("registered_by", user);
    if (processed) query = query.eq("decision.organization_id", org).eq("decision.actor_id", user).in("decision.action", ["CONFIRM", "RETURN"]);
    if (term) query = query.ilike("description", "%" + term + "%");
    const mapping: Record<string, string> = { 진행중: "PENDING", 결재완료: "CONFIRMED", 반려: "RETURNED", 취소: "CANCELLED" };
    if (mapping[status]) query = query.eq("review_status", mapping[status]);
    const labels: Record<string, string> = { PENDING: "확인대기", CONFIRMED: "확정", RETURNED: "보완요청", CANCELLED: "취소", LEGACY_BATCH: "기존 일괄결의" };
    query = query.order("updated_at", { ascending: false }).order("id");
    const data = await prefix<{ description: string; expense_date: string; review_status: string }>(limit, (from, to) =>
      query.range(from, to));
    return data.map(r => ({ kind: "소액지출", title: r.description, subtitle: r.expense_date, date: r.updated_at,
      amount: Number(r.amount), status: labels[r.review_status] ?? r.review_status,
      href: "/finance/expenses/small?month=" + r.expense_date.slice(0, 7) + "#small-" + r.id }));
  }

  const sources = [general, expenses, small];
  const results = await Promise.allSettled(sources.map((read, i) => !kind || kind === documentKinds[i] ? read() : Promise.resolve([])));
  const failed = results.flatMap((result, i) => result.status === "rejected" ? [documentKinds[i]] : []);
  const rows = results.flatMap(result => result.status === "fulfilled" ? result.value : [])
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return { failed, rows: rows.slice((page - 1) * size, page * size), more: rows.length >= limit };
}
