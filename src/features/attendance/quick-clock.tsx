"use client";

import {Clock3} from "lucide-react";
import {lazy,Suspense,useCallback,useEffect,useState} from "react";
import {attendanceChanged,beforeLogout,subscribeToChanges} from "./attendance-events";
import type {ClockResponse} from "./clock-summary";
import s from "./quick-clock.module.css";

const ClockPanel=lazy(()=>import("./clock-panel"));

const LoginNotice=lazy(()=>import("./login-notice"));

export default function QuickClock({accountKey}:{accountKey:string}) {
  const [state,setState]=useState<ClockResponse|null>();
  const [error,setError]=useState(false);
  const [panel,setPanel]=useState<{logout?:()=>void}>();
  const [revision,setRevision]=useState(0);
  const reload=useCallback(()=>setRevision(n=>n+1),[]);

  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/attendance/clock"+(panel?"?details=1":""),{
      cache:"no-store",credentials:"same-origin",headers:{"X-ERP-Account":accountKey},
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
    }).then(async res=>{
      if([204,401,403].includes(res.status)) return null;
      if(!res.ok) throw new Error();
      return await res.json() as ClockResponse;
    }).then(next=>{
      if(controller.signal.aborted) return;
      setError(false);
      setState(next);
      if(!next) setPanel(undefined);
    }).catch(()=>{if(!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[accountKey,panel,revision]);
  useEffect(()=>{
    const visible=()=>{if(!document.hidden)reload();};
    const unsubscribe=subscribeToChanges(reload);
    document.addEventListener("visibilitychange",visible);
    window.addEventListener(attendanceChanged,reload);
    return ()=>{
      unsubscribe();
      document.removeEventListener("visibilitychange",visible);
      window.removeEventListener(attendanceChanged,reload);
    };
  },[reload]);
  useEffect(()=>{
    if(!state) return;
    const timer=setTimeout(reload,Math.max(state.untilTomorrow,0)+500);
    return ()=>clearTimeout(timer);
  },[state,reload]);

  useEffect(()=>{
    if(!state?.open) return;
    function confirm(event:Event){
      event.preventDefault();
      setPanel({logout:(event as CustomEvent<()=>void>).detail});
    }
    window.addEventListener(beforeLogout,confirm);
    return ()=>window.removeEventListener(beforeLogout,confirm);
  },[state?.open]);

  if(state===null) return null;
  const label=!error && state?state.label:"출퇴근";
  const close=()=>{setPanel(undefined);setState(old=>old?{...old,data:undefined}:old);};
  const show=()=>setPanel({});
  return <div className={s.launcher}>
    <button type="button" className={s.trigger} title={"출퇴근 · "+label} aria-label={"출퇴근 · "+label}
      aria-haspopup="dialog" aria-expanded={!!panel} data-state={label} onClick={show}>
      <Clock3 size={17} aria-hidden/><span>{label}</span>
    </button>
    {state && label==="출근하기" && !panel && <Suspense fallback={null}>
      <LoginNotice key={state.today} session={accountKey+state.today} open={show}/>
    </Suspense>}
    {panel && <Suspense fallback={<span role="status" className={s.prompt}>출퇴근 여는 중…</span>}>
      <ClockPanel data={state?.data} error={error} close={close} reload={reload}
        proceed={panel.logout?()=>{close();panel.logout?.();}:undefined}/>
    </Suspense>}
  </div>;
}
