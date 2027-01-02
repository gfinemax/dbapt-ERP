import {dayView,todayOf,type Snapshot} from "./model";

export function clockSummary(data:Snapshot) {
  const today=todayOf(data);
  const row=dayView(data,today);
  const label=row.end?"퇴근 완료":row.open?(row.state==="사무실"?"근무 중":row.state==="외근"?"외근 중":"휴게 중"):
    row.expected?"출근하기":row.off||"휴무";
  const untilTomorrow=Date.parse(today+"T00:00:00+09:00")+86400000-Date.parse(data.now);
  return {today,open:row.open,label,untilTomorrow};
}

export type ClockResponse=ReturnType<typeof clockSummary> & {data?:Snapshot};
