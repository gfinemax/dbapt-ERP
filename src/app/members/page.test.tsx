import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import MembersRoute from "./page";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), fetch: vi.fn() }));
vi.mock("@/features/finance/reimbursement-auth", () => ({ reimbursementIdentity: mocks.identity }));
vi.mock("@/lib/peopleon/members-table", () => ({ fetchPeopleOnMembersTable: mocks.fetch }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("requires an ERP session before requesting the peopleON list", async () => {
  mocks.identity.mockResolvedValueOnce(null);
  render(await MembersRoute({}));
  expect(screen.getByLabelText(/이메일/)).toBeInTheDocument();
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

it("keeps identity service outages distinct from login and never requests the list", async () => {
  mocks.fetch.mockClear();
  mocks.identity.mockRejectedValueOnce(new Error("private"));
  render(await MembersRoute({}));
  expect(screen.getByRole("alert")).toHaveTextContent("다시 조회");
  expect(screen.queryByLabelText(/이메일/)).toBeNull();
  expect(mocks.fetch).not.toHaveBeenCalled();
});
