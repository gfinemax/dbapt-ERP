import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";
import { isPostageMerchant, postalExpenseKeyword } from "./postal-expense";
import { welfareDetail } from "./welfare-detail";

export type BankTransactionColumnMap = {
  accountLabel?: number;
  accountNumber?: number;
  balanceAmount?: number;
  branchName?: number;
  counterparty?: number;
  depositAmount?: number;
  description?: number;
  memo?: number;
  transactionDate?: number;
  transactionKind?: number;
  transactionTime?: number;
  uploadedAccountTitle?: number;
  uploadedMajorCategory?: number;
  withdrawalAmount?: number;
};

export type BankTransactionMatchStatus = "업로드분류" | "자동추천" | "신규후보" | "미분류";

export type ParsedBankTransactionRow = {
  bankAccountId: string;
  bankAccountName: string;
  balanceAmount: number | null;
  branchName: string;
  counterparty?: string;
  depositAmount: number;
  description: string;
  matchStatus: BankTransactionMatchStatus;
  raw: Record<string, string>;
  recommendedAccountSubjectId: string | null;
  recommendedAccountSubjectName: string | null;
  transactedAt: string;
  transactionKind: "입금" | "출금" | null;
  uploadedAccountTitle: string;
  uploadedMajorCategory: string;
  withdrawalAmount: number;
};

type ParseBankTransactionRowsInput = {
  accountSubjects: RegisteredAccountSubject[];
  headers: string[];
  rows: string[][];
  selectedBankAccountId: string;
  selectedBankAccountName: string;
};

type RecommendationInput = {
  accountSubjects: RegisteredAccountSubject[];
  branchName: string;
  description: string;
  transactionKind: "입금" | "출금" | null;
  uploadedAccountTitle?: string;
  uploadedMajorCategory?: string;
};

type RecommendationResult = {
  matchStatus: BankTransactionMatchStatus;
  recommendedAccountSubjectId: string | null;
  recommendedAccountSubjectName: string | null;
};

const columnAliases: Record<keyof BankTransactionColumnMap, string[]> = {
  accountLabel: ["계좌구분", "계좌명", "계좌별칭", "계좌", "통장명"],
  accountNumber: ["계좌번호", "거래계좌번호", "조회계좌번호", "통장번호"],
  balanceAmount: ["잔액", "거래후잔액", "통장잔액"],
  branchName: ["거래점", "취급점", "처리점", "영업점", "상대은행"],
  counterparty: ["거래처", "거래처명", "상대방", "상대방명"],
  depositAmount: ["입금", "입금액", "입금금액", "받은금액"],
  description: ["적요", "거래내용", "내용", "기재내용", "통장표시내용", "통장인자내용", "통장기재내용"],
  memo: ["메모"],
  transactionDate: ["거래일자", "거래일", "일자", "날짜", "거래일시", "거래일자시간"],
  transactionKind: ["거래종류", "구분", "입출금구분", "거래구분"],
  transactionTime: ["거래시간", "시간"],
  uploadedAccountTitle: ["목", "계정과목", "구분계정과목", "세목"],
  uploadedMajorCategory: ["항", "항목구분", "대분류", "예산분류", "업무분류"],
  withdrawalAmount: ["출금", "출금액", "출금금액", "지급액", "나간금액"],
};

const keywordRules = [
  { keywords: ["kt", "전화", "인터넷", "팩스", "통신"], subjectName: "통신비" },
  { keywords: ["송금수수료", "수수료", "타행"], subjectName: "지급수수료" },
  { keywords: ["전기", "수도", "가스"], subjectName: "수도광열비" },
  { keywords: ["사무용품", "문구"], subjectName: "사무용품비" },
  { keywords: ["토너", "복사용지", "소모품"], subjectName: "소모품비" },
  { keywords: ["회식", "건강검진", "경조사", "피복비"], subjectName: "복리후생비" },
  { keywords: ["법무", "변호사", "소송"], subjectName: "법무비" },
  { keywords: ["세무", "회계"], subjectName: "세무비" },
  { keywords: ["감정평가", "감평"], subjectName: "감정평가비" },
  { keywords: ["토지", "지주", "매매"], subjectName: "토지매입비" },
  { keywords: ["pf이자", "pf 이자", "대출이자"], subjectName: "PF이자" },
  { keywords: ["pf수수료", "pf 수수료"], subjectName: "PF수수료" },
];

