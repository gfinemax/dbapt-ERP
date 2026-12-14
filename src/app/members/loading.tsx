import { ErpShell } from "@/components/erp-shell";

export default function LoadingMembers() {
  return (
    <ErpShell activeLabel="조합원관리">
      <section role="status" className="rounded-2xl bg-white p-5">
        <h1 className="text-lg font-bold">조합원 명단을 불러오는 중…</h1>
        {Array.from({ length: 6 }, (_, i) => (
          <div aria-hidden key={i} className="mt-4 h-9 rounded-lg bg-slate-100 motion-safe:animate-pulse" />
        ))}
      </section>
    </ErpShell>
  );
}
