# Expense workspace design QA

- Target: the supplied expense-management screenshot and the requested unified source-list interaction.
- Verified surface: production `/finance/expenses`, desktop viewport, signed-in staff account.
- Initial state: passed. The source list uses the full content width and no empty detail placeholder is rendered.
- Selected state: passed. Selecting a source adds `source_kind` and `source_id` to the URL, marks the row selected, and opens the detail panel on the right.
- Close state: passed. `목록으로` removes the detail query and restores the full-width list.
- Source navigation: passed. `소액지출` is a first-class filter beside resolution, quick expense, and personal reimbursement; the separate small-expense history link is removed.
- Responsive/layout regression: passed. The existing selected-detail split layout and header-safe sticky offsets remain intact.
- P0/P1/P2 issues: none found.

final result: passed

## Expense detail A4 print preview

- Source visual truth: the existing expense floating-inspector target at `C:\Users\finemax\.codex\generated_images\01a0b6b2-1b1c-78f1-8037-ba25ab843b69\exec-56c9e3e4-6938-4235-9c74-6819cdbfad9a.png` and the established A4 document styling in the product.
- Implementation screenshot: direct CUA production capture of `https://dbapt-erp.vercel.app/finance/expenses?sort=CREATED_DESC&source_kind=QUICK&source_id=075f1e4f-f81c-4c98-b48b-41185cea09fd`; the CUA capture was inspected in-session and does not expose a local filesystem path.
- Viewport and density: Chrome desktop, 2190 x 1509 screenshot pixels at the browser's current desktop density.
- State: a selected quick-expense floating inspector with the new `인쇄` action, followed by the `간편지출 기록서 출력 미리보기` overlay.
- Full-view comparison: passed. The new action fits the existing compact inspector toolbar, the underlying list remains visible, and the print preview uses the established centered A4 hierarchy without clipping.
- Focused-region comparison: passed. The A4 sheet clearly separates title/status, basic expense fields, written content, processing/evidence state, and archival footer; the source-screen action remains distinct from browser printing.
- Typography: passed. The preview reuses the product's print font stack, strong document title, compact field labels, and tabular amount hierarchy.
- Spacing/layout rhythm: passed. The 210mm preview fits within the modal, keeps consistent section gaps and rules, and leaves actions outside the printable sheet.
- Colors/tokens: passed. White paper, slate rules, cloud background, and dark primary print action match the existing finance print surfaces.
- Image/asset fidelity: passed. No custom imagery was required; the printer and close affordances use the existing icon library.
- Copy/content: passed. `조회·보관용 원본 확인서` is explicitly distinguished from the formal expense-resolution output, while quick, small, and personal records route back to their source screens.
- Interactions tested in production: open preview, preserve the expense list and selected inspector, close preview, and retain the inspector after close.
- Console review: passed. No application-origin errors were observed; warnings were limited to an unrelated Chrome extension content script.
- Automated verification: focused component suite 30/30, including source-specific preview titles/routes and browser-print invocation; ESLint and production build passed.
- Comparison history: first implementation review found no P0/P1/P2 visual issue, so no corrective visual iteration was required.
- P0/P1/P2 findings: none.

final result: passed

## Reimbursement detail content and evidence preview

- Source visual truth: the user-provided personal-reimbursement detail screenshot in the implementation conversation, showing the hidden `사용내용` problem and the duplicated native PDF thumbnail/page presentation.
- Implementation target: production `/finance/reimbursements`, desktop Chrome, reimbursement detail modal for a submitted request with PDF evidence.
- Automated state coverage: passed. Component tests verify the prominent full-width `사용내용` block, the review warning for generic OCR copy, edit-mode terminology, a single rendered evidence image, loading/error/retry states, image evidence, and multi-page previous/next navigation.
- Document rendering contract: passed. PDF evidence is fetched from the authenticated same-origin route, converted to page images, and displayed one page at a time; one-page documents do not render a pager.
- Security and privacy: passed. The evidence route authenticates before proxying, accepts only PDF/image content, keeps the signed storage URL server-side, and responds with private no-store and nosniff headers.
- Responsive/layout contract: passed by component and build verification. The modal keeps the existing stacked small-screen and split large-screen layout, and the evidence panel has a minimum viewing height without adding a second document representation.
- Full-view and focused live comparison: pending. The production deployment is Ready, but the reimbursement login session expired immediately after reload, before the submitted request detail could be reopened.
- Console review: pending with the authenticated live comparison.
- P0/P1/P2 implementation issues: none found in focused tests, full tests, type checking, lint, or production build.

