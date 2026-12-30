"use client";

import { Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExpenseResolutionPrintPreviewModal, type ExpensePaperCellRenderer } from "./expense-resolution-print-preview";
import type { ExpenseResolutionEditSection, ManagedExpenseResolution, ResolutionFormState } from "./expense-resolution-types";

type PaperFieldTarget = "budget" | "supplyAmount" | "vatAmount" | "evidence" | "withdrawal";

const cellClass = "group relative block w-full min-w-0 cursor-pointer break-words whitespace-pre-wrap rounded-sm text-inherit [text-align:inherit] hover:bg-blue-50 focus-visible:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-600";

type PaperTextField = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
};

function ExpensePaperTextCell({ children, label, fields }: {
  children: ReactNode;
  label: string;
  fields: PaperTextField[];
}) {
  const [values, setValues] = useState<string[] | null>(null);
  const initialValues = useRef<string[]>([]);
  const firstInput = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const editing = values !== null;

  useLayoutEffect(() => {
    if (editing) firstInput.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  function finish(apply: boolean, refocus: boolean) {
    if (apply) values?.forEach((value, index) => {
      if (value !== initialValues.current[index]) fields[index].onChange(value);
    });
    restoreFocus.current = refocus;
    setValues(null);
  }

  if (!values) return (
    <button aria-label={`${label} 수정`} className={`${cellClass} pr-5`} ref={trigger} title={`${label} 수정`} type="button" onClick={() => {
      const currentValues = fields.map(field => field.value);
      initialValues.current = currentValues;
      setValues(currentValues);
    }}>
      {children}
      <Pencil aria-hidden="true" className="absolute right-0 top-0.5 size-3.5 text-blue-700 opacity-40 group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );

  return (
    <span
      className="block w-full min-w-0 space-y-1 rounded bg-blue-50 p-1"
      data-expense-paper-editing
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish(true, false); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(false, true);
        }
        if (event.key === "Enter" && (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          finish(true, true);
        }
      }}
    >
      {fields.map((field, index) => {
        const Control = field.multiline ? "textarea" : "input";
        return (
          <label className="grid gap-1" key={field.label}>
            {fields.length > 1 ? <span className="text-xs font-semibold">{field.label}</span> : null}
            <Control
              aria-label={field.label}
              className="w-full min-w-0 rounded border border-blue-300 bg-white p-1 focus-visible:outline-2 focus-visible:outline-blue-600"
              maxLength={field.maxLength}
              onChange={event => setValues(values.map((value, slot) => slot === index ? event.target.value : value))}
              ref={index === 0 ? (node: HTMLInputElement | HTMLTextAreaElement | null) => { firstInput.current = node; } : undefined}
              rows={field.multiline ? 2 : undefined}
              value={values[index]}
            />
          </label>
        );
      })}
      <span className="flex justify-end gap-2 text-xs font-semibold">
        <button type="button" className="rounded px-2 py-0.5 text-blue-900 hover:bg-blue-100" onClick={() => finish(false, true)}>취소</button>
        <button type="button" className="rounded bg-blue-800 px-2 py-0.5 text-white" onClick={() => finish(true, true)}>적용</button>
      </span>
    </span>
  );
}

function ExpensePaperFieldLink({ children, label, onClick }: {
  children: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button aria-label={label} className={cellClass} onClick={onClick} title={label} type="button">{children}</button>
  );
}

export function ExpenseResolutionDraftPaper({
  disabled, focusField, form, hasBudgetPanel, onAccountAllocationChange, onBatchItemChange, onChange,
  onClose, onShowExpenseDetails, onSingleItemChange, resolution,
}: {
  disabled: boolean;
  focusField: (section: ExpenseResolutionEditSection, fieldId: string, fallbackId?: string) => void;
  form: ResolutionFormState;
  hasBudgetPanel: boolean;
  onAccountAllocationChange: (id: string, field: "description", value: string) => void;
  onBatchItemChange: (itemNo: number, field: "itemTitle" | "description", value: string) => void;
  onChange: (field: "subject" | "reason" | "postApprovalReason", value: string) => void;
  onClose: () => void;
  onShowExpenseDetails: () => void;
  onSingleItemChange: (id: string, field: "itemName" | "memo", value: string) => void;
  resolution: ManagedExpenseResolution;
}) {
  const hasLinkedWithdrawal = Boolean(form.bankTransactionId || form.bankTransactions.length);
  const items = resolution.resolutionType === "BATCH" ? resolution.expenseItems : resolution.singleItems ?? [];
  const itemsById = new Map(items.map(item => [item.id, item] as const));
  const allocationsById = new Map(resolution.accountAllocations?.map(item => [item.id, item] as const));

  function openField(field: PaperFieldTarget, itemId?: string) {
    if (field === "evidence") return focusField("evidence", "expense-evidence-add");
    if (field === "withdrawal") {
      const bankId = form.bankTransactions.find(transaction => transaction.itemId === itemId)?.id;
      return focusField(1, bankId ? `expense-withdrawal-${bankId}` : "expense-withdrawal-source", "expense-withdrawal-source");
    }
    if (form.resolutionType === "BATCH") {
      const item = form.batchItems.find(item => item.id === itemId) ?? form.batchItems[0];
      return focusField(2, item ? `expense-batch-${item.id}-${field === "budget" ? "budgetItem" : field}` : "expense-edit-details");
    }
    if (field === "budget") {
      if (hasBudgetPanel) return focusField(2, "expense-budget-link");
      onShowExpenseDetails();
      return focusField(2, "expense-budget-item");
    }
    const item = form.singleItems.find(item => item.id === itemId) ?? form.singleItems[0];
    if (!item) return focusField(2, "expense-edit-details");
    const canEditVat = item.taxCategory !== "NO_VAT" && (!item.vatMode || item.vatMode === "MANUAL");
    const control = field === "supplyAmount" ? "unit-price" : canEditVat ? "vat" : "vat-mode";
    return focusField(2, `expense-single-${item.id}-${control}`);
  }

  function changeItem(id: string, field: "name" | "detail", value: string) {
    if (form.resolutionType !== "BATCH") {
      onSingleItemChange(id, field === "name" ? "itemName" : "memo", value);
      return;
    }
    const item = form.batchItems.find(item => item.id === id);
    if (item) onBatchItemChange(item.itemNo, field === "name" ? "itemTitle" : "description", value);
  }

  const renderCell: ExpensePaperCellRenderer = (field, value, id, itemNo) => {
    const row = itemNo ? `${itemNo}행 ` : "";
    const link = (label: string, target: PaperFieldTarget) => (
      <ExpensePaperFieldLink label={label} onClick={() => openField(target, id)}>{value}</ExpensePaperFieldLink>
    );
    switch (field) {
      case "subject":
      case "reason":
      case "postApprovalReason": {
        const label = field === "subject" ? "건명" : field === "reason" ? "업무목적" : "사후결의 사유";
        const text = field === "subject" && resolution.subject && typeof value === "string" ? value : resolution[field] ?? "";
        return <ExpensePaperTextCell label={label} fields={[{
          label, value: text, maxLength: field === "subject" ? 60 : undefined, multiline: field !== "subject",
          onChange: text => onChange(field, text),
        }]}>{value}</ExpensePaperTextCell>;
      }
      case "detail": {
        const item = id ? itemsById.get(id) : undefined;
        if (!item) return value;
        const batch = "itemTitle" in item;
        return <ExpensePaperTextCell label={`${row}세부 내역`} fields={[
          { label: "품목명", value: batch ? item.itemTitle : item.itemName, onChange: text => changeItem(item.id, "name", text) },
          { label: batch ? "내역 및 산출근거" : "비고", value: batch ? item.description : item.memo, onChange: text => changeItem(item.id, "detail", text), multiline: true },
        ]}>{value === "-" ? "내역 입력" : value}</ExpensePaperTextCell>;
      }
      case "allocation": {
        const allocation = id ? allocationsById.get(id) : undefined;
        return allocation ? <ExpensePaperTextCell label={`${itemNo}번 계정별 적요`} fields={[{
          label: "계정별 적요", value: allocation.description, multiline: true, onChange: text => onAccountAllocationChange(allocation.id, "description", text),
        }]}>{value}</ExpensePaperTextCell> : value;
      }
      case "budget":
        return link("예산항목 선택", "budget");
      case "evidence":
        return link("증빙 및 확인근거 입력 위치로 이동", "evidence");
      case "supplyAmount":
      case "vatAmount":
        return link(`${row}${field === "supplyAmount" ? "공급가액" : "부가세"} 입력 위치로 이동`, field);
      case "date":
      case "vendor":
        return hasLinkedWithdrawal ? link(`${row}${field === "date" ? "지출일" : "거래처"}의 연결 출금 확인`, "withdrawal") : value;
      case "total": {
        const label = itemNo ? `${row}합계` : "총 지출액";
        return hasLinkedWithdrawal ? link(`${label}의 연결 출금 확인`, "withdrawal") : link(`${label} 입력 위치로 이동`, "supplyAmount");
      }
    }
  };
  return <ExpenseResolutionPrintPreviewModal inline onClose={onClose} renderDraftCell={disabled ? undefined : renderCell} resolution={resolution} />;
}
