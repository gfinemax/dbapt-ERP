import { approvalLinks } from "@/components/approval-links";
import { financeWorkspaceMenus } from "@/features/finance/finance-navigation";
import { quickMenuEntries } from "@/features/finance/erp-quick-menu-catalog";
import { canManageAccounting, type ReimbursementPermission } from "@/features/finance/reimbursement-domain";
import { guidePath } from "./navigation";

export type Result = { title: string; href: string; group: string; keywords?: string; path?: string };
export const chapters = [
  "01-quick-start", "02-basic-info", "03-approval", "04-finance", "05-members",
  "06-hr-reports", "07-roles-status", "08-troubleshooting", "09-expense-policy",
];
export const chapterLink = (number: number, section?: number) =>
  "/help?chapter=" + chapters[number-1] + (section ? "#" + chapters[number-1] + "-" + section : "");

export const policyLinks = [["처리 경로 선택",2],["예산 집행 기준",4],["증빙자료 관리",7],["취소·환불·정정",13],["제출·승인 체크리스트",16]] as const;

export const terms = [
  ["기안", "업무를 시작하기 전에 목적과 계획을 문서로 작성해 결재를 요청하는 절차입니다."],
  ["상신", "작성한 문서를 결재선의 다음 담당자에게 보내는 작업입니다. 저장만 한 초안은 결재함에 나타나지 않습니다."],
  ["전결", "정해진 업무 범위에서 위임받은 담당자가 최종 결정하는 방식입니다. 실제 문서의 결재선을 확인하세요."],
  ["사후결의", "이미 지출된 금액의 업무 목적과 증빙을 검토하는 절차입니다. 기존 출금을 연결하고 중복 지급에 주의하세요."],
  ["전표", "거래를 계정별로 기록하는 회계 문서입니다. 결재 상태와 전표 확정 상태를 각각 확인하세요."],
  ["전표초안", "최종결재 후 생성된 전표가 아직 확정되지 않은 상태입니다. 작성자는 다시 상신할 필요가 없습니다. 회계 담당자가 지출결의 전표 검증에서 사유를 확인합니다."],
  ["대사", "통장·카드 원본 거래와 등록된 거래를 비교하여 중복이나 누락을 확인하는 작업입니다."],
  ["예산 귀속", "지출을 반영할 예산의 연도, 기간과 항목을 뜻합니다. 작성일과 실제 거래일을 구분하세요."],
  ["증빙", "지출 사실과 사용 목적을 확인할 영수증, 청구서 등의 자료입니다."],
  ["반려", "결재자가 사유를 남겨 작성자에게 돌려보낸 상태입니다. 처리이력에서 사유를 확인하세요."],
  ["환수", "이미 지급된 금액을 돌려받는 절차입니다. 회수할 금액과 실제 입금 내역을 대조하세요."],
];

export const aliases: Record<string, string> = {
  "전체 거래내역": "통장내역 통장거래 은행거래 입출금 거래대사",
  "조합 지급대기": "돈보낼때 돈보내기 이체 송금 지급처리",
  "증빙자료 관리": "영수증 증빙보완 첨부파일",
  "통합 결재함": "결재할것 승인할것 승인대기 반려하기 일괄승인",
  "새 기안": "기안올리기 기안작성 새문서",
  "지출 등록·신청": "카드사용 법인카드 지출결의서작성 비용청구",
  "지출결의서 관리": "지출결의 상신 일괄상신 사후결의 재상신 결의서인쇄 결재진행 결재완료 결재상태",
  "지출결의 전표 검증": "전표초안 증빙미첨부 미확정사유 계정확인필요 부가세검토필요 전표자동확정",
  "사업비 예산": "사업비 부대비용 정기총회 임시총회 총회비 프로젝트별 집행현황 목표예산 정산보고서 미분류 일괄분류 외부 배정 조정이력",
  "인건비 현황": "인사급여 인건비관리 급여현황 월별지급",
  "급여대장": "미지급급여 급여명세서 퇴직금 지급 이월",
  "상여금 관리": "상여금관리 연 4회 보너스 지급률 지급 회차 세전 상여금 일괄 등록",
  "급여 계산": "세전 세후 실수령액 자동계산 비과세 가족수 원천징수 공제액 4대보험료",
  "내 근태": "출근 퇴근 출퇴근 기록 시계 버튼 간편 입력 직접 입력 근무시간 정정 직접 정정 정정 사유 자동 입력 총 휴게 휴게시간 자동 계산 누락 퇴근 후 나가기 월간 근태 이전 달 다음 달 조회 월 근태관리 외근 출장 유연근무 시차 출근 휴게 휴가 연차 반차 월 마감 공휴일 달력 대체공휴일 명절 설날 추석 선거일",
  "4대보험 정산": "국민연금 건강보험 장기요양 산재보험 고용보험 고지서 본인부담 조합부담 세전 실수령액 예수금 지급수수료 원천징수",
  "출금 대조": "급여귀속 분할지급 급여출금대조 급여정산",
  "운영비 예산": "인건비 예산안 급여 사무장 사무직원 상여금 보험료 퇴직예치금 월별 편성액",
  "예산집행 현황": "예산잔액 예산얼마나남았지 남은예산 가용예산",
  "수입·지출 전표관리": "전표수정 전표확정 잘못결재 전표취소 정정",
  "운영비 사용 매뉴얼": "커피쿠폰 기프티콘 운영비사용목적 계정선택",
};
export const canReadExpenses = (p: ReimbursementPermission[]) =>
  canManageAccounting(p) || p.some(v => ["APPROVE","PAY","EXPENSE_EDIT"].includes(v));

