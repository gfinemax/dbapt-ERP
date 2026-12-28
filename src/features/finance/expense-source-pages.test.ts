import { expect, it } from "vitest";
import { readExpenseSourcePages } from "./expense-source-pages";

it.each([1000, 400])("keeps 3,104 rows ordered with a response cap of %i and at most three concurrent pages", async cap => {
  const input = Array.from({ length: 3104 }, (_, id) => id);
  let active = 0;
  let peak = 0;
  const starts: number[] = [];
  const rows = await readExpenseSourcePages(async (start, end) => {
    starts.push(start);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    if (start === cap) await Promise.resolve();
    active--;
    return { data: input.slice(start, Math.min(end + 1, start + cap)), error: null, count: start ? null : input.length };
  });
  expect(rows).toEqual(input);
  expect(peak).toBe(3);
  expect(starts).toEqual(Array.from({ length: Math.ceil(input.length / cap) }, (_, i) => i * cap));
});

it("does not return partial results when a page fails", async () => {
  await expect(readExpenseSourcePages(async start => ({
    data: [start], error: start === 2 ? { message: "read failed" } : null, count: 4,
  }))).rejects.toThrow("read failed");
});
