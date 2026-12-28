import { detectBankTransactionColumns } from "./bank-transaction-import";

export async function readBankTransactionFile(file: File) {
  if (!isExcelFile(file)) {
    return file.text();
  }

  const rows = await readWorkbook(file);
  return rows.map((row) => trimTrailingEmptyCells(row.map(formatCell)).join("\t")).join("\n");
}

export async function readBankTransactionUploadFile(file: File) {
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (extension === "xls") throw new Error("구형 .xls 파일은 Excel에서 .xlsx로 저장한 뒤 다시 선택해 주세요.");
  if (extension !== "xlsx") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      try {
        return new TextDecoder("euc-kr", { fatal: true }).decode(bytes);
      } catch {
        throw new Error("파일의 문자 인코딩을 읽지 못했습니다. CSV UTF-8로 저장해 주세요.");
      }
    }
  }

  const rows = await readWorkbook(file).catch(() => {
    throw new Error("엑셀 파일을 읽지 못했습니다. 첫 번째 시트에 거래내역이 있는 .xlsx 파일인지 확인해 주세요.");
  });
  const header = trimTrailingEmptyCells(rows.find((row) => row.some((value) => formatCell(value)))?.map(formatCell) ?? []);
  const { transactionTime } = detectBankTransactionColumns(header);
  return rows.map((row) => {
    const cells = trimTrailingEmptyCells(row.map((value, index) => formatUploadCell(value, index === transactionTime)));
    return Array.from({ length: Math.max(cells.length, header.length) }, (_, index) => encodeTabCell(cells[index] ?? "")).join("\t");
  }).join("\n");
}

async function readWorkbook(file: File) {
  const { readSheet } = await import("read-excel-file/browser");
  return readSheet(file);
}

function formatUploadCell(value: unknown, timeOnly: boolean) {
  if (timeOnly && typeof value === "number" && value >= 0 && value < 1) {
    const seconds = Math.min(Math.round(value * 86_400), 86_399);
    return new Date(seconds * 1_000).toISOString().slice(11, 19);
  }
  if (value instanceof Date) {
    const date = value.toISOString();
    if (timeOnly) return date.slice(11, 19);
    return date.slice(11, 19) === "00:00:00" ? date.slice(0, 10) : date.slice(0, 19).replace("T", " ");
  }
  return formatCell(value);
}

function encodeTabCell(value: string) {
  return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function isExcelFile(file: File) {
  const fileName = file.name.toLowerCase();

  return fileName.endsWith(".xlsx") || fileName.endsWith(".xls");
}

function formatCell(value: unknown) {
  if (value instanceof Date) {
    return formatDateCell(value);
  }

  return `${value ?? ""}`.trim();
}

function formatDateCell(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");

  return `${year}/${month}/${day}`;
}

function trimTrailingEmptyCells(row: string[]) {
  let endIndex = row.length;

  while (endIndex > 0 && row[endIndex - 1] === "") {
    endIndex -= 1;
  }

  return row.slice(0, endIndex);
}
