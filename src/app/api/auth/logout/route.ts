import { NextResponse } from "next/server";
import { reimbursementCookie } from "@/features/finance/reimbursement-auth";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if ((origin && origin !== new URL(request.url).origin) || (fetchSite && fetchSite !== "same-origin")) {
    return new NextResponse(null, { status: 403 });
  }

  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: "/", "Cache-Control": "no-store" },
  });
  response.cookies.delete(reimbursementCookie);
  return response;
}
