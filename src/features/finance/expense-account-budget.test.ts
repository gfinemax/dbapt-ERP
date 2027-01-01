import { expect, it } from "vitest";
import { accountBudget, changeAllocationAccount, profilesForPeriod } from "./expense-account-budget";
import { budgetProfilePeriodKey } from "./budget-profile-lookup";
import { createEditFormState } from "./expense-resolution-form";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";

const period = "2026-11";
const budgetItem = "일반운영비>지급임차료";
const row = { id: "row", accountTitle: "통신비", budgetItem: "제세공과금>통신비", amount: "47000", description: "사무실" };
const doc = expenseResolutionFixture({accountAllocations:[row, {...row, id:"other"}], budgetItem:row.budgetItem, expenseDetailId:"old"});
const form = {...createEditFormState(doc), budgetPeriod:period};
const profile = { ...doc.budgetSnapshot, budgetId:"rent", budgetPeriod:period, mappingStatus:"CONFIRMED" as const };
const profiles = {
  [budgetItem]:{ ...profile, budgetPeriod:"2027-01", budgetId:"next" },
  [budgetProfilePeriodKey(budgetItem,period)]:profile,
};
const detail = { fiscalYear:2026, id:"detail", name:"사무실 임대료", budgetItem, budgetId:"rent",
  groupName:"일반운영비", code:"GENERAL-RENT", status:"CONFIRMED" as const, quickExpenseEligible:false };
const link = { accountTitle:"임대료", budgetId:"rent" };
const options = { expenseDetails:[detail], accountBudgetLinks:[link] };

it("uses the explicit account link even if the label differs, scoped to the selected month",()=>{
  expect(profilesForPeriod(profiles,period)[budgetItem]).toEqual(profile);
  const changed = changeAllocationAccount(form,0,"임대료",options,profiles);
  expect(changed).toMatchObject({budgetItem,expenseDetailId:"detail",operationExpenseDetail:detail.name,
    accountAllocations:[{...row,accountTitle:"임대료",budgetItem},form.accountAllocations[1]]});
  expect(changeAllocationAccount(form,1,"임대료",options,profiles)).toMatchObject({
    budgetItem:row.budgetItem,expenseDetailId:"old",accountAllocations:[row,{...row,id:"other",accountTitle:"임대료",budgetItem}]});
  expect(accountBudget("임대료","2027-01",options,profiles)).toBeUndefined();
});

it("connects one budget with several details without inventing the purpose",()=>{
  const multiple={...options,expenseDetails:[detail,{...detail,id:"another",name:"창고 임대료"}]};
  expect(changeAllocationAccount(form,0,"임대료",multiple,profiles)).toMatchObject({budgetItem,expenseDetailId:""});
  expect(accountBudget("임대료",period,multiple)).toMatchObject({budgetId:"rent",detail:undefined});
});

it("clears stale choices when ambiguous, missing or pending a policy review",()=>{
  const ambiguous={...options,accountBudgetLinks:[link,{...link,budgetId:"other"}]};
  const two={...profiles,기타:{...profile,budgetId:"other"}};
  expect(changeAllocationAccount(form,0,"임대료",ambiguous,two)).toMatchObject({budgetItem:"",expenseDetailId:""});
  expect(accountBudget("임대료",period,options,{[budgetItem]:{...profile,mappingStatus:"POLICY_REVIEW"}})).toBeUndefined();
  expect(accountBudget("임대",period,options,profiles)).toBeUndefined();
  expect(changeAllocationAccount(form,0,"",options,profiles)).toMatchObject({budgetItem:"",operationExpenseDetail:""});
});
