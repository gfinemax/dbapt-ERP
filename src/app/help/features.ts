import { chapterLink, menus, type Result } from "./catalog";
import { helpMenus } from "./navigation";

// One procedure per screen or meaningful tab. Labels come from the menu when available.
type Procedure = [url: string, chapter: number, section: number, first: string, next: string, detailTitle?: string];
export const procedures: Procedure[] = [
  ["/",7,3,"대기 건수에서 처리할 업무를 선택합니다.","즐겨찾기나 Ctrl + K로 업무를 열고 상단 시계 버튼으로 출퇴근 기록을 확인합니다."],
  ["/attendance",6,1,"상단 시계 버튼이나 오늘의 근무에서 출근하기, 외근 출근 또는 퇴근하기를 누릅니다.","월간 근태에서 이전 달·다음 달이나 조회 월로 이동해 공휴일과 기록을 확인하고 간편 입력에서 자동으로 채워진 총 휴게(분)와 정정 사유를 확인한 후 저장하기를 누릅니다."],
  ["/attendance?tab=leave",6,1,"내 휴가에서 시작일, 종료일과 휴가 유형을 고릅니다.","근무일을 기록한 뒤 올해 휴가 기록에서 사용 일수와 잔여 일수를 확인합니다.","내 휴가"],
  ["/attendance?tab=close",6,1,"지난달을 선택하고 누락된 출퇴근을 직접 정정합니다.","본인 확인 및 마감을 누르고 본인 확정 시간을 확인합니다.","내 근태 월 마감"],
  ["/approval",3,1,"문서 유형과 상태로 기안을 찾습니다.","승인된 기안의 집행 내역을 확인합니다.","기안 진행·집행 현황"],
  ["/approval/[id]",3,3,"제목과 기안 내용, 첨부파일을 확인합니다.","현재 결재 단계와 이전 처리 내역을 확인합니다.","기안 상세"],
  ["/approval/authorizations",2,3,"기안에 표시되는 담당자와 로그인 계정을 대조합니다.","결재자와 작성자가 올바른 계정에 연결되는지 확인합니다.","기안 계정 연결"],
  ["/approval/inbox",3,3,"기안, 지출결의, 소액지출 중 확인할 유형을 선택합니다.","원문과 증빙을 검토하고 승인하거나 반려 사유를 남깁니다."],
  ["/approval/documents",3,1,"문서 종류와 상태, 검색어로 범위를 좁힙니다.","문서를 열고 결재 단계와 처리이력을 확인합니다."],
  ["/approval/documents?scope=mine",3,1,"내가 작성한 문서를 상태별로 찾습니다.","반려된 경우 처리이력에서 사유를 확인하고 보완합니다."],
  ["/approval/documents?scope=processed",3,3,"내가 처리한 문서를 기간과 상태로 찾습니다.","처리이력에서 내 결정과 최종 상태를 구분해 확인합니다."],
  ["/approval/new",3,2,"문서 유형과 제목을 선택하고 목적과 금액을 작성합니다.","결재선과 첨부파일을 확인한 뒤 상신합니다."],
  ["/approval/small-expense",3,5,"통합 결재함의 소액지출 확인으로 이동합니다.","사용 목적과 영수증을 대조합니다.","소액지출 확인"],
  ["/basic-info",2,1,"등록 전 이름이나 사업자번호로 검색합니다.","같은 항목이 이미 있는지 확인하고 추가하거나 수정합니다.","기준정보"],
  ["/basic-info/approval",2,3,"문서 유형과 적용일을 먼저 확인합니다.","결재 단계별 담당자와 적용 대상을 검토하고 저장합니다."],
  ["/basic-info/operating-2026",2,2,"인건비 예산안과 총회 의결 결과를 확인합니다.","기존 계정과 전환할 예산항목을 비교하고 검토 대상을 구분합니다.","운영비 예산 및 계정 전환"],
  ["/basic-info/operating-guide",2,5,"예산연도와 사용 목적, 품목 또는 계정명으로 검색합니다.","적용 기준, 증빙과 예산 연결 여부를 확인합니다."],
  ["/basic-info?section=partners",2,1,"상호나 사업자번호로 거래처를 검색합니다.","중복 등록을 피하고 거래처 정보를 확인합니다."],
  ["/basic-info?section=items",2,4,"품목명으로 기존 등록 여부를 확인합니다.","품목과 사용 상태를 확인한 뒤 저장합니다."],
  ["/basic-info?section=bank-accounts",2,4,"은행과 계좌를 구분해 조회합니다.","사용할 계좌와 연동 대상을 대조합니다."],
  ["/basic-info?section=cards",2,4,"카드사와 카드 식별 정보를 대조합니다.","법인카드 사용 여부와 결제 계좌를 확인합니다."],
  ["/basic-info?section=account-subjects",2,2,"이름 또는 코드로 계정을 찾습니다.","사용 구분, 설명과 예산 연결을 검토하고 운영비 매뉴얼에서 확인합니다."],
  ["/finance",4,9,"거래일과 금액, 계정으로 전표를 찾습니다.","원본 거래와 확정 상태를 대조합니다."],
  ["/finance/[id]",4,9,"전표의 계정과 금액을 원본과 비교합니다.","연결된 거래와 정정 내역을 확인합니다.","전표 상세"],
  ["/finance?workspace=cash",4,16,"수납·환급과 지급 업무를 구분합니다.","대상 거래를 선택하고 처리 결과를 확인합니다.","수납·지급"],
  ["/finance?workspace=budget",9,4,"조회할 연도와 예산항목을 확인합니다.","집행액과 결재 중인 금액을 함께 확인합니다.","예산·결산"],
  ["/finance?workspace=receivables",4,9,"발생한 채권과 채무의 거래처를 확인합니다.","기록된 금액과 미결제 잔액을 대조합니다."],
  ["/finance?workspace=tax",4,5,"신고 대상 기간의 세무 자료를 확인합니다.","세금계산서와 증빙의 누락 여부를 점검합니다."],
  ["/finance?workspace=settings",4,14,"데이터 연동과 업무 설정 중 필요한 항목을 찾습니다.","적용 대상과 변경 권한을 확인합니다.","연동·설정"],
  ["/finance/workspace",7,1,"대기 건수와 해결할 항목을 확인합니다.","해당 업무를 열어 원본을 처리하고 잔여 건수를 확인합니다."],
  ["/finance/collections",4,16,"입금일과 금액으로 거래를 찾습니다.","조합원과 납부 회차를 대조한 뒤 수납 결과를 확인합니다."],
  ["/finance/refunds",4,16,"환급 대상 조합원과 기존 납부 내역을 확인합니다.","환급액과 지급 상태를 확인해 중복 지급을 예방합니다."],
  ["/finance/payments",4,7,"승인된 지급 대상의 거래처와 계좌를 대조합니다.","이미 지급된 금액을 확인하고 지급 결과를 기록합니다.","지급 처리"],
  ["/finance/payments?tab=UNPAID",4,7,"지급대기 목록에서 대상과 지급 잔액을 확인합니다.","이체 결과와 기존 출금을 대조한 뒤 지급을 기록합니다."],
  ["/finance/payments?tab=ALL",4,7,"거래처와 기간으로 지급 내역을 찾습니다.","부분지급액과 잔액, 완료 상태를 확인합니다."],
  ["/finance/trust",9,10,"운영비와 사업비 중 집행할 자금을 선택합니다.","요청과 수령, 사용정산 진행 상태를 확인합니다.","신탁 집행"],
  ["/finance/trust?view=operating-funds",9,10,"대상 월과 요청할 운영비 금액을 확인합니다.","실제 수령 내역과 요청액을 대조합니다."],
  ["/finance/trust?view=operating-settlement",9,10,"정산할 월의 운영비 수령액과 사용액을 비교합니다.","연결된 지출과 미정산 잔액을 점검합니다."],
  ["/finance/trust?view=business",9,10,"요청할 사업비와 관련 계약을 확인합니다.","집행요청과 실제 지급 현황을 비교합니다."],
  ["/finance/bank-transactions",4,9,"조회 계좌와 날짜로 거래를 찾습니다.","입출금액과 전표·지출 원본 연결을 대조합니다."],
  ["/finance/bank-transactions/upload",4,9,"은행과 계좌에 맞는 거래 파일을 선택합니다.","등록 전 기간과 중복 여부를 점검합니다."],
  ["/finance/bank-unmatched",4,9,"미매칭 거래의 날짜, 적요, 금액을 확인합니다.","후보 원본과 비교하고 일치하는 거래만 연결합니다."],
  ["/finance/bank-account-links",4,9,"ERP 계좌와 연동 계좌를 대조합니다.","등록된 연결과 사용 상태를 확인합니다."],
  ["/finance/bank-auto-matching",4,9,"연동할 원장과 대상 계좌를 선택합니다.","자동 매칭 결과에서 중복 및 미연결 항목을 확인합니다."],
  ["/finance/expense-resolutions",4,2,"전체 프로젝트에서 지출 연도가 붙은 일반운영·정기총회·임시총회·이사회를 찾습니다. 프로젝트 확인 필요를 선택하면 분류할 문서를 볼 수 있습니다. 2026년 일반운영에는 운영비를, 그 외 프로젝트에는 기본적으로 사업비 부대비용을 적용합니다.","지출 원본과 거래일, 금액, 계정과목에 자동 연결된 예산과 증빙을 확인하고 상신합니다. 결재완료가 표시되면 작성자의 상신 업무가 끝납니다.","지출결의서 작성"],
  ["/finance/expense-resolutions?scope=actionable",4,10,"사업비 부대비용은 외부 배정·사용액 확인 전에도 상신할 수 있습니다. 토지 매입·금융비용 등은 별도 항목 확인이 필요합니다. 예산 귀속 확인은 공식 예산과 귀속월을 보완합니다. 예산 부족이어도 이미 반영된 통장 선출금은 상신 후 최종결재 전까지 조정할 수 있습니다.","전체 프로젝트에서 지출 연도와 프로젝트를 확인하고 초안을 체크한 뒤 N건 상신 검토를 누릅니다. 검색 결과 전체 선택은 같은 필터의 다른 페이지까지 포함합니다. 분류 적용 및 예산 검증을 누르면 정상 건은 저장 후 재검증됩니다. 분류 보류 건은 결의서번호를 눌러 사유를 확인하고 다시 검증합니다. 건수와 금액을 확인한 뒤 N건 상신 실행을 누릅니다."],
  ["/finance/expense-resolutions/bank-draft-manifest",4,11,"통장 선출금 대상 기간과 거래를 확인합니다.","예정표의 금액을 원본과 비교합니다.","지출결의 작성 예정표"],
  ["/finance/expense-entry",9,2,"누가 먼저 지출했는지에 따라 처리 경로를 선택합니다.","영수증과 거래 원본을 확인하고 신청합니다."],
  ["/finance/expense-entry?flow=before",4,2,"지급 전 지출할 목적과 예정 금액을 입력합니다.","예산과 결재선을 검토하고 상신합니다."],
  ["/finance/expense-entry?flow=organization&method=corporate-card",4,13,"법인카드 승인 내역을 영수증과 대조합니다.","사용 목적과 예산을 확인하고 중복 등록을 점검합니다."],
  ["/finance/expense-entry?flow=personal",9,8,"개인 자금으로 결제한 거래와 증빙을 등록합니다.","정산 신청 금액과 환급 상태를 확인합니다."],
  ["/finance/expenses",4,2,"날짜와 사용처로 지출 원본을 찾습니다.","기존 결의서와의 연결 여부를 확인합니다."],
  ["/finance/expenses/small",3,5,"사용 내용과 금액을 입력합니다.","추천된 계정과 증빙을 확인한 뒤 제출합니다."],
  ["/finance/advance-settlements",9,9,"수령한 선지급 건을 선택합니다.","사용액과 증빙을 등록하고 정산 잔액을 확인합니다."],
  ["/finance/quick-expenses",4,13,"결제 수단과 사용 내역을 확인합니다.","사용 목적과 증빙을 확인해 필요한 절차로 전환합니다.","간편지출"],
  ["/finance/quick-expenses?method=corporate-card",4,13,"카드 사용일과 승인 금액을 확인합니다.","영수증을 대조한 뒤 같은 사용 내역을 연결합니다."],
  ["/finance/expense-followup",9,13,"사후검토가 필요한 지출의 사유를 확인합니다.","보완 결과 또는 환수 입금과 잔액을 확인합니다."],
  ["/finance/expense-authorizations",2,3,"지출결의서의 담당자와 계정 연결을 조회합니다.","올바른 결재 계정인지 확인합니다.","지출결의 계정 연결"],
  ["/finance/expense-vouchers",4,9,"확인 필요에서 미확정 사유를 선택합니다. 증빙 미첨부 건은 건당 상한액으로 조회할 수 있습니다.","원본과 계정, 증빙을 보완하고 다시 검증한 뒤 자동확정 또는 확정 가능 여부를 확인합니다.","지출 전표 확인"],
  ["/finance/expense-vouchers/memo",9,13,"대상 전표와 기존 적요를 확인합니다.","수정 사유와 변경할 적요를 기록합니다.","전표 적요 수정"],
  ["/finance/evidence",9,7,"지출별 첨부 여부와 증빙 종류를 확인합니다.","누락된 자료를 보완하고 원본 연결을 확인합니다."],
  ["/finance/vat-review",4,6,"검토할 지출과 증빙을 선택합니다.","공급가액과 부가세 합계를 확인하고 보완합니다."],
  ["/finance/tax-documents",4,5,"발행일과 공급처로 계산서를 조회합니다.","금액과 연결된 지출 및 전표를 확인합니다."],
  ["/finance/reimbursements",9,8,"개인 선지출 신청과 증빙을 확인합니다.","신청 상태와 보완 요청을 확인합니다.","개인 지출 정산"],
  ["/finance/reimbursements?tab=budgets",9,4,"대상 연도와 예산항목을 선택합니다.","집행액과 결재 중인 금액을 함께 확인합니다."],
  ["/finance/reimbursements/report",9,8,"대상 기간의 정산 내역을 확인합니다.","정산 합계와 처리 상태를 점검합니다.","정산 보고서"],
  ["/finance/month-close",4,17,"마감할 월을 선택합니다.","미처리 거래와 정산·증빙 항목을 점검합니다."],
  ["/finance/reports",6,2,"보고서 종류와 기간을 선택합니다.","집계 결과를 원본과 대조합니다."],
  ["/finance/reports?section=performance",6,2,"대상 기간의 사업실적을 조회합니다.","보고 전 항목별 집계액을 확인합니다."],
  ["/finance/reports?section=cash-flow",6,2,"조회 기간의 자금 입출금 내역을 엽니다.","기초·기말 잔액과 기간 중 증감액을 대조합니다."],
  ["/finance/reports?section=budget",6,2,"인건비 예산안의 의결 상태와 상·하반기 월 예산을 확인합니다.","전년 대비 증감을 펼치거나 예산표 내보내기로 월별 편성액을 확인합니다."],
  ["/finance/reports/business-budget",6,2,"집행현황에서 총회 이름을 눌러 계정별 금액과 결의서를 확인합니다.","반영액은 승인액과 예약액의 합입니다. 실출금은 더하지 않습니다. 펼친 프로젝트의 엑셀이나 정산보고서 인쇄를 선택합니다."],
  ["/finance/reports/business-budget?tab=projects",6,2,"미분류 총회비의 원본과 대상 총회를 확인합니다. 관리자는 선택 건수와 금액을 확인한 뒤 선택한 총회에 반영을 누릅니다.","목표예산 설정에서 금액을 저장합니다. 목표 초과는 경고로 표시됩니다.","부대비용 프로젝트별 관리"],
  ["/finance/reports/business-budget?tab=expenses",6,2,"프로젝트와 결재·출금·증빙 상태를 선택하거나 거래처·건명을 검색합니다.","지출결의 조회 권한이 있으면 결의서번호를 눌러 원본과 증빙을 확인합니다.","사업비 지출 상세내역"],
  ["/finance/reports/business-budget?tab=original",6,2,"정기총회에서 가결한 예산과 산출 근거를 확인합니다.","단위와 총액을 확인하고 집행현황에서 부대비용을 대조합니다.","사업비 예산 원본"],
  ["/finance/reports/business-budget?tab=history",6,2,"프로젝트 분류와 목표 변경, 외부 배정·사용 확인 이력과 운영비 보충 내역을 확인합니다.","관리자는 ERP 외 배정·사용액 확인 등록에서 누계와 근거를 입력한 뒤 확인액 저장을 누릅니다.","사업비 배정·조정 이력"],
  ["/finance/expense-settings",9,17,"지출 처리 기준의 적용 범위를 확인합니다.","변경 전 기존 설정과 승인 근거를 확인합니다."],
  ["/finance/workflow-settings",9,10,"신탁 집행 대상과 적용 기준을 확인합니다.","변경한 기준의 적용 범위를 점검합니다."],
  ["/finance/readiness",4,14,"담당 역할, 계정과 예산 준비 상태를 확인합니다.","미완료 항목의 원본 화면에서 보완합니다."],
  ["/finance/performance",8,8,"느린 업무와 조회 시간을 비교합니다.","같은 작업을 다시 실행해 개선 여부를 확인합니다."],
  ["/finance/data-cleanup",4,15,"정리할 기존 자료와 연결 내역을 확인합니다.","변경 대상을 검토하고 처리 결과를 대조합니다."],
  ["/hr-payroll",6,1,"조회 연도와 월별 급여 지급 상태를 확인합니다.","미지급 내역과 출금 대조 대상에서 원본을 확인합니다."],
  ["/hr-payroll?section=employees",6,1,"임직원 이름과 통장 별칭을 확인합니다.","급여 기준이 바뀌면 적용 시작월과 예산 세목, 결정 근거를 저장합니다."],
  ["/hr-payroll?section=payroll-entry",6,1,"임직원과 귀속월을 선택하고 세전 월급과 계산 기준을 확인합니다.","예상 세후 실수령액을 실제 공제액과 대조한 뒤 개인별 또는 월 급여 일괄 등록으로 저장합니다."],
  ["/hr-payroll?section=bonus",6,1,"조회 연도와 상여금 회차, 귀속월을 고르고 미등록자를 선택합니다.","지급률 또는 개인별 세전 상여금과 공제액을 확인하고 등록한 뒤 상여금 대장에서 지급 상태를 확인합니다."],
  ["/hr-payroll?section=payroll-ledger",6,1,"미지급·이월 또는 지급 항목을 선택합니다.","출금과 결의서 상태를 확인하고 명세서를 출력합니다."],
  ["/hr-payroll?section=settlement",6,1,"월별 급여와 4대보험 고지액을 입력하고 본인·조합 부담금을 확인합니다.","일치하는 출금을 연결하고 다른 관리자가 검토한 뒤 결의서와 예수금 내역을 확인합니다."],
  ["/hr-payroll?section=matching",6,1,"출금의 수취인과 귀속월별 배분액을 대조하고 급여대장에 연결합니다.","독립 검토 후 가능한 건만 결의서 초안에 반영합니다."],
  ["/members",5,1,"이름이나 관리번호로 조합원을 검색합니다.","동명이인을 구분한 뒤 상세 내역을 확인합니다."],
  ["/members/[id]",5,1,"선택한 조합원의 기본 정보를 확인합니다.","납부·변동 내역을 원본과 대조합니다.","조합원 상세"],
  ["/help",1,3,"업무 이름이나 평소 쓰는 표현으로 검색합니다.","바로가기 또는 관련 절차를 엽니다.","도움말"],
  ["/help?view=find",1,3,"업무나 메뉴 이름을 입력합니다.","별표가 있는 화면은 즐겨찾기에 추가할 수 있습니다."],
  ["/help?view=manual",1,3,"기능이나 설명서 목차를 선택합니다.","필요한 절차를 읽거나 전체 설명서를 인쇄합니다."],
  ["/help?view=policy",1,3,"예산과 증빙 등 확인할 기준을 선택합니다.","실제 적용 연도와 승인된 기준을 대조합니다."],
  ["/help?view=faq",8,1,"현재 증상과 관련된 질문을 찾습니다.","해결되지 않으면 오류와 재현 순서를 기록합니다."],
  ["/help?view=terms",7,2,"낯선 업무 용어를 찾습니다.","현재 문서의 상태와 비교합니다."],
  ["/help?view=updates",1,3,"새로운 기능과 변경된 사용법을 확인합니다.","읽은 항목을 확인 처리하면 내 NEW 표시가 사라집니다."],
  ["/help?view=manage",1,3,"도움말 연결과 검토 대상, 사용자 의견을 확인합니다.","FAQ와 업무 기준은 내용을 검토하고 게시합니다."],
];