final result: authenticated visual verification pending

## Reimbursement receipt-first OCR

- Source visual truth: the user-provided `대납·선지급 정산` screenshot in the implementation conversation.
- Verified surface: production `/finance/reimbursements`, desktop Chrome viewport, signed-in staff account.
- Default state: passed. Expanding `개인 지출 정산 신청` starts with `영수증으로 새 정산` selected and places the evidence file control before editable expense fields.
- Hierarchy and copy: passed. `1. 정산 시작 방법` and `2. 자동입력 결과 확인·보완` make the sequence explicit without adding a separate wizard page.
- Manual path: passed. Selecting `직접 입력` hides the receipt control while preserving the editable form.
- Existing-source path: passed by automated component coverage. The option is disabled when no linkable source exists and reuses source values and evidence when available.
- Accessibility: passed. The mode controls expose pressed/disabled state, form controls have accessible labels, and OCR progress/result messaging uses a live status region.
- Visual review: passed. The receipt-first panel follows the existing card, spacing, border, and blue action hierarchy; no horizontal clipping or header/sidebar overlap was observed.
- Console review: passed. No application-origin error was observed; warnings were limited to an unrelated browser extension content script.
- Budget recommendation: passed. The receipt-first copy now includes budget-item assistance, the existing budget select remains in the same position, and automated coverage verifies available-budget matching, unknown-budget fallback, and protection of a user's manual selection.
- P0/P1/P2 issues: none found.

final result: passed

## Expense floating inspector

- Source visual: `C:\Users\finemax\.codex\generated_images\01a0b6b2-1b1c-78f1-8037-ba25ab843b69\exec-56c9e3e4-6938-4235-9c74-6819cdbfad9a.png`
- Implementation: `C:\workspace\antigravity\dbapt-erp\src\features\finance\expense-workspace-page.tsx` and `C:\workspace\antigravity\dbapt-erp\src\features\finance\expense-workspace.module.css`
- Browser target: `http://localhost:3010/design-qa` with representative personal reimbursement and quick-expense records
- Viewports reviewed: desktop 1440 x 1440 in Chrome; responsive full-screen behavior defined below 900px and covered by the production build
- Side-by-side comparison: `C:\workspace\antigravity\dbapt-erp\design-comparison.jpg`

## Comparison evidence

- Preserved the selected visual's balanced information/evidence split, compact status header, tab treatment, and single evidence surface.
- Intentionally removed the blocking overlay so the expense list remains readable and operable behind the inspector.
- Added a restrained shadow and blue focus edge to separate the inspector without dimming the working context.
- The inspector stays within the viewport, supports left/center/right placement, and exposes a native corner resize affordance.
- Narrow desktop headers wrap without overlapping. Below 900px the inspector becomes a non-resizable full-screen detail view.

## Interactions tested

- Opening with an existing selected record.
- Switching the selected expense while keeping one detail window (component test).
- Left docking while the expense list remains visible (Chrome).
- Right/default placement and reset controls (component test and Chrome accessibility tree).
- Close, Escape, previous/next navigation, URL synchronization, and focus return (component test).
- Position and size persistence through local storage (implementation review; placement state covered by the component test).

## Verification

- Focused component suite: 28 passed.
- TypeScript: passed with `npx tsc --noEmit`.
- ESLint: passed for changed TSX and test files.
- Production build: passed.
- Browser console: no application errors. Only unrelated Chrome extension listener warnings and normal Next.js development logs were present.
- Visual issues rated P0/P1/P2: none remaining.

final result: passed

## Bank transaction list redesign

