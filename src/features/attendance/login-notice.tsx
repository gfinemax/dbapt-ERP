"use client";

import {useEffect,useState} from "react";
import {X} from "lucide-react";
import s from "./quick-clock.module.css";

export default function LoginNotice({session,open}:{session:string;open:()=>void}) {
  const [show,setShow]=useState(false);
  useEffect(()=>{
    const timer=setTimeout(()=>{
      try {
        const key="erp-clock-notice";
        if(sessionStorage.getItem(key)===session) return;
        sessionStorage.setItem(key,session);
      } catch { /* A blocked storage area must not prevent a punch. */ }
      setShow(true);
    },300);
    const hide=setTimeout(()=>setShow(false),12000);
    return ()=>{clearTimeout(timer);clearTimeout(hide);};
  },[session]);
  if(!show) return null;
  return <div className={s.prompt} role="status">
    <span>오늘 출근 기록이 없습니다.</span>
    <button type="button" onClick={open}>출퇴근 열기</button>
    <button type="button" aria-label="출근 안내 닫기" onClick={()=>setShow(false)}><X size={16}/></button>
  </div>;
}
