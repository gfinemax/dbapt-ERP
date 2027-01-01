import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import HelpPage from "./page";

vi.mock("@/components/erp-shell",()=>({ ErpShell:({children}:{children:React.ReactNode})=>children }));
vi.mock("./actions",()=>({feedback:vi.fn(),saveTopic:vi.fn()}));
vi.mock("@/app/finance/quick-menu/actions",()=>({}));
vi.mock("@/features/finance/expense-authorization",()=>({expenseDb:vi.fn()}));
const identity = vi.hoisted(() => vi.fn());
vi.mock("@/features/finance/reimbursement-auth", () => ({ reimbursementIdentity: identity }));
vi.mock("@/features/finance/reimbursement-login", () => ({ ReimbursementLogin: () => <p>로그인</p> }));

it("requires a session before returning the internal guide", async () => {
  identity.mockResolvedValueOnce(null);
  render(await HelpPage({searchParams:Promise.resolve({})}));
  expect(screen.getByText("로그인")).toBeVisible();
  expect(screen.queryByRole("article")).toBeNull();
});

it("renders all nine chapters, internal links and tables from the manual", async () => {
  identity.mockResolvedValueOnce({ active: true, permissions:[] });
  render(await HelpPage({searchParams:Promise.resolve({view:"all"})}));
  expect(screen.getAllByRole("article")).toHaveLength(9);
  const links = within(screen.getByRole("navigation")).getAllByRole("link");
  expect(links).toHaveLength(9);
  links.forEach(link => expect(document.getElementById(link.getAttribute("href")!.slice(1))).toBeInTheDocument());
  expect(screen.getByRole("link", { name: "지출·정산 운영기준" })).toHaveAttribute("href", "/help?chapter=09-expense-policy");
  expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
});

it("shows workflow and role-based links, and keeps management private",async()=>{
  identity.mockResolvedValueOnce({active:true,permissions:["APPROVE"]});
  render(await HelpPage({searchParams:Promise.resolve({view:"manage"})}));
  expect(screen.getByText("결재와 반려 처리")).toBeVisible();
  expect(screen.getByText("통장 선출금 지출의 처리 순서")).toBeVisible();
  expect(screen.queryByText(/FAQ·업무 기준 등록/)).toBeNull();
  expect(screen.queryByRole("article")).toBeNull();
});