- Source visual truth: the user-provided bank transaction list screenshot in the current conversation; no local attachment path was exposed.
- Implementation target: `src/features/finance/bank-transaction-list-page.tsx`.
- Viewport: source screenshot 1219 x 846 px; implementation viewport and density normalization unavailable.
- State: redesigned bank transaction list with a compact page header, one primary action, status summary tabs, search/account/date filters, applied-filter chips, a six-column transaction table, and pagination above and below the list.
- Full-view comparison: blocked because the Codex in-app browser host and native browser connection were unavailable.
- Focused-region comparison: blocked. Server-rendered HTML and DOM tests confirm the compact 24px title hierarchy, single upload action, status tabs, functional filters, six centered column headings, signed amount column, shortened account label, 52px rows, sticky table header contract, and top/bottom pagination, but no browser screenshot could be captured.
- Typography: source-level pass. The title is reduced to `text-2xl`, supporting copy is `text-sm`, and table metadata uses the existing finance type scale.
- Spacing/layout rhythm: source-level pass. Header, toolbar, status tabs, rows, badges, and pagination use the compact finance list primitives in `finance-list-layout.tsx`.
- Colors/tokens: source-level pass. Existing ERP semantic tokens are reused for active tabs, statuses, surfaces, borders, and amount emphasis.
- Image/asset fidelity: not applicable; the target contains no image assets and the implementation introduces none.
- Copy/content: source-level pass. The long instructional paragraph is replaced by one concise sentence, and secondary setup/review actions remain available in the finance sidebar instead of competing with the upload action.
- Comparison history: iteration 1 centered headers and reduced table spacing; iteration 2 completed the approved redesign with real search/date/account filtering, status counts, amount-column consolidation, account abbreviation, sticky list structures, and reusable finance list components.
- P0/P1/P2 source-level findings: none in the requested scope.
- Verification: the development route returned HTTP 200 and contained the redesigned content; focused component/navigation/repository tests passed 25/25; ESLint for changed files and diff checks passed. Repository-wide TypeScript remains blocked by two unrelated implicit-any errors in `src/features/basic-info/business-partner-page.test.tsx:275`.

final result: blocked

## External recognition desktop density refinement

**Source visual truth**

- User-provided ERP screenshot and focused top-menu crop in the conversation.
- Target: desktop content area with the report/decision history treated as the fourth peer-level workflow menu.

**Implementation evidence**

- Route used for review: temporary local QA route rendering `CollectionLedgerPage` with representative data; removed after review.
- Browser: native Chrome at the user's current desktop window and 110% browser zoom.
- Evidence: full-page and focused in-session captures inspected through computer use; the capture surface did not expose a reusable local file path.

**Findings and fixes**

- [P1 fixed] The four workflow menus wrapped into a 2 x 2 grid at the actual content width. The desktop breakpoint now keeps all four menus on one row and reduces tab height, icon size, and horizontal padding.
- [P1 fixed] The filter reset label wrapped vertically in a narrow automatic column. It is now a compact icon button with an accessible label and tooltip.
- [P2 fixed] Header, sync card, section shell, filter area, and summary cards used more vertical space than the reference. Their padding and inter-section rhythm were reduced while retaining readable grouping.
- [P2 fixed] Ledger cells were overly loose for the available viewport. The table minimum width and cell padding were tuned to show denser rows without removing audit details.

**Primary interactions checked**

- Switched from `전체 관리대장` to `보고·의결 이력`; the fourth item remains a peer-level selected tab and updates the workspace heading.
- Entered `김초연` in search; summary values and ledger results narrowed immediately, and the reset control enabled.
- Focused component suite: 13/13 passed.
- ESLint for the modified component and test: passed.
- No Next.js runtime error overlay or accessibility-tree warning was observed during the browser review.

**Comparison history**

- Initial browser pass exposed menu wrapping and the vertically broken reset label.
- Second pass confirmed a one-row workflow menu, compact filter toolbar, single-row five-metric summary, and denser ledger rows at the same desktop window size.

final result: passed

## External recognition workspace hierarchy

**Source visual truth**

- User-provided external-recognition management screenshots in the current conversation; the attachment was not exposed as a local filesystem path.
- Source pixels: unavailable from the conversation attachment API.
- Intended CSS viewport: desktop ERP workspace matching the supplied wide layout.
- Density normalization: unavailable because neither source metadata nor an implementation screenshot could be captured.

**Implementation evidence**

- Route: `/finance/collections`
- Implementation: `src/features/finance/collection-ledger-page.tsx`
- Local preview: started on port 4173.
- Implementation screenshot and browser viewport: unavailable because both the in-app and Chrome browser access hosts returned `The browser access host is unavailable`.
- State intended for comparison: `전체 관리대장` selected, general external-recognition source selected, no search/status filter.

