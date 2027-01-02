import { attendanceContext, readAttendance } from "@/features/attendance/repository";
import { koreaDate } from "@/features/finance/reimbursement-domain";
import { clockSummary } from "@/features/attendance/clock-summary";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const ctx = await attendanceContext();
    // Ignore a stale page after a login change in another tab.
    const key = ctx.args.p_org + ":" + ctx.args.p_actor;
    if (request.headers.get("X-ERP-Account") !== key) return new Response(null, { status:403, headers });
    const data = await readAttendance(ctx, Number(koreaDate().slice(0,4)), "widget");
    if (!data) return new Response(null, { status:204, headers });
    const summary = clockSummary(data);
    if (!new URL(request.url).searchParams.has("details")) return Response.json(summary,{headers});

    // The quick clock needs the time intervals and schedules, never personal notes.
    const events = data.events.filter(e=>e.op!=="grant").map(e => ({
      ...e, detail:{...e.detail,reason:undefined},
    }));
    return Response.json({...summary,data:{...data,events}}, {headers});
  } catch {
    return new Response(null, { status:503, headers });
  }
}
