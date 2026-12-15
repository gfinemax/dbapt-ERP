"use client";

import { ArrowRight, Building2, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { reimbursementLogin } from "@/app/finance/reimbursements/actions";

const card = "overflow-hidden rounded-3xl border border-slate-200/90 bg-white text-slate-950 shadow-[0_18px_55px_-24px_rgba(15,44,86,0.32)]";
const label = "mb-1.5 block text-sm font-semibold text-slate-800 @min-[40rem]:mb-2";
const input = "h-12 w-full rounded-xl border border-slate-300 bg-slate-50/80 pl-11 text-base text-slate-900 outline-none transition-colors hover:border-slate-400 focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/20 read-only:cursor-wait motion-reduce:transition-none @min-[40rem]:text-sm";
const fieldIcon = "pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-500 group-focus-within:text-blue-700";

function needsCredentials(error?: string) {
  return !error || error.includes("로그인");
}

export function ReimbursementLogin({
  error,
  title = "개인 지출 정산·월 마감",
  description = "개인 지출을 등록하고 정산 내역을 확인하려면 본인 계정으로 로그인해 주세요.",
}: {
  error?: string;
  title?: string;
  description?: string;
}) {
  const id = useId();
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  const [showPassword, setShowPassword] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!needsCredentials(error)) {
    return (
      <section aria-labelledby={`${id}-title`} className={`${card} mx-auto max-w-lg p-6 sm:p-8`}>
        <h1 className="text-2xl font-bold tracking-tight" id={`${id}-title`}>{title}</h1>
        <div className="mt-5 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950" role="alert">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold">로그인 상태는 유지되고 있어.</p>
            <p className="mt-1 text-sm leading-6">{error}</p>
            <p className="mt-1 text-sm leading-6">잠시 후 새로고침해 주세요. 문제가 계속되면 관리자에게 문의해 주세요.</p>
          </div>
        </div>
      </section>
    );
  }

  function submit(form: FormData) {
    setResult(undefined);
    setShowPassword(false);
    startTransition(async () => {
      try {
        setResult(await reimbursementLogin(form));
      } catch {
        setResult({ ok: false, message: "로그인 요청을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      }
    });
  }

  const message = result?.message ?? (pending ? undefined : error);
  const PasswordIcon = showPassword ? EyeOff : Eye;

  return (
    <section aria-labelledby={`${id}-title`} className={`${card} @container mx-auto -mt-2 max-w-[52rem] md:my-5`}>
      <div className="grid @min-[40rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="relative isolate flex items-center gap-3 overflow-hidden bg-[#11264c] px-5 py-2.5 text-white @min-[40rem]:flex-col @min-[40rem]:items-start @min-[40rem]:gap-5 @min-[40rem]:p-8">
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[url('/erp-login-architecture.webp')] bg-cover bg-[center_45%] @min-[40rem]:bg-center" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0b1d3b]/95 via-[#0b1d3b]/70 to-transparent @min-[40rem]:bg-gradient-to-b @min-[40rem]:from-[#0b1d3b]/70 @min-[40rem]:via-transparent" />
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/25 bg-white/10 @min-[40rem]:size-12">
            <Building2 aria-hidden="true" className="size-5 @min-[40rem]:size-6" />
          </div>
          <div className="min-w-0">
            <p className="text-lg leading-tight font-bold tracking-tight @min-[40rem]:text-[clamp(1.5rem,4cqw,2rem)]">Daebang ERP</p>
            <p className="mt-1 text-xs font-medium text-blue-100 @min-[40rem]:mt-2 @min-[40rem]:text-sm">대방동 지역주택조합</p>
          </div>
        </div>

        <div className="min-w-0 px-5 py-5 @min-[40rem]:p-9">
          <header>
            <h1 className="text-2xl leading-tight font-bold tracking-tight @min-[40rem]:text-[2rem]" id={`${id}-title`}>{title}</h1>
            <p className="mt-1.5 text-sm leading-5 break-keep text-slate-600 @min-[40rem]:mt-2 @min-[40rem]:leading-6">{description}</p>
          </header>
          <form
            aria-labelledby={`${id}-title`}
            className="mt-4 grid gap-3 @min-[40rem]:mt-6 @min-[40rem]:gap-4"
            onChange={() => {
              if (result && !result.ok) setResult(undefined);
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (!pending) submit(new FormData(event.currentTarget));
            }}
          >
            <div>
              <label className={label} htmlFor={`${id}-email`}>이메일</label>
              <div className="group relative">
                <Mail aria-hidden="true" className={fieldIcon} />
                <input
                  autoCapitalize="none"
                  autoComplete="username"
                  className={`${input} pr-4`}
                  id={`${id}-email`}
                  name="email"
                  readOnly={pending}
                  required
                  spellCheck={false}
                  type="email"
                />
              </div>
            </div>
            <div>
              <label className={label} htmlFor={`${id}-password`}>비밀번호</label>
              <div className="group relative">
                <LockKeyhole aria-hidden="true" className={fieldIcon} />
                <input
                  aria-describedby={`${id}-pin`}
                  autoCapitalize="none"
                  autoComplete="current-password"
                  className={`${input} pr-14`}
                  enterKeyHint="go"
                  id={`${id}-password`}
                  minLength={4}
                  name="password"
                  readOnly={pending}
                  required
                  spellCheck={false}
                  type={showPassword ? "text" : "password"}
                />
                <button
                  aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
                  className="absolute top-0 right-0 grid size-12 place-items-center rounded-xl text-slate-500 outline-none transition-colors hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-inset disabled:text-slate-400 motion-reduce:transition-none"
                  disabled={pending}
                  onClick={() => setShowPassword((shown) => !shown)}
                  type="button"
                >
                  <PasswordIcon aria-hidden="true" className="size-[1.125rem]" />
                </button>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-600 @min-[40rem]:mt-2" id={`${id}-pin`}>관리자가 발급한 4자리 초기 PIN도 사용할 수 있습니다.</p>
            </div>
            <div>
              <div aria-atomic="true" role="status">
                {pending ? <span className="sr-only">로그인 중…</span> : null}
                {message ? (
                  <p className={`mb-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm leading-5 ${result?.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : result ? "border-rose-200 bg-rose-50 text-rose-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
                    {result?.ok === false ? <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : null}
                    <span>{message}</span>
                  </p>
                ) : null}
              </div>
              <button
                className="relative flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#142a50] px-11 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1d3c70] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-wait disabled:bg-[#3c5172] motion-reduce:transition-none"
                disabled={pending}
                type="submit"
              >
                {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
                {pending ? "로그인 중…" : "로그인"}
                {pending ? null : <ArrowRight aria-hidden="true" className="absolute right-4 size-4" />}
              </button>
            </div>
          </form>

          <p className="mt-4 border-t border-slate-200 pt-3 text-xs leading-5 break-keep text-slate-600 @min-[40rem]:mt-5 @min-[40rem]:pt-4">
            계정과 권한 등록은 정산 관리자에게 문의해 주세요.
          </p>
        </div>
      </div>
    </section>
  );
}