**Findings**

- [P1] Browser-rendered comparison is unavailable.
  - Location: full external-recognition workspace.
  - Evidence: local preview started successfully, but the browser host rejected both in-app and Chrome tab creation.
  - Impact: exact typography, column density, responsive wrapping, and screenshot-to-implementation visual fidelity cannot be confirmed.
  - Fix: capture `/finance/collections` at the supplied desktop width and compare it beside the source screenshot.

**Required fidelity surfaces**

- Fonts and typography: source-level review only. Existing Pretendard/Noto Sans KR application stack and established ERP type scale are reused.
- Spacing and layout rhythm: source-level review only. The implementation follows the requested hierarchy of top-level workflow tabs, summary, filters, and table.
- Colors and visual tokens: source-level review only. Existing ERP green, paper, cloud, border, and shadow tokens are reused.
- Image quality and asset fidelity: no raster content is required; navigation and utility affordances use the application's existing icon library.
- Copy and content: verified by component tests, including `보고·의결 이력` as one of four equal top-level tabs.

**Full-view comparison evidence**

- Source screenshot was inspected from the conversation.
- Browser-rendered implementation evidence is unavailable, so full-view comparison is blocked.

**Focused region comparison evidence**

- Source top-menu crop was inspected from the conversation.
- Component semantics verify a four-item top-level tablist in the requested order, but a same-size rendered crop is unavailable.

**Primary interactions checked**

- Component tests cover top-level menu selection and the report/decision history hierarchy.
- Existing tests cover source tabs, member filters, sorting, cancellation history, empty states, and accounting summaries.
- Focused suite: 13/13 passed.
- ESLint and diff checks: passed.
- Browser console: unavailable because browser access was blocked.

**Comparison history**

- Initial implementation reorganized the workspace into top-level workflow tabs, a single summary surface, search/status filters, and a persistent ledger table.
- Visual iteration could not begin because no implementation screenshot was available.

final result: blocked

Blocker: browser access host unavailable for rendered screenshot capture and side-by-side visual comparison.

## Expense resolution detail adaptive review workspace

**Source visual truth**

- `C:\Users\dbapt\.codex\generated_images\01a1cce4-55d7-7d41-b464-3e44daaf49de\exec-83bb3dab-5ea5-4d0b-9dba-f84f9035b7af.png`
- Source pixels: 1488 × 1058
- Intended CSS viewport: desktop modal at approximately 1440 × 1024
- Density normalization: not completed because an implementation capture was unavailable

**Implementation evidence**

- Route: `/finance/expense-resolutions?resolutionId=er_2026_0008`
- Local preview: started on port 4173
- Implementation screenshot: unavailable
- Browser-rendered viewport: unavailable
- State intended for comparison: multi-expense resolution, 12 rows, draft approval state

**Findings**

- [P1] Browser-rendered comparison is unavailable.
  - Location: complete expense-resolution detail modal.
  - Evidence: the in-app browser access host returned `The browser access host is unavailable` when the local preview was opened.
  - Impact: typography, exact spacing, responsive overflow, focus order, and same-viewport fidelity cannot be confirmed from code and build output alone.
  - Fix: capture the deployed or local authenticated route at 1440 × 1024 and compare it side by side with the source visual.

**Required fidelity surfaces**

- Fonts and typography: blocked pending browser capture.
- Spacing and layout rhythm: blocked pending browser capture.
- Colors and visual tokens: existing ERP CSS tokens are used; visual fidelity remains unconfirmed.
- Image quality and asset fidelity: no raster product assets are used in this business UI; Lucide icons remain consistent with the existing application.
- Copy and content: implemented with Korean ERP labels and live resolution data; automated tests passed.

**Full-view comparison evidence**

- Source visual opened and inspected.
- Implementation full-view capture could not be produced by the unavailable browser host.

**Focused region comparison evidence**

- Not performed because no implementation screenshot was available.

**Primary interactions checked**

- Automated component tests cover opening the detail dialog, approval request actions, edit/re-request, print menus, and legacy read-only behavior.
- New detail tabs, row expansion, collapsible metadata, and overflow deletion menu require browser interaction verification.
- Browser console errors could not be checked.

**Comparison history**

