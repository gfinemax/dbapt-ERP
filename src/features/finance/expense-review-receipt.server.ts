import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildExpenseEvidenceStoragePath } from "./expense-evidence-storage";
import { reviewReceiptError, type ExpenseCorrectionInput } from "./expense-resolution-correction";

function matchesFileType(bytes: Buffer, type: string) {
  switch (type) {
    case "application/pdf": return bytes.subarray(0, 5).toString() === "%PDF-";
    case "image/jpeg": return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png": return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "image/webp": return bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
    default: return false;
  }
}

export async function storeReviewReceipt(
  supabase: SupabaseClient, actor: { organization_id: string; user_id: string },
  resolutionNo: string, input: ExpenseCorrectionInput,
) {
  if ("receipt" in input.patch) throw new Error("영수증 파일을 직접 선택해 주세요.");
  if (!input.receipt) return;
  const file = input.receipt.get("file");
  if (!(file instanceof File) || "missingEvidenceReason" in input.patch) throw new Error("영수증 파일을 확인해 주세요.");
  const problem = reviewReceiptError(file);
  if (problem) throw new Error(problem);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!matchesFileType(bytes, file.type)) throw new Error("영수증 파일 형식과 내용이 일치하지 않습니다.");

  // Replaying a save after a lost response must produce the same immutable path and RPC patch.
  const id = createHash("sha256").update(JSON.stringify([actor.organization_id, actor.user_id,
    input.id, input.key, file.name, file.type])).update(bytes).digest("hex");
  const storagePath = [actor.organization_id, actor.user_id, buildExpenseEvidenceStoragePath(resolutionNo, id, file.type)].join("/");
  const bucket = supabase.storage.from("expense-evidence");
  const { error } = await bucket.upload(storagePath, bytes, { contentType: file.type, upsert: false });
  if (error && error.statusCode !== "409") throw new Error("영수증을 업로드하지 못했습니다. 다시 시도해 주세요.");
  return {
    attachment: { id, storagePath, fileName: file.name, contentType: file.type, fileSize: file.size },
    async discard() {
      if (!error) await bucket.remove([storagePath]);
    },
  };
}
