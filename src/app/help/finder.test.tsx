import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { menus } from "./catalog";
import { HelpTrigger } from "./trigger";
import { Finder } from "./finder";

const calls=vi.hoisted(()=>({ feedback:vi.fn(),load:vi.fn(),save:vi.fn(),lookup:vi.fn() }));
vi.mock("./actions",()=>({feedback:calls.feedback}));
vi.mock("./lookup",()=>({lookup:calls.lookup}));
vi.mock("@/app/finance/quick-menu/actions",()=>({loadQuickMenuPreferencesAction:calls.load,saveQuickMenuPreferencesAction:calls.save}));

beforeEach(()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:true,json:async()=>({items:menus(["ADMIN"]),incomplete:false})}));
  for(const method of ["show","showModal","close"]) {
    Object.defineProperty(HTMLDialogElement.prototype,method,{configurable:true,value:function(this:HTMLDialogElement){
      this.toggleAttribute("open",method!=="close");
    }});
  }
});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});

it("loads only on demand, finds coffee coupons and returns focus to a draft",async()=>{
  render(<><input aria-label="작성중" defaultValue="임시 내용"/><HelpTrigger search/></>);
  const draft=screen.getByLabelText("작성중");
  draft.focus();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.keyDown(document,{key:"k",ctrlKey:true});
  const input=await screen.findByRole("searchbox",{name:"메뉴와 도움말 찾기"},{timeout:4500});
  fireEvent.change(input,{target:{value:"커피 쿠폰"}});
  const guide=await screen.findByRole("link",{name:/운영비 사용 매뉴얼/});
  expect(guide.getAttribute("href")).toContain("?q=커피쿠폰");
  expect(guide).toHaveAttribute("target","_blank");
  fireEvent.keyDown(input,{key:"Escape"});
  expect(draft).toHaveValue("임시 내용");
  expect(draft).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps searches local and saves a requested favorite through the current revision",async()=>{
  calls.load.mockResolvedValue({authenticated:true,revision:5,menuIds:["budget"]});
  calls.save.mockResolvedValue({revision:6});
  render(<Finder/>);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"가나다라마바사"}});
  await screen.findByText(/검색어 제안/);
  expect(calls.feedback).not.toHaveBeenCalled();
  fireEvent.change(input,{target:{value:"통장 내역"}});
  fireEvent.click(screen.getByRole("button",{name:"전체 거래내역 즐겨찾기 추가"}));
  await waitFor(()=>expect(calls.save).toHaveBeenCalledWith(["budget","bank"],5,expect.any(String)));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("loads the current year's guidance inside a form without submitting",async()=>{
  calls.lookup.mockResolvedValue({purpose:"수령 대상과 목적을 확인하세요.",confirmed:true});
  const submit=vi.fn();
  render(<form onSubmit={submit}><HelpTrigger context="expense" label="계정 선택 기준" item="복리후생비" year="2026"/></form>);
  fireEvent.click(screen.getByText("계정 선택 기준"));
  expect(await screen.findByText("수령 대상과 목적을 확인하세요.")).toBeVisible();
  expect(calls.lookup).toHaveBeenCalledWith("복리후생비","2026");
  fireEvent.click(screen.getByRole("button",{name:"도움말 닫기"}));
  expect(submit).not.toHaveBeenCalled();
});
