# 대방동지역주택조합 ERP 사용설명서

이 폴더는 프로그램 변경에 맞춰 계속 갱신하는 사용설명서의 **기준 원본(Single Source of Truth)**이다. 화면 전체 캡처를 반복하지 않고 실제 경로, 업무 순서, 완료 기준을 중심으로 관리한다. 사용자가 읽고 공유하는 최종 결과물은 이 Markdown 원본을 통합한 Google Docs 문서로 배포한다.

## 문서 운영 방식

- 기준 원본: 이 폴더의 기능별 Markdown 문서
- 최종 결과물: Google Docs 통합 사용설명서
- 기능 구현 시: 관련 Markdown 문서와 `CHANGELOG.md`를 함께 수정
- 배포 시: 전체 Markdown 원본을 통합해 기존 Google Docs 문서를 갱신
- Word/PDF: 교육, 인쇄 또는 별도 보관이 필요할 때만 Google Docs 기준으로 생성
- 내용이 다를 때: Google Docs를 직접 따로 수정하지 않고 Markdown 원본을 먼저 바로잡은 뒤 다시 반영

## 문서 구성

1. [빠른 시작과 화면 구성](01-quick-start.md)
2. [기초정보 준비](02-basic-info.md)
3. [기안·결재 튜토리얼](03-approval.md)
4. [회계·지급·전표 튜토리얼](04-finance.md)
5. [조합원 관리](05-members.md)
6. [인사·급여와 보고서](06-hr-reports.md)
7. [역할별 업무와 상태](07-roles-status.md)
8. [문제 해결](08-troubleshooting.md)
9. [지출·정산 운영기준](09-expense-policy.md)

## 문서 유지 원칙

- 화면 경로와 버튼명은 운영 프로그램의 실제 명칭을 사용한다.
- 스크린샷은 메뉴 진입, 복잡한 입력 화면, 정상 완료 화면처럼 꼭 필요한 장면만 사용한다.
- 기능 변경 시 관련 장과 `CHANGELOG.md`를 함께 수정한다.
- Google Docs는 배포본으로 취급하며, 내용의 기준은 항상 이 폴더의 Markdown 원본으로 한다.
- 정식 배포판을 만들 때 현재 운영 커밋과 최종 수정일을 표지에 기록한다.
- 문서에 없는 기능이나 비활성 메뉴는 사용할 수 있는 기능으로 안내하지 않는다.

## 기능별 빠른 안내 관리

메뉴와 화면별 절차를 바꾸면 `src/app/help/features.ts`에서 관련 장과 절을 연결한다. `npm run help:sync`를 실행한 뒤 [생성된 안내](FEATURES.md)와 `src/app/help/coverage.json`을 함께 커밋한다. 직접 작성한 설명서와 관리자가 게시한 업무 기준은 자동으로 덮어쓰지 않는다.

화면 구현만 바뀌면 관리자에게 검토 대상으로 표시된다. 사용 방법이 동일한 경우에만 `npm run help:sync -- --review=/members`처럼 실제 경로를 지정해 확인한다. 새 기능이나 절차가 바뀌면 안내와 변경 이력을 갱신한다. `npm run help:check`로 검사한다. 빌드 전에도 연결 오류를 검사하고 안내를 다시 생성한다.

## 이미지 관리

이미지는 `images/<기능명>/`에 저장한다. 파일명은 `01-menu-entry.png`, `02-form-fields.png`처럼 순서를 포함하고, 문서에는 그림 설명과 대체 텍스트를 함께 작성한다.
