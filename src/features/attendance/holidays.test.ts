import { describe, expect, it } from "vitest";
import { koreanHoliday } from "./holidays";
import lunarDates from "./lunar-dates.json";
import { dates, dayView, monthReport, planFor, reminders, type Snapshot } from "./model";
import { prepare } from "./commands";

const data: Snapshot = {
  me:"mine", start:"09:00", name:"직원", version:0, events:[], now:"2028-10-06T11:00:00+09:00",
};

describe("한국 공휴일 달력", () => {
  it("covers every supported year and uses regular Korean lunar months", () => {
    const dangi = new Intl.DateTimeFormat("ko-KR-u-ca-dangi", {
      timeZone:"Asia/Seoul", month:"numeric", day:"numeric",
    });
    expect(dangi.resolvedOptions().calendar).toBe("dangi");
    expect(Object.keys(lunarDates)).toHaveLength(100);
    for (let year=2000; year<=2099; year++) {
      const anchors = lunarDates[String(year) as keyof typeof lunarDates];
      expect(anchors.map(md=>dangi.format(new Date(year+"-"+md)))).toEqual(["1. 1.", "4. 8.", "8. 15."]);
      expect(koreanHoliday(year+"-"+anchors[0])).toContain("설날");
      expect(koreanHoliday(year+"-"+anchors[1])).toContain("부처님오신날");
      expect(koreanHoliday(year+"-"+anchors[2])).toContain("추석");
      expect(koreanHoliday(year+"-12-25")).toBe("성탄절");
    }
  });
  it("handles past changes, temporary holidays and overlapping names", () => {
    expect(koreanHoliday("2005-04-05")).toBe("식목일");
    expect(koreanHoliday("2006-04-05")).toBeUndefined();
    expect(koreanHoliday("2012-10-09")).toBeUndefined();
    expect(koreanHoliday("2021-08-16")).toBe("대체공휴일");
    expect(koreanHoliday("2024-10-01")).toContain("임시공휴일");
    expect(koreanHoliday("2025-01-27")).toBe("임시공휴일");
    expect(koreanHoliday("2025-05-05")).toBe("어린이날 · 부처님오신날");
    expect(koreanHoliday("2025-05-06")).toBe("대체공휴일");
    expect(koreanHoliday("2025-05-07")).toBeUndefined();
    expect(koreanHoliday("2025-07-17")).toBeUndefined();
    expect(koreanHoliday("2026-07-17")).toBe("제헌절");
    expect(koreanHoliday("2026-05-01")).toBe("노동절");
    expect(koreanHoliday("2026-09-28")).toBeUndefined();
  });
  it("preserves 2027 and projects substitutes and scheduled election days", () => {
    const days=Array.from({length:12},(_,i)=>dates("2027-"+String(i+1).padStart(2,"0"))).flat();
    expect(days.filter(koreanHoliday)).toHaveLength(24);
    expect(days.filter(d=>koreanHoliday(d)||new Date(d).getUTCDay()===0)).toHaveLength(72);
    expect(koreanHoliday("2027-06-07")).toBeUndefined();
    expect(koreanHoliday("2027-05-03")).toBe("대체공휴일");
    expect(koreanHoliday("2028-01-03")).toBeUndefined();
    expect(koreanHoliday("2028-04-12")).toBe("국회의원선거");
    expect(koreanHoliday("2028-10-03")).toBe("개천절 · 추석");
    expect(koreanHoliday("2028-10-05")).toBe("대체공휴일");
    expect(koreanHoliday("2030-03-27")).toBe("대통령선거");
    expect(koreanHoliday("2030-06-12")).toBe("지방선거");
  });
  it("keeps pre-launch months read-only and excludes holidays from missing hours and leave", () => {
    expect(monthReport(data,"2026-12").summary).toMatchObject({expected:0, missing:0});
    expect(()=>prepare(data,{day:"2026-12-23",op:"leave",detail:{type:"연차"}})).toThrow(/날짜/);
    expect(dayView(data,"2028-10-05")).toMatchObject({expected:0,problem:""});
    expect(reminders(data).filter(r=>r.day.startsWith("2028-10"))).toHaveLength(0);
    expect(()=>prepare(data,{day:"2028-10-05",op:"leave",detail:{type:"연차"}})).toThrow(/근무일/);
    expect(planFor({...data,events:[{day:"2028-10-05",op:"flex",detail:{type:"근무"},seq:1,at:data.now}]},
      "2028-10-05")).toMatchObject({holiday:"대체공휴일",active:true});
  });
});