export function menus(p: ReimbursementPermission[]) {
  const admin = p.includes("ADMIN");
  const read = canReadExpenses(p);
  const general = admin || p.includes("APPROVE") || p.includes("PAY");
  const accounting = canManageAccounting(p);
  const items: Result[] = [];
  function add(title: string, href: string, path: string, group = "메뉴 바로가기") {
    const existing = items.find(m => m.href === href);
    if (existing) {
      existing.keywords += " " + title + " " + (aliases[title] ?? "");
      return;
    }
    items.push({ title, href, group, path, keywords: aliases[title] ?? "" });
  }
  add("대시보드","/","홈");
  add(...approvalLinks.inbox,"기안·결재");
  add(...approvalLinks.mine,"기안·결재");
  add(...approvalLinks.processed,"기안·결재");
  add(...approvalLinks.documents,"기안·결재");
  if (general) {
    add(...approvalLinks.draft,"기안·결재 › 새 문서");
  }
  add(...approvalLinks.small,"기안·결재 › 새 문서");
  if (admin) add(...approvalLinks.settings,"기안·결재");
  add("조합원 관리","/members","조합원");
  if (read) {
    add("운영비 사용 매뉴얼",guidePath,"도움말 › 업무 기준","업무 처리기준");
    add("사후검토·환수","/finance/expense-followup","회계·자금");
  }
  if (accounting) add("지출결의 전표 검증","/finance/expense-vouchers","회계·자금 › 지출결의서 관리 › 더보기");
  for (const workspace of financeWorkspaceMenus) {
    for (const {label,href,group} of workspace.items) {
      if (href === "/approval/inbox") continue;
      const allowed = admin || href === "/attendance" || (workspace.label === "연동·설정" ? read && group === "데이터 연동"
        : workspace.section === "관리" || workspace.label === "인사·급여" ? false
        : href === "/finance/expense-entry" ? true
        : href.startsWith("/finance/payments") ? accounting || p.includes("PAY")
        : workspace.label === "거래·대사" || workspace.label === "지출결의" || href === "/finance/evidence" ? read
        : href.endsWith("tab=budgets") ? read || p.includes("CLOSE")
        : href === "/finance/reports?section=budget" ? accounting || p.some(role=>["APPROVE","SENIOR","CLOSE","PAY"].includes(role))
        : href === "/finance/reports/business-budget" ? p.some(role=>["APPROVE","SENIOR","CLOSE","PAY"].includes(role))
        : href === "/finance/month-close" ? p.includes("CLOSE")
        : accounting);
      if (allowed) add(label,href,"회계·자금 › " + workspace.label);
    }
  }
  for (const entry of quickMenuEntries) {
    if (!("href" in entry)) continue;
    if (items.some(m=>m.href===entry.href) || (read && ["cards","resolution","corporate-use","personal-refund"].includes(entry.id)))
      add(entry.label,entry.href,"즐겨찾기");
  }
  return items;
}

export const normalize = (value: string) => value.toLowerCase().replace(/[\s·\/,?<>.-]/g,"");
export function search(items: Result[], query: string) {
  const q = normalize(query);
  if (!q) return items.filter(item=>item.group==="메뉴 바로가기");
  const words = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return items.map(item => {
    const name = normalize(item.title);
    const other = normalize(item.keywords ?? "");
    const text = name + other + normalize(item.path ?? "");
    const score = name === q ? 5 : name.includes(q) ? 4 : other.includes(q) ? 3 :
      words.length && words.every(w => text.includes(w)) ? 1 : 0;
    return { item, score };
  }).filter(r=>r.score).sort((a,b)=>b.score-a.score).map(r=>r.item);
}

export function recommendations(p: ReimbursementPermission[]) {
  const links: [string,string][] = [];
  if (p.includes("EXPENSE_EDIT") || canManageAccounting(p))
    links.push(["지출결의서 작성·검토",chapterLink(4,2)],["통장 선출금 초안 일괄 상신",chapterLink(4,10)]);
  if (p.includes("APPROVE") || p.includes("SENIOR") || p.includes("ADMIN"))
    links.push(["결재와 반려 처리",chapterLink(3,3)],["승인 전 점검",chapterLink(9,16)]);
  if (p.includes("PAY") || canManageAccounting(p))
    links.push(["실제 지급",chapterLink(4,7)],["전표·은행거래 대사",chapterLink(4,9)]);
  if (p.includes("CLOSE")) links.push(["월 마감 점검",chapterLink(4,17)]);
  if (p.includes("ADMIN")) links.push(["결재·예산 설정",chapterLink(2,3)]);
  if (!links.length) links.push(["10분 빠른 시작",chapterLink(1,5)],["소액지출 등록과 확인",chapterLink(3,5)]);
  return links;
}
