"use client";

import { useId, useState } from "react";
import type { DebitLinkInput, DebitSelection } from "@/app/approval/inbox/voucher-review";
import { Button } from "@/components/ui/button";
import { formatExpenseResolutionAmount } from "./expense-resolution-data";
import styles from "./expense-approval-review.module.css";

export type LinkExpenseDebit = (input: DebitLinkInput) => Promise<string | undefined>;

export function ExpenseDebitPicker({ resolutionId, selection, disabled, onLink, retry }: {
  resolutionId: string;
  selection: DebitSelection;
  disabled: boolean;
  onLink: LinkExpenseDebit;
  retry: () => void;
}) {
  const { accounts, withdrawals, version } = selection;
  const group = useId();
  const [transaction, setTransaction] = useState(withdrawals[0].id);
  const [choice, setChoice] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const bank = withdrawals.find(item => item.id === transaction) ?? withdrawals[0];
  const { candidates } = bank;
  const selected = choice ?? (candidates.length === 1 ? candidates[0].id : "");
  const account = accounts.find(item => item.id === selected);
  const other = accounts.filter(item => !candidates.some(candidate => candidate.id === item.id));
  const describe = (item: typeof bank) => `${item.description} · ${formatExpenseResolutionAmount(item.amount)}`;

  async function save() {
    if (!account || saving || disabled) return;
    setSaving(true);
    const message = await onLink({ resolutionId, transactionId: bank.id, amount: bank.amount, accountId: account.id, version });
    setSaving(false);
    if (message) setError(message);
    else retry();
  }

  return <fieldset className={styles.debitPicker} disabled={disabled || saving}>
    <legend>{withdrawals.length === 1 ? describe(bank) : `차변을 연결할 출금 ${withdrawals.length}건`}</legend>
    {withdrawals.length > 1 && <select aria-label="출금 거래 선택" value={transaction} onChange={event => {
      setTransaction(event.target.value);
      setChoice(undefined);
      setError("");
    }}>
      {withdrawals.map(item => <option key={item.id} value={item.id}>{describe(item)}</option>)}
    </select>}
    <p>{candidates.length > 1 ? "후보가 여러 개입니다. 근거를 비교해 선택해 주세요."
      : candidates.length === 1 ? "추천 계정이 맞는지 확인해 주세요." : "이 출금에 맞는 지출 계정을 선택해 주세요."}</p>
    {candidates.map(candidate => {
      const subject = accounts.find(item => item.id === candidate.id)!;
      return <label key={candidate.id}>
        <input type="radio" name={group} checked={selected === candidate.id} onChange={() => setChoice(candidate.id)} />
        <span><b>{subject.name}</b> <small>{subject.code}</small><span className="block text-xs">{candidate.reason}</span></span>
      </label>;
    })}
    {other.length > 0 && <select aria-label="다른 차변 계정과목 선택" value={other.some(item => item.id === selected) ? selected : ""}
      onChange={event => setChoice(event.target.value)}>
      <option value="">{candidates.length ? "다른 지출 계정 선택" : "지출 계정 선택"}</option>
      {other.map(item => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
    </select>}
    {error ? <p role="alert">{error} <button type="button" className="font-semibold underline" onClick={retry}>다시 조회</button></p>
      : <Button type="button" disabled={!account || disabled || saving} onClick={save}>{saving ? "차변 연결 중…" : "차변 연결"}</Button>}
    <p className="text-xs">이 출금 1건에만 저장됩니다. 결의서 승인은 별도로 진행해 주세요.</p>
  </fieldset>;
}