export function resolveBankTransactionColumns(headers: string[]) {
  const columns: BankTransactionColumnMap = {};
  const duplicates: string[] = [];
  headers.forEach((header, index) => {
    const normalizedHeader = normalizeHeader(header);
    const matchedKey = (Object.entries(columnAliases) as Array<[keyof BankTransactionColumnMap, string[]]>).find(([, aliases]) =>
      aliases.some((alias) => normalizeHeader(alias) === normalizedHeader),
    )?.[0];

    if (matchedKey) {
      if (columns[matchedKey] !== undefined) duplicates.push(header);
      columns[matchedKey] = index;
    }
  });
  // Some bank exports have both columns. Only use 메모 as the description for memo-only formats.
  if (columns.description === undefined && columns.memo !== undefined) columns.description = columns.memo;
  return { columns, duplicates };
}

export function detectBankTransactionColumns(headers: string[]): BankTransactionColumnMap {
  return resolveBankTransactionColumns(headers).columns;
}

export function parseBankTransactionRows(input: ParseBankTransactionRowsInput): ParsedBankTransactionRow[] {
  const columns = detectBankTransactionColumns(input.headers);

  return input.rows
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row, index) => {
      const depositAmount = parseAmount(readCell(row, columns.depositAmount));
      const withdrawalAmount = parseAmount(readCell(row, columns.withdrawalAmount));
      const transactionKind = inferTransactionKind(readCell(row, columns.transactionKind), depositAmount, withdrawalAmount);
      const description = readCell(row, columns.description);
      const branchName = readCell(row, columns.branchName);
      const uploadedAccountTitle = readCell(row, columns.uploadedAccountTitle);
      const uploadedMajorCategory = readCell(row, columns.uploadedMajorCategory);
      const recommendation = recommendAccountSubjectForTransaction({
        accountSubjects: input.accountSubjects,
        branchName,
        description,
        transactionKind,
        uploadedAccountTitle,
        uploadedMajorCategory,
      });

      return {
        bankAccountId: input.selectedBankAccountId,
        bankAccountName: input.selectedBankAccountName,
        balanceAmount: columns.balanceAmount === undefined ? null : parseNullableAmount(readCell(row, columns.balanceAmount)),
        branchName,
        counterparty: readCell(row, columns.counterparty) || undefined,
        depositAmount,
        description,
        matchStatus: recommendation.matchStatus,
        raw: buildRawRecord(input.headers, row),
        recommendedAccountSubjectId: recommendation.recommendedAccountSubjectId,
        recommendedAccountSubjectName: recommendation.recommendedAccountSubjectName,
        transactedAt: combineDateTime(readCell(row, columns.transactionDate), readCell(row, columns.transactionTime), index),
        transactionKind,
        uploadedAccountTitle,
        uploadedMajorCategory,
        withdrawalAmount,
      };
    });
}

const replacementRequiredColumns: Array<[keyof BankTransactionColumnMap, string]> = [
  ["transactionDate", "거래일자"],
  ["transactionTime", "거래시간"],
  ["transactionKind", "거래구분"],
  ["description", "적요"],
  ["depositAmount", "입금액"],
  ["withdrawalAmount", "출금액"],
  ["balanceAmount", "거래후잔액"],
  ["uploadedMajorCategory", "항목구분"],
];

export function readSuppliedBankTransactionId(raw: Record<string, string>) {
  return Object.entries(raw).find(([key]) => /거래.*(고유|번호)|transaction.*id/i.test(key))?.[1]?.trim() ?? "";
}

