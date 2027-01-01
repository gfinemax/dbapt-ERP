import { readFile } from "node:fs/promises";
import path from "node:path";
import { expenseDb } from "@/features/finance/expense-authorization";
import { readManual } from "@/app/basic-info/operating-guide/reader";
import { keywords, needsReview } from "@/app/basic-info/operating-guide/model";
import { features } from "./features";
import { guidePath } from "./navigation";
import { canReadExpenses, chapters, chapterLink, menus, terms, type Result } from "./catalog";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";

export async function chapter(id: string) {
  if (!chapters.includes(id) && id !== "CHANGELOG") throw new Error("등록되지 않은 문서입니다.");
  const source = await readFile(path.join(process.cwd(),"docs/user-guide", id + ".md"), "utf8");
  const [heading,...lines] = source.trim().split(/\r?\n/);
  const [intro,...parts] = lines.join("\n").replace(/\]\((\d\d-[a-z-]+)\.md\)/g,"](/help?chapter=$1)").split(/^## /m);
  const sections = parts.map((part,i) => ({
    anchor: id + "-" + (i+1), title: part.split("\n")[0], body: part.slice(part.indexOf("\n")+1),
  }));
  return { id, title: heading.replace(/^#\s+/,""), intro, sections };
}

export type Revision = {
  topic: string; revision: number; category: "faq" | "policy"; title: string; body: string;
  published: boolean; reason: string; author_name: string; created_at: string;
};

export async function revisions(org: string, editing = false): Promise<Revision[]> {
  let query = expenseDb().schema("finance").from("help_revisions")
    .select("topic,revision,category,title,body,published,reason,author_name,created_at").eq("organization_id",org);
  if (!editing) query = query.eq("published",true);
  const { data,error } = await query.order("revision",{ascending:false});
  if (error) throw new Error("도움말 이력을 확인할 수 없습니다.");
  if (editing) return data;
  const seen=new Set<string>();
  return data.filter(row=>{
    if (seen.has(row.topic)) return false;
    seen.add(row.topic);
    return true;
  });
}

export async function indexFor(actor: ReimbursementMember) {
  const [articles, extra, operating] = await Promise.all([
    Promise.all(chapters.map(chapter)),
    revisions(actor.organization_id).catch(()=>null),
    canReadExpenses(actor.permissions) ? readManual().then(result=>result.entries).catch(()=>null) : [],
  ]);
  const items: Result[] = menus(actor.permissions);
  for (const item of items) {
    const feature=features.find(f=>f.href===item.href);
    if(feature) item.keywords=[item.keywords,...feature.steps].join(" ");
  }
  for (const row of operating ?? []) {
    items.push({title:row.title,keywords:keywords(row),group:"운영비 계정",
      path:[row.year+"년",row.standalone?"예산 미연결":needsReview(row)?"검토 필요":"운영비",...row.accounts.filter(name=>name!==row.title),row.code].filter(Boolean).join(" · "),
      href:guidePath+"?year="+row.year+"&id="+encodeURIComponent(row.id)});
  }
  articles.forEach(({title,sections},index)=>{
    const group = index===8 ? "업무 처리기준" : index===7 ? "자주 묻는 질문" : "프로그램 사용법";
    items.push({ title, group, href:chapterLink(index+1) });
    sections.forEach(({title: heading,body},i)=>{
      const keywords = /취소·환불/.test(heading) ? "잘못결재 전표수정 정정" : /초안 일괄/.test(heading) ? "상신안됨" : "";
      items.push({ title:heading, group, href:chapterLink(index+1,i+1), path:title, keywords:keywords+" "+body.slice(0,180) });
    });
  });
  for (const [i,[title,keywords]] of terms.entries())
    items.push({ title, keywords, group:"용어사전", href:"/help?view=terms#term-"+i });
  for (const row of extra ?? [])
    items.push({title:row.title, keywords:row.body.slice(0,240), group:row.category==="faq"?"자주 묻는 질문":"업무 처리기준",
      href:"/help?view="+row.category+"#topic-"+row.topic});
  return { items, incomplete: !extra || !operating };
}

export async function feedbackSummary(org: string) {
  const {data,error} = await expenseDb().schema("finance").from("help_feedback").select("kind,subject,helpful").eq("organization_id",org);
  if (error) throw new Error("통계를 불러올 수 없습니다.");
  const counts = new Map<string,number>();
  for (const row of data) {
    const key = (row.kind==="suggestion" ? "검색어 제안 · " : row.helpful ? "도움됨 · " : "보완 필요 · ") + row.subject;
    counts.set(key,(counts.get(key)??0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1]);
}
