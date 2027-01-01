import { expect, it } from "vitest";
import { features, definitions, screenFeature } from "./features";
import { menus, policyLinks } from "./catalog";
import coverage from "./coverage.json";

it("connects every menu to one guide and uses current menu labels", () => {
  const menu=menus(["ADMIN"]);
  for (const {href} of menu) expect(features.filter(row=>row.href===href)).toHaveLength(1);
  expect(new Set(features.map(row=>row.href)).size).toBe(features.length);
  expect(Object.keys(coverage.features).sort()).toEqual(features.map(row=>row.href).sort());
  const renamed=menu.map(m=>m.href==="/members"?{...m,title:"조합원 명부"}:m);
  expect(definitions(renamed).find(f=>f.href==="/members")?.title).toBe("조합원 명부");
});

it("handles tabs, old links, nested documents and dialog-specific help", () => {
  const waiting=screenFeature("/finance/payments/","?page=2&tab=UNPAID");
  expect(waiting.href).toBe("/finance/payments?tab=UNPAID");
  expect(screenFeature("/finance/payment-waiting","")).toBe(waiting);
  expect(screenFeature("/finance/payment-completed","").steps).not.toEqual(waiting.steps);
  expect(screenFeature("/members/42","").href).toBe("/members/[id]");
  expect(screenFeature("/approval/new","").href).toBe("/approval/new");
  expect(screenFeature("/","", "blocked").href).toContain("scope=actionable");
  expect(policyLinks).toContainEqual(["취소·환불·정정",13]);
});
