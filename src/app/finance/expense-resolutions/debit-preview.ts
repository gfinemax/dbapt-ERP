"use server";

import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";

export type DraftDebitInput = {
  bankId: string;
  title: string;
  amount: number;
  month: string;
  budgetId?: string;
  detailId?: string;
};

type Preview = { status: "automatic"; name: string; budget: string; detail?: string }
  | { status: "linked"; name: string } | { status: "budget" | "check" | "unavailable" };

export async function previewDraftDebit(id: string | null, form: DraftDebitInput | null): Promise<Preview | null> {
  const actor = await requireExpenseActor();
  if (!actor.active || (!id && !form)) return null;
  if (form && (!Number.isSafeInteger(form.amount) || form.amount <= 0 || !form.bankId)) return null;
  const { data, error } = await expenseDb().schema("finance").rpc("expense_author_debit_preview", {
    p_org: actor.organization_id, p_actor: actor.user_id, p_id: id, p_form: form,
  });
  return error ? { status: "unavailable" } : data;
}
