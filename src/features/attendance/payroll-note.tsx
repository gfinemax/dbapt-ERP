"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {myAttendanceSummary} from "@/app/attendance/actions";
import {duration,type Summary} from "./model";

export function PayrollNote({person,month}:{person:string;month:string}) {
  const [state,setState]=useState<Summary|null|"error">();
  useEffect(()=>{
    let active=true;
    myAttendanceSummary(person,month).then(s=>{if(active)setState(s);}).catch(()=>{if(active)setState("error");});
    return ()=>{active=false;};
  },[person,month]);
  return <small>내 근태 · {state==="error"?"조회 실패":state===undefined?"조회 중":state===null?"마감 전":
    state.worked+"일 · 본인 확정 "+duration(state.accepted)+" · 연차 "+state.used+"일"}
    {" · "}<Link href={"/attendance?tab=close&day="+month+"-01"}>근태 확인</Link> · 급여액 변동 없음</small>;
}
