import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";
import type { RegisteredBankAccount } from "@/features/basic-info/business-partner-data";
import {
  inferTransactionKind,
  parseBankTransactionRows,
  readBankTransactionAmount,
  readBankTransactionDateTime,
  readCell,
  resolveBankTransactionColumns,
  validateBankTransactionReplacementHeaders,
  validateBankTransactionReplacementRows,
  type BankTransactionColumnMap,
  type ParsedBankTransactionRow,
} from "./bank-transaction-import";

export type BankTransactionUploadInput = {
  tableText: string;
  bankAccountId: string;
  accountMappings: Record<string, string>;
};

type SourceRow = { cells: string[]; line: number };
export type BankUploadIssue = { message: string; label?: string; line?: number; scope?: "transaction" | "account" };
type AccountTotals = {
  label: string;
  depositCount: number;
  depositTotal: number;
  withdrawalCount: number;
  withdrawalTotal: number;
};

type SourceAccount = {
  key: string;
  label: string;
  fixed: boolean;
  eligibleAccountIds: string[];
  bankAccount?: RegisteredBankAccount;
  error?: string;
  verified?: boolean;
};

export type BankTransactionUploadPreview = {
  sourceCount: number;
  rows: Array<ParsedBankTransactionRow & { sourceLine: number; sourceAccountKey: string }>;
  issues: BankUploadIssue[];
  sourceAccounts: SourceAccount[];
  accountTotals: Map<string, AccountTotals>;
  comparedSourceTotal: boolean;
};

export type BankRegistrationInput = { line: number; description: string; date: string; direction: string; title: string; category: string; recommendation: string | null };
export type BankRegistrationPreview = { line: number; choice: { name: string; reason: string; confirmed: boolean } | null };

export type BankUploadResultRow = {
  classification?: "확정" | "추천" | "확인 필요";
  accountTitle?: string;
  reason?: string;
  sourceLine: number;
  transactedAt: string;
  description: string;
  depositAmount: number;
  withdrawalAmount: number;
  transactionId: string | null;
};

export type BankUploadResult = {
  accounts: Array<{
    id: string;
    label: string;
    rows: BankUploadResultRow[];
    savedDeposit: number;
    savedWithdrawal: number;
    importedCount: number;
    duplicateCount: number;
  }>;
  importedCount: number;
  duplicateCount: number;
};

export function bankUploadAccountLabel(account: RegisteredBankAccount) {
  const suffix = accountDigits(account.accountNo).slice(-4);
  return `${account.bankName} · ${account.accountName}${suffix ? ` · 끝 ${suffix}` : ""}`;
}

