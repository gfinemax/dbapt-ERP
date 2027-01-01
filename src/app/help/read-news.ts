"use server";

import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { expenseDb } from "@/features/finance/expense-authorization";
import { newsFor } from "./news";

export async function markRead(keys:string[]) {
  const actor=await requireReimbursementIdentity();
  if(!actor.active || !Array.isArray(keys) || !keys.length || keys.length>1000) return false;
  const allowed=new Set((await newsFor(actor)).map(item=>item.id));
  if(!keys.every(id=>allowed.has(id))) return false;
  const records=[...new Set(keys)].map(update_key=>({
    organization_id:actor.organization_id,actor_id:actor.user_id,update_key,
  }));
  const {error}=await expenseDb().schema("finance").from("help_update_reads").upsert(records,{
    onConflict:"organization_id,actor_id,update_key",ignoreDuplicates:true,
  });
  return !error;
}
