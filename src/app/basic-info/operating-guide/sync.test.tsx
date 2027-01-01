import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { catalog } from "./catalog";
import { current, findEntry, manualEntries, matches, needsReview } from "./model";
import { Manual } from "./manual";
import { lookup } from "@/app/help/lookup";
import { indexFor } from "@/app/help/repository";
import { search } from "@/app/help/catalog";

const reader=vi.hoisted(()=>vi.fn());
vi.mock("./reader",()=>({readManual:reader}));
vi.mock("./actions",()=>({saveGuide:vi.fn()}));
vi.mock("@/features/finance/expense-authorization",()=>({expenseDb:vi.fn()}));

const budget={ id:"b",budget_code:"OPERATING-WELFARE",budget_item:"직원 복지",fiscal_year:2027,calculation_basis:"식대",mapping_status:"CONFIRMED" };
const account={ id:"a",name:"직원 식비",description:"야간 근무자 식사만 지원",subject_type:"지출",business_category:"운영비",aliases:["야식대"] };
const link={budget_id:"b",account_subject_id:"a"};
const update={...catalog["복리후생비"],purpose:"교대근무자 식비",caution:"커피쿠폰 지원 제외",revision:1,budget_id:"b",author_name:"관리자",reason:"기준 변경",created_at:"2027-01-01"};
const detail={budget_id:"b",name:"야간 식사",status:"POLICY_REVIEW",policy_note:"근무표 확인"};
const entries=manualEntries([budget],[detail],[link],[account],[update]);

it("uses stable codes for templates, current names for display, and IDs for edits",()=>{
  const row=entries[0];
  expect(row.initial).toEqual(catalog["복리후생비"]);
  expect(current(row).purpose).toBe(update.purpose);
  expect(findEntry(entries,"복리후생비")).toBe(row);
  expect(findEntry(entries,"이전 계정","b")).toBe(row);
  expect(findEntry(entries,"직원 복지","invalid")).toBeUndefined();
  for (const query of ["직원 식비","야식대","야간 식사","근무표 확인","교대근무자","야간 근무자"]) expect(matches(row,query)).toBe(true);
  expect(row.rules.join(" ")).toContain("검토 필요");
});
it("keeps a new unlinked operating expense discoverable without giving it a budget or publishing a template",()=>{
  const other={...account,id:"asset",subject_type:"자산"};
  const items=manualEntries([{...budget,budget_code:"NEW",budget_item:"복리후생비"}],[],[],[account,other],[]);
  expect(items).toHaveLength(2);
  expect(items[0].hasTemplate).toBe(false);
  expect(items.every(needsReview)).toBe(true);
  expect(items[1].standalone).toBe(true);
  render(<Manual entries={items} years={[2027]} year={2027} initialId="account-a" canEdit/>);
  const article=within(screen.getAllByRole("article")[0]);
  expect(article.getByText(account.description)).toBeVisible();
  expect(article.queryByRole("button",{name:"설명 수정"})).toBeNull();
  expect(manualEntries([budget],[],[link],[account],[])).toHaveLength(1);
});
it("uses the updated basis and guidance in the comparison, print view and inline hint",async()=>{
  render(<Manual entries={entries} years={[2027]} year={2027} initialQuery="커피쿠폰" canEdit={false}/>);
  expect(screen.getAllByText("커피쿠폰 지원 제외").length).toBeGreaterThanOrEqual(3);
  expect(screen.getAllByText(/야간 근무자 식사만 지원/).length).toBeGreaterThanOrEqual(3);
  expect(screen.queryByText("임직원 공통 복지로 제공하는 커피·간식")).toBeNull();
  reader.mockResolvedValue({entries});
  expect(await lookup("옛 명칭","2027","b")).toMatchObject({title:"직원 복지",caution:update.caution,rules:entries[0].rules});
  expect(await lookup("직원 복지","2026","b")).toBeNull();
});
it("includes current records in authorized global searches only",async()=>{
  const actor={user_id:"user",organization_id:"org",display_name:"테스트",active:true};
  reader.mockReset().mockResolvedValue({entries});
  const limited=await indexFor({...actor,permissions:[]});
  expect(reader).not.toHaveBeenCalled();
  expect(search(limited.items,"교대근무자")).toHaveLength(0);
  const allowed=await indexFor({...actor,permissions:["APPROVE"]});
  expect(search(allowed.items,"교대근무자")[0].href).toBe("/basic-info/operating-guide?year=2027&id=b");
});
