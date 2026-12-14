import type { Member } from "@/features/members/member-data";

export type PeopleOnMembersTableParams = Record<string, string | string[] | undefined>;

export type PeopleOnMembersTableResponse = {
  filters?: unknown;
  pagination?: PeopleOnMembersPagination;
  rows: Member[];
};

export type PeopleOnMembersPagination = {
  hasNext: boolean;
  hasPrevious: boolean;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
};

type PeopleOnFetchResponse = Pick<Response, "json" | "ok" | "status">;
type Fetcher = (input: string, init?: RequestInit) => Promise<PeopleOnFetchResponse>;

type PeopleOnClientOptions = {
  env?: Record<string, string | undefined>;
  fetcher?: Fetcher;
  timeoutMs?: number;
};

type PeopleOnMemberRow = Record<string, unknown>;

const DEFAULT_MEMBERS_TABLE_URL = "http://localhost:3001/api/members/table";
// peopleON builds a unified snapshot even for a single-row count request.
const DEFAULT_MEMBERS_TABLE_TIMEOUT_MS = 15_000;
const passthroughParams = ["q", "page", "pageSize", "sort", "order", "role", "tier", "status", "rel", "tag"];

function membersTableTimeoutMs(options: PeopleOnClientOptions, env: Record<string, string | undefined>) {
  const configured = options.timeoutMs ?? Number(env.PEOPLEON_MEMBERS_TIMEOUT_MS);
  return Number.isFinite(configured)
    ? Math.min(Math.max(Math.trunc(configured), 250), 20_000)
    : DEFAULT_MEMBERS_TABLE_TIMEOUT_MS;
}

function readString(row: PeopleOnMemberRow, keys: string[], fallback = "") {
  for (const key of keys) {
    const value = row[key];

    if (typeof value === "string" && value.trim()) {
      return value;
    }

    if (typeof value === "number") {
      return String(value);
    }
  }

  return fallback;
}

function readStatus<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function mapPeopleOnMemberRow(row: PeopleOnMemberRow): Member {
  const memberNo = readString(row, ["memberNo", "member_no", "memberNumber", "member_number", "certificate_display", "code"], "미지정");
  const name = readString(row, ["name", "memberName", "member_name"], "이름 미지정");
  const paymentStatus = readStatus(readString(row, ["paymentStatus", "payment_status", "payment"]), ["완료", "미납", "연체"], "미납");
  const documentStatus = readStatus(readString(row, ["documentStatus", "document_status", "document"]), ["완료", "미비", "검토"], "검토");
  const contractStatus = readStatus(readString(row, ["contractStatus", "contract_status", "contract"]), ["정상", "검토"], "검토");

  return {
    source: "peopleON",
    address: readString(row, ["address", "address_legal", "addr"], "주소 미지정"),
    contractStatus,
    documentStatus,
    id: readString(row, ["id", "memberId", "member_id"], memberNo),
    integrationStatus: readStatus(readString(row, ["integrationStatus", "integration_status", "rel"]), ["정상", "충돌"], "정상"),
    joinedAt: readString(row, ["joinedAt", "joined_at", "joinDate", "join_date"], "-"),
    memberNo,
    memo: readString(row, ["memo", "note"], "peopleON API에서 조회한 조합원입니다."),
    name,
    paymentStatus,
    phone: readString(row, ["phone", "mobile", "contact", "tel"], "-"),
    recentDocument: {
      label: readString(row, ["recentDocumentLabel", "recent_document_label"], "최근 서류"),
      status: documentStatus,
    },
    recentPayment: {
      amount: readString(row, ["recentPaymentAmount", "recent_payment_amount"], "-"),
      label: readString(row, ["recentPaymentLabel", "recent_payment_label"], "최근 납부"),
      paidAt: readString(row, ["recentPaymentPaidAt", "recent_payment_paid_at"], "-"),
    },
    status: readStatus(readString(row, ["status", "memberStatus", "member_status"]), ["정상", "검토중", "탈퇴/승계"], "정상"),
    unit: readString(row, ["unit", "unit_group", "dongHo", "dong_ho", "household", "room"], "배정전"),
  };
}

function buildPeopleOnUrl(baseUrl: string, params: PeopleOnMembersTableParams) {
  const url = new URL(baseUrl);

  for (const key of passthroughParams) {
    const value = params[key];

    if (Array.isArray(value)) {
      for (const item of value) {
        if (item) url.searchParams.append(key, item);
      }
      continue;
    }

    if (value) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

function readNumber(row: PeopleOnMemberRow, keys: string[], fallback: number) {
  for (const key of keys) {
    const value = row[key];

    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);

      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }

  return fallback;
}

function readBoolean(row: PeopleOnMemberRow, keys: string[], fallback: boolean) {
  for (const key of keys) {
    const value = row[key];

    if (typeof value === "boolean") {
      return value;
    }
  }

  return fallback;
}

function mapPeopleOnPagination(value: unknown): PeopleOnMembersPagination | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const source = value as PeopleOnMemberRow;
  const page = readNumber(source, ["page"], 1);
  const pageSize = readNumber(source, ["pageSize", "page_size"], 50);
  const totalCount = readNumber(source, ["totalCount", "total_count", "total"], NaN);
  if (!Number.isSafeInteger(totalCount) || totalCount < 0) return undefined;
  const totalPages = readNumber(source, ["totalPages", "total_pages"], Math.max(1, Math.ceil(totalCount / pageSize)));

  return {
    hasNext: readBoolean(source, ["hasNext", "has_next"], page < totalPages),
    hasPrevious: readBoolean(source, ["hasPrevious", "has_previous"], page > 1),
    page,
    pageSize,
    totalCount,
    totalPages,
  };
}

export async function fetchPeopleOnMembersTable(
  params: PeopleOnMembersTableParams = {},
  options: PeopleOnClientOptions = {},
): Promise<PeopleOnMembersTableResponse | null> {
  const env = options.env ?? process.env;
  const apiKey = (env.PEOPLEON_MEMBERS_API_KEY ?? env.PEOPLEON_API_KEY)?.trim();

  if (!apiKey) {
    return null;
  }

  const fetcher: Fetcher = options.fetcher ?? fetch;
  const url = buildPeopleOnUrl(env.PEOPLEON_MEMBERS_TABLE_URL ?? DEFAULT_MEMBERS_TABLE_URL, params);
  const response = await fetcher(url, {
    cache: "no-store",
    redirect: "error",
    headers: {
      "X-API-Key": apiKey,
    },
    signal: AbortSignal.timeout(membersTableTimeoutMs(options, env)),
  });

  if (!response.ok) {
    throw new Error(`peopleON members table API failed: ${response.status}`);
  }

  const payload = await response.json();
  const rows = Array.isArray(payload?.rows) ? payload.rows.map(mapPeopleOnMemberRow) : [];

  return {
    filters: payload?.filters,
    pagination: mapPeopleOnPagination(payload?.pagination),
    rows,
  };
}
