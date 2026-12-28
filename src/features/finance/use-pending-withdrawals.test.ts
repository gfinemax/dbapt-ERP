import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePendingWithdrawals } from "./use-pending-withdrawals";

afterEach(() => vi.unstubAllGlobals());

it("cancels a pending count on open and reuses the completed list count on close", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockReturnValueOnce(new Promise<Response>(() => {}))
    .mockImplementation(async () => Response.json({ total: 1, rows: [{ id: "one" }] }));
  vi.stubGlobal("fetch", fetcher);
  const { result } = renderHook(() => usePendingWithdrawals("api", [], false));
  const signal = fetcher.mock.calls[0][1]?.signal;
  act(() => result.current.setOpen(true));
  expect(signal?.aborted).toBe(true);
  await waitFor(() => expect(result.current.rows).toHaveLength(1));
  act(() => result.current.setOpen(false));
  expect(result.current).toMatchObject({ total: 1, rows: [], loading: false });
  expect(fetcher).toHaveBeenCalledTimes(2);
  act(() => result.current.setOpen(true));
  await waitFor(() => expect(result.current.rows).toHaveLength(1));
  expect(fetcher).toHaveBeenCalledTimes(3);
});
