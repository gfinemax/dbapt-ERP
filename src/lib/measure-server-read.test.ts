import { afterEach, expect, it, vi } from "vitest";
import { measureServerRead } from "./measure-server-read";

afterEach(() => { vi.restoreAllMocks(); });

it("reports only slow operations and never logs results or error contents", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(30)
    .mockReturnValueOnce(100).mockReturnValueOnce(900);
  expect(await measureServerRead("expense-list", async () => "private value")).toBe("private value");
  expect(warn).not.toHaveBeenCalled();
  await expect(measureServerRead("expense-inbox", async () => { throw new Error("private error"); }))
    .rejects.toThrow("private error");
  expect(warn.mock.calls).toEqual([["[erp] slow read", { operation: "expense-inbox", durationMs: 800 }]]);
});
