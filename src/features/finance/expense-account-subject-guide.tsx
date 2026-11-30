import { Info } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { RegisteredAccountSubject } from "@/features/basic-info/account-subject-data";

export type ExpenseAccountSubject = Pick<RegisteredAccountSubject,
  "aliases" | "code" | "description" | "id" | "isActive" | "name" | "subjectType"
>;

export type ExpenseAccountSubjectGuideSlots = { value: ReactNode; panel: ReactNode };

export function ExpenseAccountSubjectGuide({
  children,
  correctedId,
  loadAccountSubjects,
  onEdit,
  title,
}: {
  children: (guide?: ExpenseAccountSubjectGuideSlots) => ReactNode;
  correctedId?: string;
  loadAccountSubjects?: () => Promise<ExpenseAccountSubject[]>;
  onEdit?: () => void;
  title: string;
}) {
  const [subjects, setSubjects] = useState<ExpenseAccountSubject[] | null>();
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const id = useId();
  const request = useRef<"idle" | "loading" | "loaded" | "failed">("idle");

  if (!loadAccountSubjects) return children();
  const loadSubjects = loadAccountSubjects;
  const currentSubject = findCurrentExpenseAccountSubject(subjects, title, correctedId);

  async function fetchSubjects(retry = false) {
    if (request.current !== "idle" && !(retry && request.current === "failed")) return;
    request.current = "loading";
    setSubjects(undefined);
    try {
      const registered = await loadSubjects();
      request.current = "loaded";
      setSubjects(registered);
    } catch {
      request.current = "failed";
      setSubjects(null);
    }
  }

  function openGuide() {
    if (!details.current) return;
    details.current.open = true;
    setOpen(true);
    summary.current?.focus();
    void fetchSubjects();
  }

  return children({
    value: <ExpenseAccountSubjectPreview catalogId={id} catalogOpen={open} currentSubject={currentSubject} onOpen={openGuide} onPreview={() => void fetchSubjects()} title={title} />,
    panel: (
      <details
        className="mt-3 rounded-xl border border-[var(--color-soft-border)] bg-white"
        id={id}
        onToggle={(event) => {
          const expanded = event.currentTarget.open;
          setOpen(expanded);
          if (expanded) void fetchSubjects();
        }}
        open={open}
        ref={details}
      >
        <summary className="cursor-pointer rounded-xl px-3 py-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2" ref={summary}>계정과목 안내</summary>
        {open ? (
          <ExpenseAccountSubjectCatalog
            currentSubject={currentSubject}
            editAction={onEdit ? <Button className="rounded-full" onClick={onEdit} type="button" variant="outline">계정과목 변경</Button> : null}
            onRetry={() => void fetchSubjects(true)}
            subjects={subjects}
            title={title}
          />
        ) : null}
      </details>
    ),
  });
}

function findCurrentExpenseAccountSubject(
  subjects: ExpenseAccountSubject[] | null | undefined,
  title: string,
  correctedId?: string,
) {
  if (!subjects) return undefined;
  if (correctedId) return subjects.find((subject) => subject.id === correctedId);

  const byName = subjects.filter((subject) => subject.name === title);
  if (byName.length) return byName.length === 1 ? byName[0] : undefined;
  const byAlias = subjects.filter((subject) => subject.aliases.includes(title));
  return byAlias.length === 1 ? byAlias[0] : undefined;
}

