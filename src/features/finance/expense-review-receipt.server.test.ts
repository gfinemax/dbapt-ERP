// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { storeReviewReceipt } from "./expense-review-receipt.server";
import type { ExpenseCorrectionInput } from "./expense-resolution-correction";

function fixture() {
  const upload = vi.fn().mockResolvedValue({ error: null });
  const remove = vi.fn();
  const client = { storage: { from: () => ({ upload, remove }) } } as unknown as SupabaseClient;
  const actor = { organization_id: "org", user_id: "reviewer" };
  const receipt = new FormData();
  receipt.set("file", new File(["%PDF-1.7"], "receipt.pdf", { type: "application/pdf" }));
  const input: ExpenseCorrectionInput = { key: "save", id: "doc", reason: "영수증 첨부", revision: 1, patch: {}, receipt };
  const save = () => storeReviewReceipt(client, actor, "지결-2026-0196", input);
  return { save, input, receipt, upload, remove };
}

it("uses one immutable review attachment per retry and never deletes a pre-existing file", async () => {
  const { save, upload, remove } = fixture();
  const first = await save();
  expect(first?.attachment.storagePath).toMatch(/^org\/reviewer\/expense-resolutions\/2026-0196\/[a-f0-9]{64}\.pdf$/);
  expect(upload).toHaveBeenCalledWith(first?.attachment.storagePath, Buffer.from("%PDF-1.7"),
    { contentType: "application/pdf", upsert: false });
  upload.mockResolvedValueOnce({ error: { statusCode: "409" } });
  const retry = await save();
  expect(retry?.attachment).toEqual(first?.attachment);
  await retry?.discard();
  expect(remove).not.toHaveBeenCalled();
});

it("rejects a client-provided path, a disguised file and an oversized file before upload", async () => {
  const { save, receipt, input, upload } = fixture();
  Object.assign(input.patch, { receipt: { storagePath: "other" } });
  await expect(save()).rejects.toThrow("직접 선택");
  input.patch = {};
  receipt.set("file", new File(["text"], "receipt.pdf", { type: "application/pdf" }));
  await expect(save()).rejects.toThrow("형식");
  receipt.set("file", new File([new Uint8Array(4194305)], "large.png", { type: "image/png" }));
  await expect(save()).rejects.toThrow("4MB");
  expect(upload).not.toHaveBeenCalled();
});
