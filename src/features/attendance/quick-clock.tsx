"use client";

import {lazy,Suspense,useEffect,useReducer,useState} from "react";
import {attendanceChanged,beforeLogout,subscribeToChanges} from "./attendance-events";
import type {ClockResponse} from "./clock-summary";
import s from "./quick-clock.module.css";

const ClockPanel=lazy(()=>import("./clock-panel"));

const LoginNotice=lazy(()=>import("./login-notice"));

export default function QuickClock({accountKey}:{accountKey:string}) {
  const [state,setState]=useState<ClockResponse|null>();
  const [error,setError]=useState(false);
  const [panel,setPanel]=useState<{logout?:()=>void}>();
  const [revision,reload]=useReducer((value:number)=>value+1,0);

  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/attendance/clock"+(panel?"?details=1":""),{
      cache:"no-store",headers:{"X-ERP-Account":accountKey},
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
    }).then(res=>{
      if([204,401,403].includes(res.status)) return null;
      if(!res.ok) throw new Error();
      return res.json() as Promise<ClockResponse>;
    }).then(next=>{
      if(controller.signal.aborted) return;
      setError(false);
      setState(next);
      if(!next) setPanel(undefined);
    }).catch(()=>{if(!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[accountKey,panel,revision]);
  useEffect(()=>{
    const controller=new AbortController();
    const options={signal:controller.signal};
    const unsubscribe=subscribeToChanges(reload);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)reload();},options);
    window.addEventListener(attendanceChanged,reload,options);
    if(state?.open) window.addEventListener(beforeLogout,event=>{
      event.preventDefault();
      setPanel({logout:(event as CustomEvent<()=>void>).detail});
    },options);
    return ()=>{
      unsubscribe();
      controller.abort();
    };
  },[state?.open]);
  useEffect(()=>{
    if(!state) return;
    const timer=setTimeout(reload,Math.max(state.untilTomorrow,0)+500);
    return ()=>clearTimeout(timer);
  },[state,reload]);

  if(state===null) return null;
  const label=!error && state?state.label:"출퇴근";
  const close=()=>{setPanel(undefined);setState(old=>old?{...old,data:undefined}:old);};
  const show=()=>setPanel({});
  return <div className={s.launcher}>
    <button type="button" className={s.trigger} aria-label={"출퇴근 · "+label}
      aria-haspopup="dialog" aria-expanded={!!panel} data-state={label} onClick={show}>
      {label}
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