- Initial implementation: build and 41 focused tests passed.
- Visual iteration: blocked before the first rendered comparison; no visual fixes were claimed.

**Implementation checklist**

- Capture the implementation at 1440 × 1024 in the authenticated expense-resolution state.
- Verify all 12 rows fit without horizontal scrolling.
- Verify the right decision inspector and bottom actions remain visible.
- Test single-expense and multi-expense variants.
- Test keyboard focus, tab controls, row expansion, and menu dismissal.
- Compare typography, spacing, colors, and copy against the source visual.

final result: blocked

## 지출결의서 관리 디자인 검증

검증 이미지는 모두 `C:/Users/finemax/.codex/generated_images/01a214ff-1115-7200-9d71-271b3a9cc37e/`에 있다.

| 자료 | 파일 | 크기 |
| --- | --- | --- |
| 기준 시안 | `exec-67df0c2d-b899-43d5-a46d-a430a73892f5.png` | 1487×1058 |
| 데스크톱 구현 | `expense-resolution-implemented-desktop.png` | 1487×1058 |
| 모바일 구현 | `expense-resolution-implemented-mobile.png` | 390×1058 |
| 전체 비교 | `expense-resolution-qa-overview.png` | 좌우 배치 |
| 검색·목록·상세 확대 비교 | `expense-resolution-qa-workspace.png` | 좌우 배치 |

Chrome의 데스크톱 CSS 뷰포트는 1487×1058, 모바일은 390×1058로 설정했다. 브라우저 원본은 각각 2974×2116, 780×2116으로 캡처되어 2배 밀도를 CSS 크기에 맞춰 정규화했다. 구현 화면은 샘플 데이터에서 작성 중인 ‘사무용품 구매’ 결의서를 선택한 상태다.

### 비교 결과

- 검색창, 목록의 네 열, 파란색 선택 행, 상세의 제목·금액·요약 배치를 시안과 대조했다. 첫 화면에서 검색과 여러 목록 행을 볼 수 있다.
- 최초 넓은 화면 검증에서 상세 영역이 화면 높이를 많이 차지했다. 두 패널에 동일한 높이와 내부 스크롤을 적용했다. 재검증한 데스크톱 이미지 오른쪽에서 목록과 상세 하단이 맞고 작업 버튼이 패널 내부에 표시된다.
- ERP의 글꼴, 상태 색상, 선 아이콘을 적용했다. 날짜 아래에 결의번호를 유지했다. 검색 버튼과 상세필터를 따로 배치했고, 기존 세부 거래 조회를 위해 ‘지출내역’을 추가했다. 이미지나 장식용 그래픽이 필요한 화면은 아니다.
- 샘플의 증빙 파일·작성자 계정 연결이 비어 있어 빈 증빙 상태와 ‘계정 연결 필요’ 버튼을 캡처했다. 목록의 이전·다음 동작, 모바일 상세 전환 및 닫은 뒤 검색 목록 복귀를 브라우저에서 확인했다. 행의 선택 상태와 검색·이동 버튼 이름은 접근성 트리에 표시된다. 1062픽셀 폭에서 상세 전환도 확인했다.
- 개발자 콘솔의 hydration 경고는 브라우저 확장이 문서 루트에 추가한 커서 스타일과 속성에서 발생했다. 운영 계정의 실결재·지급·증빙 다운로드까지 실행하는 검증은 포함하지 않았다.

final result: passed

## 지출결의서 보완 화면 2026-12-19

- 첨부 시안의 24,000원 단건을 테스트 데이터로 구성해 실제 보완 컴포넌트를 Chrome에서 렌더링했다. 데스크톱은 1005 × 718 CSS 픽셀, 화면 배율 1.6으로 시안과 대조했다.
- 첫 화면에서 보완 사유 아래 여백이 넓어 입력란 사이의 간격과 하단 버튼 영역 높이를 늘렸다. 다시 캡처한 화면에서 좌측 원본 영역은 전체 폭의 37.3%이며 우측의 건명부터 보완 사유까지 스크롤 없이 보인다. 금액과 제목의 크기, 옅은 파란색 배경, 구분선, 확인 필요 표시와 잠금·첨부 아이콘을 확인했다.
- 360 × 800 모바일 화면에서 검토 목록이 여러 건일 때 문서 이동과 목록 버튼이 상단에 표시되고 입력란과 원본은 한 열로 배치된다. 하단의 다음 건 열기와 취소·확인 버튼이 가리지 않고 보인다.
- 로컬 캡처는 `.tmp-repos/expense-review-qa-20261219/verify/`의 `desktop2.png`와 `mobile.png`에 있다. 결재와 저장은 테스트 대역으로 검증했다. 운영 문서의 상태는 변경하지 않았다.
- 시안과 달리 키보드 포커스 테두리를 유지했다. 검토할 문서가 여러 개이면 탐색 기능도 표시한다. 남은 주요 시각적 결함은 확인되지 않았다.

