import { createHash } from "node:crypto";
import { expenseDb } from "@/features/finance/expense-authorization";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import { menus, canReadExpenses } from "./catalog";
import { chapter } from "./repository";
import coverage from "./coverage.json";
import { guidePath } from "./navigation";

export type NewsItem = { id:string; date:string; title:string; description:string; href?:string; unread:boolean };
type Change = {date:string; id:string; items:{href:string;title:string;action:string}[]};

export function featureNews(changes:Change[], actor:ReimbursementMember) {
  const allowed=new Set(menus(actor.permissions).map(m=>m.href));
  const admin=actor.permissions.includes("ADMIN");
  return changes.flatMap(change=>change.items.flatMap(item=>{
    if(!admin && !allowed.has(item.href)) return [];
    return [{
      id:"feature-"+change.id+"-"+hash(item.href), date:change.date,
      title:item.title+" · "+item.action,
      description:item.action==="제거"?"기존 화면의 안내를 종료했습니다.":"기능별 사용법에서 최신 절차를 확인하세요.",
      href:allowed.has(item.href) ? "/help?view=manual&feature="+featureAnchor(item.href)+"#"+featureAnchor(item.href) : undefined,
    }];
  }));
}

function hash(s:string) {return createHash("sha256").update(s).digest("hex").slice(0,20);}
export function featureAnchor(href:string) {return "feature-"+hash(href);}

export async function newsFor(actor:ReimbursementMember):Promise<NewsItem[]> {
  const org=actor.organization_id;
  const db=expenseDb().schema("finance");
  const [log,reads,topics,guides]=await Promise.all([
    chapter("CHANGELOG"),
    db.from("help_update_reads").select("update_key").eq("organization_id",org).eq("actor_id",actor.user_id),
    db.from("help_revisions").select("topic,revision,title,category,created_at").eq("organization_id",org)
      .eq("published",true).order("created_at",{ascending:false}).limit(100),
    canReadExpenses(actor.permissions) ? db.from("operating_guide_revisions").select("budget_id,revision,created_at")
      .eq("organization_id",org).order("created_at",{ascending:false}).limit(100) : {data:[],error:null},
  ]);
  if(reads.error || topics.error || guides.error) throw new Error("업데이트 조회 실패");
  const seen=new Set(reads.data.map(r=>r.update_key));
  const items=[
    ...log.sections.filter(s=>s.title>="2027-01-01").map(s=>({
      id:"release-"+hash(s.title+s.body.trim()),date:s.title,title:"프로그램 업데이트",
      description:s.body.trim().replace(/^- /gm,"• ").replaceAll("**","").replaceAll("`",""),
    })),
    ...featureNews(coverage.changes,actor),
    ...topics.data.filter((r,i,all)=>i===all.findIndex(x=>x.topic===r.topic)).map(r=>({
      id:"topic-"+r.topic+"-"+r.revision,title:r.title,date:r.created_at,
      description:r.category==="faq"?"자주 묻는 질문이 게시됐습니다.":"업무 처리기준이 게시됐습니다.",
      href:"/help?view="+r.category+"#topic-"+r.topic,
    })),
    ...guides.data.filter((r,i,all)=>i===all.findIndex(x=>x.budget_id===r.budget_id)).map(r=>({
      id:"guide-"+r.budget_id+"-"+r.revision,title:"운영비 사용 매뉴얼",date:r.created_at,
      description:"예산항목의 사용 안내가 변경됐습니다. "+r.revision+"차 설명을 확인하세요.",
      href:guidePath+"?id="+r.budget_id,
    })),
  ];
  return items.map(item=>({...item,unread:!seen.has(item.id)})).sort((a,b)=>b.date.localeCompare(a.date));
}
