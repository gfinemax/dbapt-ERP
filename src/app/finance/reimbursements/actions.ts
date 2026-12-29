"use server";

import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { measureServerRead } from "@/lib/measure-server-read";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { reimbursementCookie, requireReimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { reimbursementCommand, reimbursementDb } from "@/features/finance/reimbursement-repository";
import { getSupabaseServerConfig } from "@/lib/supabase/config";
import { hasReimbursementPermission, hasReimbursementStaffAccess } from "@/features/finance/reimbursement-domain";
import { normalizeEvidenceVendorFields, type EvidenceOcrData } from "@/features/finance/expense-evidence";
import { extractExpenseEvidenceFile } from "@/features/finance/expense-evidence-ocr.server";
import { extractExpenseEvidenceWithOpenAI } from "@/features/finance/expense-evidence-openai.server";

const reimbursementEvidenceBucket = "personal-reimbursements";
const maxReimbursementEvidenceSize = 3 * 1024 * 1024;

function reimbursementAuthPassword(email: string, password: string) {
  if (password.length >= 6) return password;
  // Supabase Auth enforces a six-character minimum. Keep the user-facing
  // temporary PIN short while sending a stable, non-raw credential to Auth.
  const digest = createHash("sha256")
    .update(`dbapt-reimbursement-pin-v1\0${email.toLowerCase()}\0${password}`)
    .digest("base64url");
  return `Pin!${digest}`;
}

function refresh() {
  for (const path of ["/finance/reimbursements","/basic-info/approval","/approval","/finance/quick-expenses","/finance/expense-resolutions"]) revalidatePath(path);
}
export async function assignBudgetSource(data: Record<string,unknown>) {
  const member=await requireReimbursementIdentity();
  if(!hasReimbursementPermission(member,"APPROVE")) throw new Error("예산 배정 승인 권한이 필요합니다.");
  const {error}=await reimbursementDb().schema("finance").rpc("budget_assign_source",{p_org:member.organization_id,p_actor:member.user_id,p_data:data});
  if(error) throw new Error(error.message);
  refresh();
}
export async function reimbursementLogin(form: FormData) {
  const email=String(form.get("email") ?? "").trim().toLowerCase();
  const password=String(form.get("password") ?? "");
  if(!email||!password) return {ok:false as const,message:"이메일과 비밀번호를 입력해줘."};
  const failed=(phase:string,error?:{code?:string;status?:number})=>{
    console.warn(JSON.stringify({level:"warn",message:"reimbursement_login_failed",phase,code:error?.code,status:error?.status}));
  };
  try {
    const config = getSupabaseServerConfig();
    if (!config) {
      failed("configuration");
      return {ok:false as const,message:"로그인 서비스 설정을 확인할 수 없어. 관리자에게 문의해줘."};
    }
    // Dedicated client: signing in must never alter the shared service client.
    const auth = createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false}});
    const { data,error } = await measureServerRead("login-auth", () =>
      auth.auth.signInWithPassword({email,password:reimbursementAuthPassword(email,password)}));
    if (error || !data.session || !data.user) {
      failed("authentication",error ? {code:error.code,status:error.status} : undefined);
      const invalidCredentials=error?.code==="invalid_credentials"||error?.status===400||error?.status===401;
      return {ok:false as const,message:invalidCredentials?"이메일 또는 비밀번호가 올바르지 않아.":"로그인 서비스에 연결하지 못했어. 잠시 후 다시 시도해줘."};
    }
    const {data:members,error:memberError}=await measureServerRead("login-membership", async () =>
      reimbursementDb().schema("finance").from("reimbursement_members")
        .select("user_id").eq("user_id",data.user.id).eq("active",true).limit(2));
    if(memberError) {
      failed("authorization_lookup",{code:memberError.code});
      return {ok:false as const,message:"정산 권한을 확인하지 못했어. 잠시 후 다시 시도해줘."};
    }
    if(members?.length!==1) {
      failed(members?.length?"duplicate_authorization":"missing_authorization");
      return {ok:false as const,message:members?.length?"활성 정산 권한이 중복되어 있어. 정산 관리자에게 확인해줘.":"로그인 계정에 활성 정산 권한이 없어. 정산 관리자에게 계정과 권한 등록을 요청해줘."};
    }
    (await cookies()).set(reimbursementCookie,data.session.access_token,{httpOnly:true,secure:process.env.NODE_ENV === "production",sameSite:"lax",path:"/",maxAge:data.session.expires_in});
    // Setting the session cookie already re-renders the current route with the new identity.
    return {ok:true as const,message:"로그인했어."};
  } catch {
    failed("unexpected");
    return {ok:false as const,message:"로그인 처리 중 문제가 발생했어. 잠시 후 다시 시도해줘."};
  }
}
export async function reimbursementLogout() {
  (await cookies()).delete(reimbursementCookie);
  refresh();
}
export async function runReimbursementCommand(command: string, data: Record<string,unknown>) {
  const member = await requireReimbursementIdentity();
  if (!["POLICY","OPEN","SUPPLEMENT","CLOSE","EVIDENCE_APPROVE","EVIDENCE_SUPPLEMENT","EXCEPTION","SENIOR","OVER_BUDGET","APPROVE","REJECT","CANCEL","PAY","REVERSE_PAYMENT"].includes(command)) throw new Error("지원하지 않는 처리입니다.");
  if (command.startsWith("EVIDENCE_")) {
    const { error } = await reimbursementDb().schema("finance").rpc("reimbursement_evidence_command", { p_org: member.organization_id, p_actor: member.user_id, p_id: String(data.id), p_decision: command === "EVIDENCE_APPROVE" ? "APPROVE" : "SUPPLEMENT", p_reason: String(data.reason ?? "") });
    if (error) throw new Error(error.message);
  } else await reimbursementCommand(member,command,data);
  refresh();
}
export async function saveReimbursementPolicy(data: Record<string,unknown>) {
  const submissionDay=Number(data.submission_day);
  const completionDay=Number(data.completion_day);
  const longDelayDays=Number(data.long_delay_days);
  if(!Number.isInteger(submissionDay)||submissionDay<1||submissionDay>28) return {ok:false as const,message:"제출 마감일은 1일부터 28일 사이로 입력해줘."};
  if(!Number.isInteger(completionDay)||completionDay<submissionDay||completionDay>28) return {ok:false as const,message:"보완 마감일은 제출 마감일과 같거나 늦은 1일부터 28일 사이여야 해."};
  if(!Number.isInteger(longDelayDays)||longDelayDays<1) return {ok:false as const,message:"장기 지연 기준은 1일 이상의 정수로 입력해줘."};
  try {
    const member=await requireReimbursementIdentity();
    if(!hasReimbursementPermission(member,"ADMIN")) return {ok:false as const,message:"운영 기준 저장에는 관리자 권한이 필요해."};
    await reimbursementCommand(member,"POLICY",{submission_day:submissionDay,completion_day:completionDay,long_delay_days:longDelayDays});
    refresh();
    return {ok:true as const,message:"운영 기준을 저장했어. 이제 첫 정산 신청 때 접수월이 자동 개설돼."};
  } catch(error) {
    const message=error instanceof Error?error.message:"";
    if(message.includes("로그인")||message.includes("접근 권한")) return {ok:false as const,message:"로그인이 만료됐거나 정산 업무 접근 권한이 없어. 다시 로그인해줘."};
    if(message.includes("관리자 권한")) return {ok:false as const,message:"운영 기준 저장에는 관리자 권한이 필요해."};
    return {ok:false as const,message:"운영 기준을 저장하지 못했어. 입력값을 확인하고 다시 시도해줘."};
  }
}
export async function submitReimbursement(form: FormData) {
  const member = await requireReimbursementIdentity();
  const file = form.get("evidence");
  const id = String(form.get("id") ?? "");
  const sourceQuickId = String(form.get("source_quick_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("신청 번호가 올바르지 않습니다.");
  const evidence = file instanceof File && file.size
    ? await readReimbursementEvidence(file)
    : await readLinkedQuickExpenseEvidence(member.organization_id, sourceQuickId);
  const { bytes, type } = evidence;
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${member.organization_id}/${member.user_id}/${id}/${hash}`;
  const db = reimbursementDb();
  const upload = await db.storage.from(reimbursementEvidenceBucket).upload(path,bytes,{contentType:type,upsert:false});
  if (upload.error && !["409","Duplicate"].includes(String(upload.error.statusCode)) && !upload.error.message.includes("already exists")) throw new Error("증빙을 저장하지 못했습니다. 입력 내용은 유지됩니다.");
  const data: Record<string,unknown> = {id,evidence_path:path,evidence_hash:hash};
  for (const key of ["used_on","budget_id","merchant","purpose","delay_reason","source_quick_id","payment_method","evidence_kind","missing_receipt_reason"]) data[key]=String(form.get(key) ?? "").trim();
  data.amount=Number(form.get("amount"));
  if (!Number.isSafeInteger(data.amount) || Number(data.amount)<=0) throw new Error("금액은 1원 이상의 정수로 입력해주세요.");
  // Keep uploaded evidence on retry/failure; never delete evidence after an ambiguous commit.
  const { error } = await reimbursementDb().schema("finance").rpc("reimbursement_submit_with_evidence", { p_org: member.organization_id, p_actor: member.user_id, p_data: data });
  if (error) throw new Error(error.message);
  refresh();
}

export async function analyzeReimbursementEvidence(form: FormData): Promise<{ ocrData: EvidenceOcrData }> {
  await requireReimbursementIdentity();
  const file = form.get("evidence");
  if (!(file instanceof File) || !file.size) throw new Error("자동입력할 영수증 파일을 선택해줘.");
  await readReimbursementEvidence(file);
  try {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const result = apiKey
      ? await analyzeWithFallback(file, apiKey)
      : { ...await extractExpenseEvidenceFile(file), processingNote: "OpenAI API 키가 없어 로컬 OCR로 처리됨" };
    return { ocrData: normalizeEvidenceVendorFields(result) };
  } catch (error) {
    console.error(JSON.stringify({
      error: summarizeEvidenceError(error),
      fileName: file.name,
      fileSize: file.size,
      level: "error",
      message: "reimbursement evidence OCR failed",
    }));
    throw new Error("영수증 자동입력을 완료하지 못했어. 같은 파일로 직접 입력하거나 다시 시도해줘.");
  }
}

async function analyzeWithFallback(file: File, apiKey: string): Promise<EvidenceOcrData> {
  try {
    return await extractExpenseEvidenceWithOpenAI(file, { apiKey });
  } catch (openAiError) {
    const openAiMessage = summarizeEvidenceError(openAiError);
    return {
      ...await extractExpenseEvidenceFile(file),
      processingNote: `OpenAI 자동인식 실패 후 로컬 OCR로 전환됨 (${openAiMessage})`,
    };
  }
}

async function readReimbursementEvidence(file: File) {
  if (!file.size || file.size > maxReimbursementEvidenceSize) throw new Error("3MB 이하의 영수증 PDF 또는 이미지를 첨부해주세요.");
  const bytes = Buffer.from(await file.arrayBuffer());
  return { bytes, type: detectReimbursementEvidenceType(bytes) };
}

async function readLinkedQuickExpenseEvidence(organizationId: string, sourceQuickId: string) {
  if (!sourceQuickId) throw new Error("영수증 또는 대체증빙 파일을 첨부해주세요.");
  const db = reimbursementDb();
  const { data: link, error: linkError } = await db.schema("finance").from("quick_expense_evidence")
    .select("ocr_job_id").eq("organization_id", organizationId).eq("quick_expense_id", sourceQuickId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (linkError) throw new Error("연결한 지출의 증빙을 확인하지 못했습니다.");
  if (!link?.ocr_job_id) throw new Error("연결한 지출에 재사용할 증빙이 없어. 영수증 또는 대체증빙을 첨부해줘.");
  const { data: job, error: jobError } = await db.schema("finance").from("expense_evidence_ocr_jobs")
    .select("storage_bucket,storage_path").eq("organization_id", organizationId).eq("id", link.ocr_job_id).maybeSingle();
  if (jobError || !job) throw new Error("연결한 지출의 증빙 원본을 찾지 못했습니다.");
  const { data: blob, error: downloadError } = await db.storage.from(job.storage_bucket).download(job.storage_path);
  if (downloadError || !blob) throw new Error("연결한 지출의 증빙 원본을 불러오지 못했습니다.");
  return readReimbursementEvidence(new File([blob], "linked-evidence", { type: blob.type }));
}

function detectReimbursementEvidenceType(bytes: Buffer) {
  const isPdf = bytes.subarray(0,5).toString() === "%PDF-";
  const isPng = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const isJpeg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  const isWebp = bytes.subarray(0,4).toString()==="RIFF" && bytes.subarray(8,12).toString()==="WEBP";
  const type = isPdf ? "application/pdf" : isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;
  if (!type) throw new Error("실제 PDF·PNG·JPEG·WebP 파일만 첨부할 수 있습니다.");
  return type;
}

function summarizeEvidenceError(error: unknown) {
  return (error instanceof Error ? error.message : String(error))
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
export async function reimbursementEvidence(id: string) {
  const member=await requireReimbursementIdentity();
  const {data,error}=await reimbursementDb().schema("finance").from("personal_reimbursements").select("evidence_path,applicant_id").eq("id",id).eq("organization_id",member.organization_id).single();
  if (error || !data) throw new Error("증빙을 찾지 못했습니다.");
  if (data.applicant_id!==member.user_id && !hasReimbursementStaffAccess(member)) throw new Error("본인 신청의 증빙만 열람할 수 있습니다.");
  const result=await reimbursementDb().storage.from("personal-reimbursements").createSignedUrl(data.evidence_path,60);
  if(result.error) throw new Error("증빙 열람 링크를 만들지 못했습니다.");
  return result.data.signedUrl;
}
export async function saveReimbursementMember(form: FormData) {
  const member=await requireReimbursementIdentity();
  if(!hasReimbursementPermission(member,"ADMIN")) throw new Error("관리자 권한이 필요합니다.");
  const email=String(form.get("email") ?? "").trim().toLowerCase();
  const displayName=String(form.get("display_name") ?? "").trim();
  if(!displayName) throw new Error("담당자 이름이 필요합니다.");
  const db=reimbursementDb(); let userId=String(form.get("user_id") ?? "");
  let created=false;
  if(!userId) {
    // Admin creates an account without sending email. The individual changes the initial password after login.
    const password=String(form.get("password") ?? "");
    if(password.length<4) throw new Error("초기 비밀번호는 숫자를 포함해 4자 이상으로 설정해주세요.");
    const result=await db.auth.admin.createUser({email,password:reimbursementAuthPassword(email,password),email_confirm:true});
    if(result.error) throw new Error("계정 생성 실패. 기존 계정이면 사용자 ID로 권한을 지정해주세요.");
    userId=result.data.user.id;
    created=true;
  }
  try {
    await reimbursementCommand(member,"MEMBER",{user_id:userId,display_name:displayName,permissions:form.getAll("permissions"),active:form.get("active")==="on"});
  } catch(error) {
    if(created) throw new Error(`계정은 생성됐지만 권한 저장을 확인하지 못했습니다. 기존 사용자 ID ${userId}로 다시 저장해주세요.`);
    throw error;
  }
  refresh();
}
export async function changeReimbursementPassword(form: FormData) {
  await requireReimbursementIdentity();
  const token=(await cookies()).get(reimbursementCookie)?.value;
  const password=String(form.get("password") ?? "");
  if(password.length<12) throw new Error("비밀번호는 12자 이상이어야 합니다.");
  const cfg=getSupabaseServerConfig()!;
  const response=await fetch(`${cfg.url}/auth/v1/user`,{method:"PUT",headers:{apikey:cfg.key,Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({password})});
  if(!response.ok) throw new Error("비밀번호를 변경하지 못했습니다.");
}
