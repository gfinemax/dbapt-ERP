import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { helpMenus } from "@/app/help/navigation";
import { financeWorkspaceMenus } from "@/features/finance/finance-navigation";
import { Manual } from "./manual";
import { catalog, fieldKeys } from "./catalog";
import { manualEntries, matches, parseEdit } from "./model";

vi.mock("./actions", () => ({ saveGuide: vi.fn() }));

const budgets = Object.keys(catalog).map(title => ({
  id: title, budget_item: title, fiscal_year: 2026, calculation_basis: "편성 근거",
  mapping_status: title === "기타운영비" ? "POLICY_REVIEW" : "CONFIRMED",
}));
const rows = manualEntries(budgets, [{ budget_id: "복리후생비", name: "식대·간식비" }],
  [{ budget_id: "일반운영비>지급임차료", account_subject_id: "a" }], [{ id: "a", name: "임대료" }], []);

describe("운영비 사용 매뉴얼", () => {
  it("covers each operating budget with complete writing guidance and a navigation route", () => {
    expect(rows).toHaveLength(22);
    expect(rows.every(row => fieldKeys.every(key => row.initial[key].trim().length > 0))).toBe(true);
    expect(financeWorkspaceMenus.find(m => m.label === "기준정보")?.items.map(item=>item.href)).not.toContain("/basic-info/operating-guide");
    expect(helpMenus(true,false)).toContainEqual({
      label: "운영비 사용 매뉴얼", href: "/basic-info/operating-guide",
    });
    expect(rows.filter(row => matches(row, "커피 쿠폰")).map(row => row.title)).toEqual(["복리후생비", "업무추진비", "기타운영비"]);
    expect(rows.find(r => matches(r, "sms"))?.title).toBe("제세공과금>통신비");
    expect(rows.find(r => matches(r, "임대료"))?.accounts).toEqual(["임대료"]);
    expect(rows.find(r => matches(r, "식대 간식비"))?.title).toBe("복리후생비");
  });

  it("opens the budget supplied by the form, signals missing years and lets readers compare without editing", () => {
    render(<Manual entries={rows} years={[2026]} year={2026} initialItem="제세공과금 > 통신비" requested="2027" canEdit={false}/>);
    expect(screen.getByRole("alert")).toHaveTextContent("2026년 기준");
    const menu = within(screen.getByRole("navigation", { name: "운영비 예산항목" }));
    expect(menu.getByRole("button", { name: /통신비/ })).toHaveAttribute("aria-current","true");
    fireEvent.change(screen.getByLabelText("계정·지출 목적 검색"), { target: { value: "커피쿠폰" } });
    expect(menu.getAllByRole("button")).toHaveLength(3);
    fireEvent.click(menu.getByRole("button", { name: /기타운영비/ }));
    expect(screen.getByText(/예산 기준 검토 중/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "설명 수정" })).toBeNull();
  });

  it("loads the latest revision, preserves the template and requires an edit reason", () => {
    const revised = manualEntries([budgets[0]], [], [], [], [1, 2].map(revision => ({
      ...rows[0].initial, revision, budget_id: budgets[0].id, purpose: "복지 대상 " + revision, reason: "정리", author_name: "관리자", created_at: "2026-03-01",
    })));
    render(<Manual entries={revised} years={[2026]} year={2026} canEdit/>);
    fireEvent.click(screen.getByRole("button", { name: "설명 수정" }));
    expect(screen.getByLabelText("사용 목적")).toHaveValue("복지 대상 2");
    const save = screen.getByRole("button", { name: "설명 저장" });
    const form = save.closest("form")!;
    expect(parseEdit(new FormData(form))).toBeNull();
    fireEvent.change(screen.getByLabelText("변경 사유"), { target: { value: "  적용 대상 명시  " } });
    expect(parseEdit(new FormData(form))).toMatchObject({ reason: "적용 대상 명시", revision: 2 });
    expect(save).toBeEnabled();
  });
});