export function validateBankTransactionReplacementHeaders(headers: string[]) {
  const columns = detectBankTransactionColumns(headers);
  const missing = replacementRequiredColumns
    .filter(([key]) => columns[key] === undefined)
    .map(([, label]) => label);
  return missing;
}

export function validateBankTransactionReplacementRows(rows: Array<ParsedBankTransactionRow & { sourceLine?: number }>) {
  const errors: string[] = [];
  const sourceIds = new Set<string>();
  rows.forEach((row, index) => {
    const sourceId = readSuppliedBankTransactionId(row.raw);
    const rowLabel = `${row.sourceLine ?? index + 1}행`;
    if (sourceId && sourceIds.has(sourceId)) errors.push(`${rowLabel}: 거래고유번호 ${sourceId}가 중복됐어.`);
    else if (sourceId) sourceIds.add(sourceId);
    if (!row.description.trim()) errors.push(`${rowLabel}: 적요가 비어 있어.`);
    if (!row.transactionKind || (row.depositAmount > 0) === (row.withdrawalAmount > 0)) {
      errors.push(`${rowLabel}: 입금과 출금 중 한 금액만 입력해야 해.`);
    }
  });
  return errors;
}

export function recommendAccountSubjectForTransaction(input: RecommendationInput): RecommendationResult {
  if (!input.transactionKind) return { matchStatus: "미분류", recommendedAccountSubjectId: null, recommendedAccountSubjectName: null };
  if (input.transactionKind === "출금" && (isPostageMerchant(input.description)
    || (postalExpenseKeyword(input.description)
      && /^(통신비|우편료|우편비|우편발송비)?$/.test(input.uploadedAccountTitle?.trim() ?? "")))) {
    const target = input.accountSubjects.find(s => s.isActive && s.subjectType === "지출" && s.name === "도서인쇄비");
    return { matchStatus: "자동추천", recommendedAccountSubjectId: target?.id ?? null, recommendedAccountSubjectName: "도서인쇄비" };
  }
  if (input.uploadedAccountTitle?.trim()) {
    const uploadedMatch = findSubject(input.accountSubjects, input.uploadedAccountTitle);

    if (uploadedMatch) {
      return {
        matchStatus: "업로드분류",
        recommendedAccountSubjectId: uploadedMatch.id,
        recommendedAccountSubjectName: uploadedMatch.name,
      };
    }

    return {
      matchStatus: "신규후보",
      recommendedAccountSubjectId: null,
      recommendedAccountSubjectName: input.uploadedAccountTitle,
    };
  }

  const haystack = input.description.toLowerCase();
  if (input.transactionKind === "입금") {
    const name = /캐시백|캐쉬백/.test(haystack) ? "기타수입(캐쉬백)" : /^(예금)?결산이자$/.test(haystack) ? "기타수입" : "";
    const found = input.accountSubjects.find(s => s.isActive && s.subjectType === "수입" && s.name === name);
    return { matchStatus: found ? "자동추천" : "미분류", recommendedAccountSubjectId: found?.id ?? null, recommendedAccountSubjectName: found?.name ?? null };
  }
  const detail = input.transactionKind === "출금" && welfareDetail(input.description);
  const rule = keywordRules.find((candidate) => candidate.keywords.some((keyword) => haystack.includes(keyword.toLowerCase())))
    ?? (detail ? { subjectName: detail.meeting ? "회의비" : "복리후생비" } : undefined);
  const keywordMatch = rule ? findSubject(input.accountSubjects, rule.subjectName) : null;

  if (keywordMatch) {
    return {
      matchStatus: "자동추천",
      recommendedAccountSubjectId: keywordMatch.id,
      recommendedAccountSubjectName: keywordMatch.name,
    };
  }

  if (rule) {
    return {
      matchStatus: "자동추천",
      recommendedAccountSubjectId: null,
      recommendedAccountSubjectName: rule.subjectName,
    };
  }

  return {
    matchStatus: "미분류",
    recommendedAccountSubjectId: null,
    recommendedAccountSubjectName: null,
  };
}