export function buildBankTransactionUploadPreview(
  input: BankTransactionUploadInput,
  bankAccounts: RegisteredBankAccount[],
  accountSubjects: RegisteredAccountSubject[],
  mode: "append" | "replace" = "append",
): BankTransactionUploadPreview {
  const preview: BankTransactionUploadPreview = {
    sourceCount: 0, rows: [], issues: [], sourceAccounts: [], accountTotals: new Map(), comparedSourceTotal: false,
  };
  let records: SourceRow[];
  try {
    records = readDelimitedRows(input.tableText);
  } catch (error) {
    preview.issues.push({
      line: error instanceof DelimitedBankUploadError ? error.line : undefined,
      message: error instanceof Error ? error.message : "거래내역 표를 읽지 못했습니다.",
    });
    return preview;
  }

  const [header, ...data] = records;
  if (!header || !data.length) {
    preview.issues.push({ message: "헤더와 거래내역을 포함해 두 줄 이상 입력해 주세요." });
    return preview;
  }

  const headers = header.cells;
  const { columns, duplicates } = resolveBankTransactionColumns(headers);
  const missing = mode === "replace" ? validateBankTransactionReplacementHeaders(headers) : [
    ...(columns.transactionDate === undefined ? ["거래일자 또는 거래일시"] : []),
    ...(columns.description === undefined ? ["적요"] : []),
    ...(columns.depositAmount === undefined && columns.withdrawalAmount === undefined ? ["입금액 또는 출금액"] : []),
  ];
  if (duplicates.length) preview.issues.push({ line: header.line, message: `같은 의미의 열이 여러 개 있습니다. ${duplicates.join(", ")}` });
  if (missing.length) preview.issues.push({ line: header.line, message: `필수 열을 확인해 주세요. ${missing.join(", ")}` });
  if (preview.issues.length) {
    preview.sourceCount = data.length;
    return preview;
  }

  const accountById = new Map(bankAccounts.map((account) => [account.id, account]));
  const sourceAccounts = new Map<string, SourceAccount>();
  const validRows: Array<SourceRow & { sourceAccount: SourceAccount }> = [];
  let sourceTotal: SourceRow | undefined;
  for (const row of data) {
    const isTotal = isSourceTotal(row.cells, columns);
    if (!isTotal) preview.sourceCount += 1;
    if (row.cells.length !== headers.length) {
      preview.issues.push({ scope: isTotal ? undefined : "transaction", line: row.line, label: "열 개수 불일치", message: `열 개수가 헤더와 다릅니다. 헤더 ${headers.length}개, 이 행 ${row.cells.length}개입니다. CSV 금액의 쉼표와 따옴표를 확인해 주세요.` });
      continue;
    }
    if (isTotal) {
      if (sourceTotal) preview.issues.push({ line: row.line, message: "전체 합계 행을 하나만 남겨 주세요." });
      else sourceTotal = row;
      continue;
    }

    const rowError = validateRow(row.cells, columns);
    if (rowError) {
      preview.issues.push({ scope: "transaction", line: row.line, ...rowError });
      continue;
    }

    const label = readCell(row.cells, columns.accountLabel);
    const number = readCell(row.cells, columns.accountNumber)
      || (columns.accountNumber === undefined && /^\d[\d\s-]+$/.test(label) && accountDigits(label).length >= 7 ? label : "");
    const sourceKey = number ? `number:${accountDigits(number) || number}:${maskedAccountNumber(number) ? number : ""}` : label ? `label:${accountNameKey(label)}` : "";
    let sourceAccount = sourceAccounts.get(sourceKey);
    if (!sourceAccount) {
      const mappedId = sourceKey && Object.hasOwn(input.accountMappings, sourceKey) ? input.accountMappings[sourceKey] : undefined;
      sourceAccount = resolveSourceAccount(sourceKey, number, label, mappedId, input.bankAccountId, bankAccounts, accountById, mode);
      sourceAccounts.set(sourceKey, sourceAccount);
      if (sourceAccount.error) preview.issues.push({ scope: "account", line: row.line, message: `${sourceAccount.label} · ${sourceAccount.error}` });
    }
    validRows.push({ ...row, sourceAccount });
  }

  preview.sourceAccounts = [...sourceAccounts.values()];
  if (mode === "replace" && preview.sourceAccounts.filter((account) => account.key).length > 1
    && preview.sourceAccounts.some((account) => account.key && !account.verified)) {
    preview.issues.push({ message: "계좌가 여러 개 포함된 원장은 교체 대상 계좌의 거래만 남겨 주세요." });
  }
  const parsed = parseBankTransactionRows({ accountSubjects, headers, rows: validRows.map((row) => row.cells), selectedBankAccountId: "", selectedBankAccountName: "" });
  preview.rows = parsed.map((row, index) => {
    const { line, sourceAccount } = validRows[index];
    const bankAccount = sourceAccount.bankAccount;
    const label = bankAccount ? bankUploadAccountLabel(bankAccount) : `${sourceAccount.label} · 계좌 연결 필요`;
    const totalsKey = bankAccount ? `erp:${bankAccount.id}` : `source:${sourceAccount.key}`;
    let totals = preview.accountTotals.get(totalsKey);
    if (!totals) {
      totals = { label, depositCount: 0, depositTotal: 0, withdrawalCount: 0, withdrawalTotal: 0 };
      preview.accountTotals.set(totalsKey, totals);
    }
    totals.depositCount += Number(row.depositAmount > 0);
    totals.depositTotal += row.depositAmount;
    totals.withdrawalCount += Number(row.withdrawalAmount > 0);
    totals.withdrawalTotal += row.withdrawalAmount;
    return { ...row, sourceLine: line, sourceAccountKey: sourceAccount.key, bankAccountId: bankAccount?.id ?? "", bankAccountName: label };
  });

  if (!preview.sourceCount) preview.issues.push({ message: "업로드할 거래내역 행이 없습니다." });
  if ([...preview.accountTotals.values()].some((totals) => !Number.isSafeInteger(totals.depositTotal) || !Number.isSafeInteger(totals.withdrawalTotal))) {
    preview.issues.push({ message: "정확하게 계산할 수 있는 합계 범위를 넘었습니다. 파일을 나눠서 업로드해 주세요." });
  }
  if (mode === "replace" && preview.issues.length === 0) {
    preview.issues.push(...validateBankTransactionReplacementRows(preview.rows).map((message) => ({ message })));
  }
  if (sourceTotal) compareSourceTotal(preview, sourceTotal, columns);
  return preview;
}

