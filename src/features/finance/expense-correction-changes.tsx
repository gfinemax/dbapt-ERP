import type { ManagedExpenseResolution } from "./expense-resolution-types";

export function ExpenseCorrectionChanges({ changes }: { changes: NonNullable<ManagedExpenseResolution["history"][number]["changes"]> }) {
  return (
    <dl className="grid gap-2 text-sm">
      {changes.map(({ label, before, after }, index) => (
        <div className="rounded-lg border bg-white p-3" key={`${label}:${index}`}>
          <dt className="font-bold">{label}</dt>
          <dd className="mt-1 grid gap-2 sm:grid-cols-2">
            <p className="whitespace-pre-wrap break-words"><strong>변경 전</strong> {before || "미입력"}</p>
            <p className="whitespace-pre-wrap break-words"><strong>변경 후</strong> {after || "미입력"}</p>
          </dd>
        </div>
      ))}
    </dl>
  );
}
