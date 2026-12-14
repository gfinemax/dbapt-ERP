import type { ApprovalBudgetSummary } from "@/features/approval/approval-repository";
import { koreaDate, type ReimbursementMember } from "@/features/finance/reimbursement-domain";
import { reimbursementDb } from "@/features/finance/reimbursement-repository";
import { budgetRate, collectionRate, disconnected, landRate, restricted, unavailable, type Rates } from "./dashboard-rates";

async function collections(member: ReimbursementMember) {
  const { data, error } = await reimbursementDb().schema("finance").rpc("collection_ledger_read", {
    p_actor: member.user_id, p_org: member.organization_id,
  });
  if (error || !Array.isArray(data?.assessments)) return unavailable;
  const memberOnly = data.external_recognitions?.filter((entry: { status: string; linkage_status: string }) =>
    entry.status === "ACTIVE" && entry.linkage_status === "MEMBER_LEVEL").length;
  return collectionRate(data.assessments, koreaDate(), memberOnly);
}

async function land(member: ReimbursementMember) {
  const token = process.env.DB_LANDON_ERP_TOKEN;
  if (!token || !process.env.DB_LANDON_ERP_ORG_ID) return disconnected;
  if (member.organization_id !== process.env.DB_LANDON_ERP_ORG_ID) return restricted;
  const response = await fetch("https://db-landon.vercel.app/api/erp/land-summary", {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(5000), cache: "no-store", redirect: "error",
  });
  if (!response.ok) return unavailable;
  return landRate(await response.json());
}

export function dashboardRates(member: ReimbursementMember, budget: Promise<ApprovalBudgetSummary | null>): Rates {
  const staff = member.active && member.permissions.some(p => ["ADMIN", "CLOSE", "PAY", "APPROVE", "SENIOR"].includes(p));
  const readBudget = member.active && member.permissions.some(p => ["ADMIN", "APPROVE", "PAY"].includes(p));
  return {
    collection: staff ? collections(member).catch(() => unavailable) : restricted,
    budget: readBudget ? budget.then(budgetRate).catch(() => unavailable) : restricted,
    land: member.active ? land(member).catch(() => unavailable) : restricted,
  };
}
