export const approvalLinks = {
  inbox: ["통합 결재함", "/approval/inbox"],
  processed: ["내가 처리한 문서", "/approval/documents?scope=processed"],
  mine: ["내 작성문서", "/approval/documents?scope=mine"],
  documents: ["전체 문서함", "/approval/documents"],
  draft: ["새 기안", "/approval/new"],
  small: ["소액지출 등록·보완", "/finance/expenses/small"],
  settings: ["결재 설정", "/basic-info/approval"],
} as const;