export function formatBankUploadIssue(issue: BankUploadIssue) {
  return issue.line ? `${issue.line}행 · ${issue.message}` : issue.message;
}

class DelimitedBankUploadError extends Error {
  constructor(message: string, readonly line: number) {
    super(message);
  }
}

function readDelimitedRows(text: string): SourceRow[] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = source.split("\n").find((line) => line.trim()) ?? "";
  const delimiter = firstLine.replace(/"(?:[^"]|"")*"/g, "").includes("\t") ? "\t" : ",";
  const records: SourceRow[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let startLine = 1;

  function finishField() {
    cells.push(field.trim());
    field = "";
    closedQuote = false;
  }

  function finishRecord() {
    finishField();
    if (cells.some(Boolean)) records.push({ cells, line: startLine });
    cells = [];
  }

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else { field += char; if (char === "\n") line += 1; }
    } else if (char === delimiter) finishField();
    else if (char === "\n") { finishRecord(); line += 1; startLine = line; }
    else if (closedQuote && !/\s/.test(char)) throw new DelimitedBankUploadError("닫는 따옴표 뒤에 열 구분자가 필요합니다.", startLine);
    else if (!closedQuote && char === '"' && !field.trim()) { field = ""; quoted = true; }
    else if (!closedQuote && char === '"' && delimiter === ",") throw new DelimitedBankUploadError("CSV 열 안의 따옴표를 확인해 주세요.", startLine);
    else if (!closedQuote) field += char;
  }
  if (quoted) throw new DelimitedBankUploadError("열의 따옴표가 닫히지 않았습니다.", startLine);
  finishRecord();
  return records;
}

function validateRow(cells: string[], columns: BankTransactionColumnMap) {
  if (!readBankTransactionDateTime(readCell(cells, columns.transactionDate), readCell(cells, columns.transactionTime))) {
    return { label: "거래일시 확인", message: "거래일자 또는 시간이 올바르지 않습니다." };
  }
  const deposit = readBankTransactionAmount(readCell(cells, columns.depositAmount));
  const withdrawal = readBankTransactionAmount(readCell(cells, columns.withdrawalAmount));
  const balance = readBankTransactionAmount(readCell(cells, columns.balanceAmount));
  if (deposit === null || withdrawal === null || balance === null) return { label: "금액 형식 확인", message: "입금액·출금액·잔액은 원 단위 정수로 입력해 주세요." };
  const kind = readCell(cells, columns.transactionKind).replace(/\s/g, "");
  const explicit = ["입금", "수입", "입금거래"].includes(kind) ? "입금" : ["출금", "지급", "지출", "출금거래"].includes(kind) ? "출금" : null;
  if (!inferTransactionKind(explicit, deposit, withdrawal)) {
    return { label: "입출금 구분 확인", message: "입금·출금 중 한쪽에만 양수 금액을 입력하고 거래구분을 확인해 주세요." };
  }
  return null;
}

function accountDigits(value: string) {
  return value.replace(/\D/g, "");
}