function normalizeHeader(value: string) {
  return value.replace(/\s/g, "").replace(/\(원\)$/, "").toLowerCase();
}

export function readCell(row: string[], index: number | undefined) {
  if (index === undefined) {
    return "";
  }

  return `${row[index] ?? ""}`.trim();
}

export function readBankTransactionAmount(value: string): number | null {
  const source = value.trim();
  if (source === "" || source === "-") return 0;
  const text = source.replace(/\s*원$/, "");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(text)) return null;
  const amount = Number(text.replace(/,/g, ""));
  return Number.isSafeInteger(amount) ? amount : null;
}

function parseAmount(value: string) {
  return readBankTransactionAmount(value) ?? 0;
}

function parseNullableAmount(value: string) {
  if (!value.trim() || value.trim() === "-") return null;
  return readBankTransactionAmount(value);
}

export function inferTransactionKind(value: string | null, depositAmount: number, withdrawalAmount: number): "입금" | "출금" | null {
  if (!Number.isFinite(depositAmount) || !Number.isFinite(withdrawalAmount)) return null;
  const inferred = depositAmount > 0 && withdrawalAmount === 0 ? "입금" : withdrawalAmount > 0 && depositAmount === 0 ? "출금" : null;
  const explicit = value?.trim();
  if ((explicit === "입금" || explicit === "출금") && explicit !== inferred) return null;
  return inferred;
}

export function readBankTransactionDateTime(dateValue: string, timeValue: string) {
  const dateMatch = /^(\d{4}(?:[./-]\s*\d{1,2}[./-]\s*\d{1,2}\.?|\d{4}))(?:[ T]+(.+))?$/.exec(dateValue.trim());
  if (!dateMatch) return null;
  const [, sourceDate, embeddedTime] = dateMatch;
  const dateText = sourceDate.replace(/\s/g, "");
  const [year, month, day] = /^\d{8}$/.test(dateText)
    ? [dateText.slice(0, 4), dateText.slice(4, 6), dateText.slice(6)] : dateText.split(/[./-]/);
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return null;
  const time = normalizeBankTime(timeValue);
  const embedded = normalizeBankTime(embeddedTime ?? "");
  if (time === null || embedded === null || (time && embedded && time !== embedded)) return null;
  return { date, time: time || embedded };
}

function normalizeBankTime(value: string) {
  const text = value.trim();
  if (!text) return "";
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:\+09:?00)?$/.exec(text);
  if (!match) return null;
  const [, hour, minute, second = "00"] = match;
  if (Number(hour) >= 24 || Number(minute) >= 60 || Number(second) >= 60) return null;
  return `${hour.padStart(2, "0")}:${minute}:${second}`;
}

function combineDateTime(dateValue: string, timeValue: string, fallbackIndex: number) {
  const normalized = readBankTransactionDateTime(dateValue, timeValue);
  const fallbackSeconds = fallbackIndex % 86_400;
  const fallbackTime = [
    Math.floor(fallbackSeconds / 3_600),
    Math.floor((fallbackSeconds % 3_600) / 60),
    fallbackSeconds % 60,
  ].map((part) => String(part).padStart(2, "0")).join(":");
  return `${normalized?.date ?? ""}T${normalized?.time || fallbackTime}.000+09:00`;
}

function buildRawRecord(headers: string[], row: string[]) {
  return Object.fromEntries(headers.map((header, index) => [header, `${row[index] ?? ""}`]));
}

function findSubject(subjects: RegisteredAccountSubject[], nameOrAlias: string) {
  const normalized = normalizeComparable(nameOrAlias);

  return subjects.find((subject) => subject.isActive && (normalizeComparable(subject.name) === normalized || subject.aliases.some((alias) => normalizeComparable(alias) === normalized))) ?? null;
}

function normalizeComparable(value: string) {
  return value.replace(/\s/g, "").trim().toLowerCase();
}