export const redirects = new Map([
  ["/finance/approval-inbox","/approval/inbox"], ["/finance/exp","/finance/expense-resolutions"],
  ["/finance/payment-completed","/finance/payments?tab=ALL"], ["/finance/payment-waiting","/finance/payments?tab=UNPAID"],
]);

export function definitions(menu: Result[]) {
  const labels = new Map(menu.map(m=>[m.href,m.title]));
  for (const item of helpMenus(true,true)) labels.set(item.href,item.label);
  return procedures.map(([href,chapter,section,first,next,fallback])=>({
    href, title:labels.get(href) ?? fallback ?? "", chapter, section,
    link:chapterLink(chapter,section), steps:[first,next],
  }));
}
export const features = definitions(menus(["ADMIN"]));
export type Feature = typeof features[number];

export function screenFeature(pathname:string, query:string, context?:string) {
  if (context==="expense") return features.find(f=>f.href==="/finance/expense-resolutions")!;
  if (context==="blocked") return features.find(f=>f.href==="/finance/expense-resolutions?scope=actionable")!;
  const path=pathname.replace(/\/$/,"") || "/";
  const alias=redirects.get(path);
  if(alias) return features.find(f=>f.href===alias)!;
  const params=new URLSearchParams(query);
  const exact=features.filter(f=>f.href.split("?")[0]===path);
  for (const f of exact) {
    const filter=f.href.split("?")[1];
    if (filter && [...new URLSearchParams(filter)].every(([key,value])=>params.get(key)===value)) return f;
  }
  return exact.find(f=>f.href===path) ?? features.find(f=>f.href===path.replace(/\/[^/]+$/,"/[id]")) ?? features[0];
}
