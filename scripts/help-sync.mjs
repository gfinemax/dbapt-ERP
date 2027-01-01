import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import ts from "typescript";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const load = createJiti(import.meta.url, { alias: { "@": resolve(root, "src") } });
const { chapters, menus, recommendations, policyLinks } = load("../src/app/help/catalog.ts");
const { features, redirects } = load("../src/app/help/features.ts");
const { helpMenus } = load("../src/app/help/navigation.ts");
const { financeWorkspaceMenus } = load("../src/features/finance/finance-navigation.ts");
const { quickMenuEntries } = load("../src/features/finance/erp-quick-menu-catalog.ts");
const text = file => readFileSync(resolve(root,file),"utf8").replaceAll("\r\n","\n");
const digest = value => createHash("sha256").update(value).digest("hex").slice(0,20);
const stateFile = "src/app/help/coverage.json";
const guideFile = "docs/user-guide/FEATURES.md";
const posix = path => path.split(sep).join("/");
const pageFile = route => "src/app"+ (route==="/"?"":route)+"/page.tsx";
const pages = readdirSync(resolve(root,"src/app"),{ recursive:true }).map(posix)
  .filter(name=>/(^|\/)page\.tsx$/.test(name)).map(name=>"/"+name.replace(/(?:^|\/)page\.tsx$/,"")).sort();
