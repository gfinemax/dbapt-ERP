export const guidePath = "/basic-info/operating-guide";
export const helpItems = [
  { label: "도움말 홈", href: "/help" },
  { label: "메뉴·기능 찾기", href: "/help?view=find" },
  { label: "프로그램 사용법", href: "/help?view=manual", group: "사용 안내" },
  { label: "업무 처리기준", href: "/help?view=policy", group: "업무 기준" },
  { label: "운영비 사용 매뉴얼", href: guidePath },
  { label: "자주 묻는 질문", href: "/help?view=faq", group: "문제 해결" },
  { label: "용어사전", href: "/help?view=terms" },
  { label: "업데이트 내역", href: "/help?view=updates" },
];

export function helpMenus(operating: boolean, admin: boolean) {
  const items = helpItems.filter(item => operating || item.href !== guidePath);
  if (admin) items.push({ label: "도움말 관리", href: "/help?view=manage", group: "관리" });
  return items;
}
