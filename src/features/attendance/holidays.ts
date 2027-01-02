import lunarDates from "./lunar-dates.json";

export const FIRST_MONTH = "2000-01";
export const LAST_MONTH = "2099-12";
export const ATTENDANCE_START = "2027-01-01";
export const PUBLISHED_THROUGH = 2027;

// Each row holds lunar 1/1, 4/8 and 8/15 (regular months) converted to Korean
// civil dates using ICU Dangi. Keep results identical on browsers without Dangi.
// Calendar references: https://astro.kasi.re.kr/life/post/calendardata
const lunar: Record<number, string[]> = lunarDates;
const years = new Map<number, Map<string, string>>();
const dayOfWeek = (day: string) => new Date(day).getUTCDay();
const shift = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);

// Non-recurring holidays and past elections, including early elections.
const exceptions: Record<string, string> = {
  "2000-04-13": "국회의원선거", "2002-06-13": "지방선거", "2002-07-01": "임시공휴일",
  "2002-12-19": "대통령선거", "2004-04-15": "국회의원선거", "2006-05-31": "지방선거",
  "2007-12-19": "대통령선거", "2008-04-09": "국회의원선거", "2010-06-02": "지방선거",
  "2012-04-11": "국회의원선거", "2012-12-19": "대통령선거", "2014-06-04": "지방선거",
  "2015-08-14": "임시공휴일", "2016-04-13": "국회의원선거", "2016-05-06": "임시공휴일",
  "2017-05-09": "대통령선거", "2017-10-02": "임시공휴일", "2018-06-13": "지방선거",
  "2020-04-15": "국회의원선거", "2020-08-17": "임시공휴일", "2022-03-09": "대통령선거",
  "2022-06-01": "지방선거", "2023-10-02": "임시공휴일", "2024-04-10": "국회의원선거",
  "2024-10-01": "국군의 날 · 임시공휴일", "2025-01-27": "임시공휴일", "2025-06-03": "대통령선거",
  "2026-06-03": "지방선거",
};

function buildCalendar(year: number) {
  // 관공서의 공휴일에 관한 규정 제2·3조 및 연도별 시행일
  // https://www.law.go.kr/LSW/lsInfoP.do?lsId=002404
  const names = new Map<string, string>();
  const substitutes = new Set<string>();
  const date = (md: string) => year + "-" + md;
  function add(day: string, name: string, substituteFrom?: number, festival = false) {
    const existing = names.get(day);
    names.set(day, existing ? existing + " · " + name : name);
    if (!substituteFrom || year < substituteFrom) return;
    const dow = dayOfWeek(day);
    if (dow === 0 || (dow === 6 && !festival) || (existing && dow !== 6)) substitutes.add(day);
  }

  add(date("01-01"), "새해");
  add(date("03-01"), "삼일절", 2022);
  if (year <= 2005) add(date("04-05"), "식목일");
  if (year >= 2026) add(date("05-01"), "노동절", 2026);
  add(date("05-05"), "어린이날", 2014);
  add(date("06-06"), "현충일");
  if (year <= 2007 || year >= 2026) add(date("07-17"), "제헌절", 2026);
  add(date("08-15"), "광복절", 2021);
  add(date("10-03"), "개천절", 2021);
  if (year >= 2013) add(date("10-09"), "한글날", 2021);
  add(date("12-25"), "성탄절", 2023);

  const [seollal, buddha, chuseok] = lunar[year].map(date);
  add(buddha, "부처님오신날", 2023);
  for (const delta of [-1, 0, 1]) {
    add(shift(seollal, delta), delta ? "설 연휴" : "설날", 2014, true);
    add(shift(chuseok, delta), delta ? "추석 연휴" : "추석", 2014, true);
  }
  for (const [day, name] of Object.entries(exceptions)) {
    if (day.startsWith(year + "-")) add(day, name);
  }
  // A single collision (e.g. 2025-05-05) creates one day off. Different
  // holidays seeking the same day move forward to the next available weekday.
  for (const day of [...substitutes].sort()) {
    let next = shift(day, 1);
    while (names.has(next) || [0, 6].includes(dayOfWeek(next))) next = shift(next, 1);
    names.set(next, "대체공휴일");
  }

  // 공직선거법 제34조 https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1027660375
  // Project regular terms only. An announced replacement supersedes the projection.
  function election(name: string, termEnd: string, lead: number) {
    if (Array.from(names.values()).includes(name)) return;
    const from = shift(date(termEnd), -lead);
    let day = shift(from, (3 - dayOfWeek(from) + 7) % 7);
    if ([-1, 0, 1].some(delta => names.has(shift(day, delta)))) day = shift(day, 7);
    add(day, name);
  }
  if (year >= 2028 && year % 4 === 0) election("국회의원선거", "05-29", 50);
  if (year >= 2030 && year % 4 === 2) election("지방선거", "06-30", 30);
  if (year >= 2030 && year % 5 === 0) election("대통령선거", "06-03", 70);
  return names;
}

export function koreanHoliday(day: string): string | undefined {
  const year = Number(day.slice(0, 4));
  if (!lunar[year]) return undefined;
  let calendar = years.get(year);
  if (!calendar) {
    calendar = buildCalendar(year);
    years.set(year, calendar);
  }
  return calendar.get(day);
}