const menu = menus(["ADMIN"]);
const docs = chapters.map(id=>text("docs/user-guide/"+id+".md"));
const sections = docs.map(doc=>doc.split(/^## /m).slice(1));
const anchorSet = new Set(sections.flatMap((rows,i)=>[chapters[i],...rows.map((_,n)=>chapters[i]+"-"+(n+1))]));
const knownViews = new Set([...helpMenus(true,true).map(m=>m.href),"/help?view=all"]);
const urls = new Set(features.map(f=>f.href));
const errors = [];
const requireValid = (valid,message)=>{ if (!valid) errors.push(message); };

function validateLink(href, origin) {
  if (/^https?:\/\//.test(href)) return;
  if (/^[\w-]+\.md(?:#|$)/.test(href)) {
    const [file,anchor] = href.split("#");
    requireValid(chapters.includes(file.slice(0,-3)) && (!anchor || (anchor.startsWith(file.slice(0,-3)+"-") && anchorSet.has(anchor))),origin+" → "+href);
    return;
  }
  if (href.startsWith("#")) {
    requireValid(anchorSet.has(href.slice(1)),origin+" → "+href);
    return;
  }
  const [route,anchor]=href.split("#");
  const id=new URL(route,"https://internal.invalid").searchParams.get("chapter");
  const valid = id ? route==="/help?chapter="+id && chapters.includes(id) &&
    (!anchor || (anchor.startsWith(id+"-") && anchorSet.has(anchor))) :
    !anchor && (urls.has(route) || knownViews.has(route) || redirects.has(route));
  requireValid(valid,origin+" → "+href);
}

for (const [label,n] of policyLinks)
  requireValid(sections[8]?.[n-1]?.startsWith(n+". "),label+" 절 연결 오류");
const routeNames = new Set();
for (const f of features) {
  const route = f.href.split("?")[0];
  requireValid(pages.includes(route),"존재하지 않는 화면 "+route);
  const url = new URL(f.href,"https://internal.invalid");
  url.searchParams.sort();
  requireValid(!routeNames.has(url.href),"중복 도움말 "+f.href);
  routeNames.add(url.href);
  requireValid(!!sections[f.chapter-1]?.[f.section-1]?.trim(),"설명서 절 누락 "+f.href);
  requireValid(f.title && f.steps.every(step=>step?.trim()),"내용 누락 "+f.href);
  validateLink(f.link,f.href);
}
for(const [from,to] of redirects) requireValid(pages.includes(from) && urls.has(to) && !urls.has(from),"이전 주소 연결 오류 "+from);
for(const page of pages) requireValid(urls.has(page)||redirects.has(page),"화면 도움말 누락 "+page);
const destinations = [
  ...menu.map(m=>m.href), ...helpMenus(true,true).map(m=>m.href),
  ...financeWorkspaceMenus.flatMap(w=>[w.href,...w.items.map(i=>i.href)]),
  ...quickMenuEntries.flatMap(m=>m.href?[m.href]:[]),
];
for (const href of new Set(destinations)) requireValid(urls.has(href),"메뉴 연결 누락 "+href);
for (const section of financeWorkspaceMenus) {
  const unique = new Set(section.items.map(m=>m.href+"|"+m.label));
  requireValid(unique.size===section.items.length,"중복 메뉴 "+section.label);
}
for(const file of ["src/components/approval-links.ts","src/components/approval-navigation.tsx","src/components/erp-shell.tsx"]) {
  for(const [,href] of text(file).matchAll(/(?:href=|href: |\[\s*"[^"\n]+",\s*)"(\/[^"]*)"/g)) validateLink(href,file);
}
for(const [i,doc] of [...docs,text("docs/user-guide/CHANGELOG.md")].entries()) {
  for(const [,href] of doc.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)) validateLink(href,chapters[i]??"변경 내역");
}
for(const roles of [[],["ADMIN","CLOSE"],["APPROVE"],["PAY"],["EXPENSE_EDIT"]])
  for(const [title,href] of recommendations(roles)) validateLink(href,title);
for(const file of ["src/app/help/overlay.tsx","src/app/help/page.tsx"]) {
  for(const [,href] of text(file).matchAll(/href="(\/[^"]*)"/g)) validateLink(href,file);
  for(const [,ch,n] of text(file).matchAll(/chapterLink\((\d+),\s*(\d+)\)/g))
    requireValid(!!sections[Number(ch)-1]?.[Number(n)-1],file+" 절 누락 "+ch+"."+n);
}
if(errors.length) {
  console.error("도움말 연결 검사 실패\n"+errors.map(e=>" - "+e).join("\n"));
  process.exit(1);
}

// Follow imports from each page, including lazy components. Hash normalized text,
// never paths outside the project, server data, secrets or generated files.
const files = new Map();
function dependencies(filename, seen) {
  if(seen.has(filename)) return;
  seen.add(filename);
  if(!files.has(filename)) {
    const code=text(filename);
    const deps=new Set();
    for(const {fileName:specifier} of ts.preProcessFile(code,true,true).importedFiles) {
      if(!specifier.startsWith(".") && !specifier.startsWith("@/")) continue;
      const base=specifier.startsWith("@/") ? resolve(root,"src",specifier.slice(2)) : resolve(root,dirname(filename),specifier);
      for(const suffix of [".tsx",".ts","/index.tsx","/index.ts"]) {
        const candidate=posix(relative(root,base+suffix));
        if(!candidate.startsWith("src/") || !existsSync(base+suffix)) continue;
        // The shell and help tools have their own catalog and should not invalidate every page.
        if(candidate!=="src/components/erp-shell.tsx" && !candidate.startsWith("src/app/help/")) deps.add(candidate);
        break;
      }
    }
    files.set(filename,{hash:digest(code),deps});
  }
  for(const child of files.get(filename).deps) dependencies(child,seen);
}
const implementation = new Map();
for (const page of pages) {
  const seen=new Set();
  dependencies(pageFile(page),seen);
  implementation.set(page,digest([...seen].sort().map(f=>f+":"+files.get(f).hash).join("\n")));
}
const before=existsSync(resolve(root,stateFile)) ? JSON.parse(text(stateFile)) : null;
const now=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"});
const review=new Set(process.argv.filter(arg=>arg.startsWith("--review=")).map(arg=>arg.slice(9)));
for (const href of review) if(!urls.has(href) || !process.argv.includes("--sync")) throw Error("확인할 화면 주소를 검토하세요. "+href);
const state={pages:pages.length,menus:menu.length,aliases:redirects.size,features:{},changes:before?.changes??[]};
const changes=[];
let markdown="# 기능별 빠른 안내\n\n화면에 표시되는 메뉴는 권한에 따라 다릅니다.\n";
for(const f of features) {
  const m=menu.find(item=>item.href===f.href);
  const source=implementation.get(f.href.split("?")[0]);
  const section=sections[f.chapter-1][f.section-1].trim();
  const heading=section.split("\n")[0];
  const help=digest(JSON.stringify([f,m?.path,section]));
  const old=before?.features[f.href];
  const changed=!!old && source!==old.source;
  const updated=!!old && help!==old.help;
  const pending=!review.has(f.href) && (!!old && old.heading!==heading || !updated && !!(changed || old?.pending));
  const action=!old?"추가":old.title!==f.title?"이름 변경":updated?"안내 변경":"";
  const date=(action || changed || review.has(f.href))?now:old.date;
  state.features[f.href]={title:f.title,source,help,date,pending,heading};
  if(before && action) changes.push({href:f.href,title:f.title,action});
  markdown+="\n## "+f.title+"\n\n";
  if(m) markdown+="메뉴 경로　"+m.path+" › ["+m.title+"]("+m.href+")\n\n";
  markdown+=f.steps.map((s,i)=>(i+1)+". "+s).join("\n")+"\n\n[관련 절차 · "+heading+"]("+f.link+")\n";
}
for (const [href,old] of Object.entries(before?.features??{})) {
  if (!urls.has(href)) changes.push({href,title:old.title,action:"제거"});
}
if(changes.length) state.changes=[{date:now,id:digest(JSON.stringify([now,changes,state.features])),items:changes},...state.changes].slice(0,40);
const outputs=[[guideFile,markdown],[stateFile,JSON.stringify(state,null,2)+"\n"]];
let stale=false;
for (const [file,content] of outputs) {
  if(existsSync(resolve(root,file)) && text(file)===content) continue;
  if(process.argv.includes("--check")) { console.error(file+" 갱신 필요. npm run help:sync"); stale=true; }
  else writeFileSync(resolve(root,file),content);
}
const pending=Object.entries(state.features).filter(([,f])=>f.pending).map(([href])=>href);
console.log("화면 %d개 · 메뉴 %d개 · 안내 %d개 · 변경 %d개 · 검토 %d개",pages.length,menu.length,features.length,changes.length,pending.length);
if(pending.length) console.warn("안내 검토 필요",pending.join(", "));
if(stale) process.exitCode=1;