function accountNameKey(value: string) {
  return value.replace(/\s/g, "").toLowerCase();
}

function maskedAccountNumber(value: string) {
  return /[*xX●•]/.test(value);
}

function resolveSourceAccount(
  key: string, number: string, label: string, mappedId: string | undefined, selectedId: string,
  bankAccounts: RegisteredBankAccount[], accountById: Map<string, RegisteredBankAccount>, mode: "append" | "replace",
): SourceAccount {
  const masked = maskedAccountNumber(number);
  const fixed = Boolean(number && !masked);
  const digits = accountDigits(number);
  const maskParts = masked ? number.replace(/[\s-]/g, "").split(/[*xX●•]+/) : [];
  const validMask = masked && maskParts.every((part) => /^\d*$/.test(part));
  const suffix = maskParts.at(-1) ?? "";
  const visibleEnd = masked ? suffix.slice(-4) : digits.slice(-4);
  const sourceLabel = number ? `원본 계좌${visibleEnd ? ` · 끝 ${visibleEnd}` : ""}` : label || "원본 계좌 정보 없음";
  const eligible = !number ? bankAccounts : bankAccounts.filter((account) => {
    const accountNumber = accountDigits(account.accountNo);
    return fixed ? digits && accountNumber === digits && /^[\d\s-]+$/.test(number)
      : validMask && accountNumber.startsWith(maskParts[0]) && accountNumber.endsWith(suffix);
  });
  const labelMatches = label ? eligible.filter((account) => accountNameKey(account.accountName) === accountNameKey(label)) : [];
  const requestedId = mode === "replace" || !key ? selectedId : mappedId;
  const automatic = fixed && eligible.length === 1 ? eligible[0] : !fixed && labelMatches.length === 1 ? labelMatches[0] : undefined;
  const bankAccount = requestedId ? accountById.get(requestedId) : mode === "append" && mappedId === undefined ? automatic : undefined;
  const source: SourceAccount = { key, label: sourceLabel, fixed, eligibleAccountIds: eligible.map((account) => account.id) };

  if (number && eligible.length === 0) return { ...source, error: "일치하는 ERP 계좌가 없습니다. 기준정보의 은행통장 등록을 확인해 주세요." };
  if (requestedId && (!bankAccount || !source.eligibleAccountIds.includes(requestedId))) {
    return { ...source, error: "원본 계좌와 선택한 ERP 계좌가 일치하지 않습니다." };
  }
  if (mode === "replace" && automatic && bankAccount && automatic.id !== bankAccount.id) {
    return { ...source, error: "원본 계좌와 교체 대상 계좌가 일치하지 않습니다." };
  }
  if (!bankAccount) return { ...source, error: "거래를 연결할 ERP 계좌를 선택해 주세요." };
  return { ...source, bankAccount, verified: automatic?.id === bankAccount.id };
}

function isSourceTotal(cells: string[], columns: BankTransactionColumnMap) {
  const date = readCell(cells, columns.transactionDate);
  const isTotalLabel = (value: string) => /^(합계|총계|총합계|전체합계)$/.test(value.replace(/\s/g, ""));
  return isTotalLabel(date) || (!date && (isTotalLabel(readCell(cells, 0)) || isTotalLabel(readCell(cells, columns.description))));
}

function compareSourceTotal(preview: BankTransactionUploadPreview, total: SourceRow, columns: BankTransactionColumnMap) {
  const fields = [["입금", columns.depositAmount, "depositTotal"], ["출금", columns.withdrawalAmount, "withdrawalTotal"]] as const;
  for (const [label, index, key] of fields) {
    if (index === undefined) continue;
    const expected = readBankTransactionAmount(readCell(total.cells, index));
    const actual = [...preview.accountTotals.values()].reduce((sum, totals) => sum + totals[key], 0);
    if (expected === null || !Number.isSafeInteger(actual) || expected !== actual) {
      preview.issues.push({ line: total.line, message: `원본 ${label} 합계와 거래 행의 합계가 일치하지 않습니다.` });
    }
  }
  preview.comparedSourceTotal = preview.issues.length === 0;
}