function ExpenseAccountSubjectPreview({
  catalogId,
  catalogOpen,
  currentSubject,
  onOpen,
  onPreview,
  title,
}: {
  catalogId: string;
  catalogOpen: boolean;
  currentSubject?: ExpenseAccountSubject;
  onOpen: () => void;
  onPreview: () => void;
  title: string;
}) {
  const tooltipId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [dismissed, setDismissed] = useState(false);

  return (
    <span
      className="group/account-preview relative inline-flex max-w-full"
      onFocus={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setDismissed(false);
        onPreview();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || dismissed || catalogOpen) return;
        event.stopPropagation();
        trigger.current?.focus();
        setDismissed(true);
      }}
      onMouseEnter={() => {
        setDismissed(false);
        onPreview();
      }}
    >
      <button
        aria-controls={catalogId}
        aria-describedby={tooltipId}
        className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-sm text-left text-[var(--color-deep-cobalt)] focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={onOpen}
        ref={trigger}
        type="button"
      >
        <span className="underline decoration-dotted underline-offset-4">{title}</span>
        <Info aria-hidden="true" className="size-3.5 shrink-0" />
      </button>
      <span className={`invisible absolute start-0 top-full z-20 w-60 max-w-[min(15rem,calc(100vw-10rem))] pt-1 ${
        dismissed || catalogOpen ? "" : "group-hover/account-preview:visible group-focus-within/account-preview:visible"
      }`}>
        <span className="block rounded-lg border border-[var(--color-soft-border)] bg-white p-3 text-xs leading-5 text-[var(--color-midnight-ink)] shadow-lg">
          <span className="block" id={tooltipId} role="tooltip">
            {currentSubject ? (
              <>
                <strong className="block">{currentSubject.name}</strong>
                <span className="block text-[var(--color-stone)]">{currentSubject.code} · {currentSubject.subjectType ?? "미분류"}</span>
                {currentSubject.description ? <span className="line-clamp-2">{currentSubject.description}</span> : null}
              </>
            ) : "ERP에 등록된 전체 계정과목을 확인할 수 있습니다."}
          </span>
          <button className="mt-1 font-bold text-[var(--color-deep-cobalt)] underline underline-offset-2" onClick={onOpen} type="button">상세 보기</button>
        </span>
      </span>
    </span>
  );
}

function ExpenseAccountSubjectCatalog({
  currentSubject,
  editAction,
  onRetry,
  subjects,
  title,
}: {
  currentSubject?: ExpenseAccountSubject;
  editAction?: ReactNode;
  onRetry: () => void;
  subjects: ExpenseAccountSubject[] | null | undefined;
  title: string;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = subjects?.filter((subject) =>
    [subject.name, subject.code, ...subject.aliases].some((value) => value.toLowerCase().includes(term)),
  );

  return (
    <div className="space-y-3 border-t border-[var(--color-soft-border)] px-3 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p>현재 결의 <strong>{title}</strong></p>
          {currentSubject ? <p className="text-xs text-[var(--color-stone)]">ERP 등록 {currentSubject.name} · {currentSubject.code}</p> : null}
        </div>
        {editAction}
      </div>
      {subjects === undefined ? <p role="status">등록 계정과목을 불러오는 중입니다.</p> : null}
      {subjects === null ? (
        <p role="status">등록 계정과목을 불러오지 못했습니다. <button className="font-bold text-[var(--color-deep-cobalt)] underline" onClick={onRetry} type="button">다시 시도</button></p>
      ) : null}
      {subjects && matches ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="계정과목 검색" className="min-w-0 flex-1 rounded-md border border-[var(--color-soft-border)] px-3 py-2" onChange={(event) => setQuery(event.target.value)} placeholder="계정명 또는 코드 검색" value={query} />
            <span className="text-xs text-[var(--color-stone)]">{term ? `검색 ${matches.length}개 / ` : ""}전체 {subjects.length}개</span>
          </div>
          {matches.length ? (
            <div aria-label="등록된 계정과목 목록" className="max-h-64 overflow-auto rounded-md border border-[var(--color-soft-border)]" role="region" tabIndex={0}>
              <table aria-label="등록된 계정과목" className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--color-cloud-veil)]">
                  <tr><th className="px-2 py-2" scope="col">계정과목</th><th className="px-2 py-2" scope="col">유형</th><th className="px-2 py-2" scope="col">상태</th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-soft-border)]">
                  {matches.map((subject) => (
                    <tr className={subject.id === currentSubject?.id ? "bg-blue-50" : undefined} key={subject.id}>
                      <th className="px-2 py-2" scope="row">
                        {subject.name}{subject.id === currentSubject?.id ? <span className="ml-2 text-[var(--color-deep-cobalt)]">현재 결의</span> : null}
                        <span className="block break-all font-normal text-[var(--color-stone)]">{subject.code}</span>
                      </th>
                      <td className="whitespace-nowrap px-2 py-2">{subject.subjectType ?? "미분류"}</td>
                      <td className="whitespace-nowrap px-2 py-2">{subject.isActive ? "사용" : "사용안함"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-[var(--color-stone)]">{term ? "검색 결과가 없습니다." : "등록된 계정과목이 없습니다."}</p>}
        </>
      ) : null}
    </div>
  );
}
