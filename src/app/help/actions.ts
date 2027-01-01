"use server";

import { revalidatePath } from "next/cache";
import { requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { expenseDb, requireExpenseActor } from "@/features/finance/expense-authorization";
import { chapters } from "./catalog";

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export async function saveTopic(_previous: string, form: FormData) {
  const actor = await requireExpenseActor("ADMIN");
  const read = (name: string) => String(form.get(name) ?? "").trim();
  const title = read("title"), body = read("body"), reason = read("reason"), category = read("category");
  const topic = read("topic") || crypto.randomUUID();
  const revision = Number(read("revision"));
  if (!uuid.test(topic) || !Number.isSafeInteger(revision) || revision<0 || !["faq","policy"].includes(category)
    || !title || title.length>100 || !body || body.length>3000 || !reason || reason.length>200) return "입력 항목과 길이를 확인하세요.";
  const org = actor.organization_id;
  const records = expenseDb().schema("finance").from("help_revisions");
  const last = await records.select("revision,category").eq("organization_id",org).eq("topic",topic)
    .order("revision",{ascending:false}).limit(1).maybeSingle();
  const conflict = "최신 내용이 바뀌었습니다. 새로고침하고 다시 확인하세요.";
  if (last.error) return "변경 이력을 확인할 수 없습니다.";
  if ((last.data?.revision ?? 0)!==revision || (last.data && last.data.category!==category)) return conflict;
  const {error} = await records.insert({organization_id:org,topic,category,title,body,reason,revision:revision+1,
    published:read("mode")==="publish",author_id:actor.user_id,author_name:actor.display_name});
  if (error) return error.code==="23505" ? conflict : "저장하지 못했습니다. 다시 시도하세요.";
  revalidatePath("/help");
  return read("mode")==="publish" ? "게시했습니다." : "검토용 초안을 저장했습니다.";
}

export async function feedback(subject: string, helpful: boolean | null) {
  const actor = await requireReimbursementIdentity();
  if (typeof subject!=="string" || !subject.trim() || subject.length>80) return false;
  if (helpful===null ? !/^[가-힣a-zA-Z ·]{2,32}$/.test(subject) :
    typeof helpful!=="boolean" || !(chapters.includes(subject) || uuid.test(subject))) return false;
  const {error} = await expenseDb().schema("finance").from("help_feedback").upsert({
    organization_id:actor.organization_id,actor_id:actor.user_id,kind:helpful===null?"suggestion":"vote",
    subject:subject.trim(),helpful,
  });
  return !error;
}