final result: passed

## 은행 거래 업로드 검토 및 저장 결과 2026-12-28

- 1487×1058 데스크톱에서 1번 거래 검토, 2번 오류 행 상세, 3번 계좌별 저장 결과를 구현 화면과 나란히 대조했다. 두 화면 모두 예시 거래를 사용했다. 구현 화면의 금액은 테스트 파일의 거래를 집계했다. 캡처와 비교 이미지는 `.tmp-repos/bank-upload-review-qa/`에 있다.
- 파일 입력창을 접은 뒤 상단 파일·기간·계좌, 검증 건수와 입출금 합계, 거래 표, 하단 저장 작업 순서가 한 화면에 들어오는지 확인했다. 기존 ERP의 글꼴과 옅은 파란 배경, 상태 색상, 선 아이콘을 재사용했다. 장식 이미지를 쓰지 않는 화면이다.
- 처음 대조에서 전체 화면의 포커스 테두리와 모바일 표의 가로 스크롤이 거래 검토를 방해했다. 포커스를 제목으로 좁히고 모바일에서 적요, 입금, 출금, 잔액을 한 행에 모아 다시 확인했다. 잘못된 행의 상태에는 확인할 사유를 표시한다.
- 390픽셀 모바일에서 페이지 가로 넘침을 확인했다. 브라우저 예시에서 원본 149건 중 오류 3건 필터, 원본 5행 포커스와 선택, 수정 후 재검증, 신규 저장 142건·중복 제외 7건, 계좌별 중복 거래 필터를 확인했다. 브라우저 저장 검증은 테스트 대역을 사용했다.

final result: passed

## 2026-12-29 지출결의서 관리

- 대화에 첨부된 첫 번째 결재 상세 화면(1783 × 1563)과 두 번째 관리 화면(1708 × 1705)을 기준으로 삼았다. 로컬 Chrome에서 같은 픽셀 크기로 각각 원본 크게 보기와 관리 화면을 캡처했다. 기기 배율은 1이며 원본 이미지의 브라우저 배율은 알 수 없어 화면 구성과 비율을 비교했다.
- 로컬 캡처는 `.tmp-repos/resolution-style-qa/`의 `viewer.png`, `management.png`, `panel.png`, `header.png`에 있다. 관리 화면에서는 왼쪽 목록과 오른쪽 상세를 유지했다. 원본 크게 보기에서는 첫 번째 화면처럼 왼쪽에 문서, 오른쪽에 작성자의 수정 메뉴를 배치했다.
- 상세 헤더에서 기존 ERP 글꼴과 굵은 금액, 옅은 상태 표시, 남색 밑줄 탭과 배율 버튼을 확인했다. 문서 배경은 연회색이고 A4 서식은 기존 인쇄 컴포넌트를 쓴다. 아이콘은 기존 Lucide 벡터이며 별도 이미지가 없다.
- 첫 검토에서 날짜가 반복돼 좁은 목록의 건명이 잘렸다. 지출일과 같은 날짜 접두사를 목록에서 생략하고 모바일 행을 두 줄로 배치했다. 1280 × 800과 390 × 844에서 다시 확인했다. 모바일 원본 하단과 수정 메뉴가 겹치던 문제는 세로로 배치해 해결했다. 최종 `mobile-viewer.png`에서 두 영역 사이의 간격은 16px이다.
- 테스트용 작성중 문서로 원본 확대, 너비 맞춤, 요약 전환, 큰 원본 열기와 닫기, 목록 복귀를 확인했다. 브라우저 콘솔 오류는 없었다. 실계정과 운영 데이터는 사용하지 않았다.

final result: passed
