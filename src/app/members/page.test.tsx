import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import MembersRoute from "./page";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), fetch: vi.fn() }));
vi.mock("@/features/finance/reimbursement-auth", () => ({ reimbursementIdentity: mocks.identity }));
vi.mock("@/lib/peopleon/members-table", () => ({ fetchPeopleOnMembersTable: mocks.fetch }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("login"); } }));

it("requires an ERP session before requesting the peopleON list", async () => {
  mocks.identity.mockResolvedValueOnce(null);
  await expect(MembersRoute({})).rejects.toThrow("login");
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("defaults to registered members and does not fall back to example members", async () => {
  mocks.identity.mockResolvedValueOnce({ display_name: "관리자" });
  mocks.fetch.mockRejectedValueOnce(new Error("timeout"));
  render(await MembersRoute({}));
  expect(mocks.fetch).toHaveBeenCalledWith({tier: "등기조합원"});
  expect(screen.getByRole("alert")).toHaveTextContent("불러오지 못했습니다");
  expect(screen.queryByRole("table")).toBeNull();
});
