"use client";

import { Download, FileSpreadsheet, Pencil, Plus, Search, Upload, X } from "lucide-react";
import Link from "next/link";
import { type FormEvent, type ReactNode, useState } from "react";

import { ErpShell } from "@/components/erp-shell";
import { Button } from "@/components/ui/button";
import {
  buildAccountSubjectFromRecommendation,
  accountSubjectRecommendations,
  getAccountSubjectSummary,
  getSelectableAccountSubjectRecommendations,
  registeredAccountSubjects,
  type AccountSubjectRegistrationInput,
  type AccountSubjectManagementInput,
  type AccountSubjectRecommendation,
  type OperatingAccountSubjectCandidate,
  type RegisteredAccountSubject,
} from "./account-subject-data";
import {
  basicInfoWorkflows,
  businessPartnerFilters,
  formatKrw,
  getBusinessPartnerSummary,
  registeredBankAccounts,
  registeredCreditCards,
  type BankAccountInput,
  type BusinessPartner,
  type BusinessPartnerInput,
  type CreditCardInput,
  type ItemInput,
  type RegisteredItem,
  type RegisteredBankAccount,
  type RegisteredCreditCard,
} from "./business-partner-data";

export type BasicInfoSection = "partners" | "items" | "bank-accounts" | "cards" | "account-subjects";
type ModalType = "partner" | "item" | "bank-account" | "card" | "account-subject" | null;
type CreateBankAccount = (input: BankAccountInput) => Promise<RegisteredBankAccount>;
type UpdateBankAccount = (id: string, input: BankAccountInput) => Promise<RegisteredBankAccount>;
type CreateAccountSubjects = (input: AccountSubjectRegistrationInput[]) => Promise<RegisteredAccountSubject[]>;
type ManageAccountSubject = (subjectId: string | null, input: AccountSubjectManagementInput) => Promise<RegisteredAccountSubject>;
type DisplayAccountSubjectRecommendation = AccountSubjectRecommendation & Partial<Pick<OperatingAccountSubjectCandidate, "budgetIds" | "mappingNote" | "mappingStatus">>;
type CreateBusinessPartner = (input: BusinessPartnerInput) => Promise<BusinessPartner>;
type UpdateBusinessPartner = (id: string, input: BusinessPartnerInput) => Promise<BusinessPartner>;
type CreateItem = (input: ItemInput) => Promise<RegisteredItem>;
type CreateCreditCard = (input: CreditCardInput) => Promise<RegisteredCreditCard>;

const badgeClasses: Record<string, string> = {
  매출: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  매입: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  혼합: "bg-[var(--color-lilac-mist)] text-[var(--color-amethyst)]",
  채권: "bg-[var(--color-morning-tint)] text-[var(--color-deep-cobalt)]",
  채무: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
  정산: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  완료: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  미비: "bg-[var(--color-sunset-soft)] text-[var(--color-tangerine)]",
  사용: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  사용안함: "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]",
  정상: "bg-[var(--color-sprout)] text-[var(--color-green-ink)]",
  확인필요: "bg-[var(--color-butter-soft)] text-[var(--color-mustard)]",
};

const detailLabels: Record<BasicInfoSection, string> = {
  partners: "거래처 관리",
  items: "품목 관리",
  "bank-accounts": "은행계좌 관리",
  cards: "법인카드 관리",
  "account-subjects": "계정과목 관리",
};

function Badge({ value }: { value: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${badgeClasses[value] ?? "bg-[var(--color-cloud-veil)] text-[var(--color-stone)]"}`}>
      {value}
    </span>
  );
}

function maskCardNo(cardNo: string) {
  const digits = cardNo.replace(/\D/g, "");
  const lastFour = digits.slice(-4) || "0000";

  return `****-****-****-${lastFour}`;
}

export function BusinessPartnerPage({
  accountSubjectAccessError,
  createAccountSubjects,
  createBankAccount,
  createBusinessPartner,
  createCreditCard,
  createItem,
  businessPartnerLoadError,
  initialAccountSubjects,
  initialAccountSubjectCandidates,
  initialBankAccounts,
  initialBusinessPartners,
  initialCreditCards,
  initialItems,
  initialSection,
  manageAccountSubject,
  canTransitionBudget,
  updateBusinessPartner,
  updateBankAccount,
}: {
  accountSubjectAccessError?: string;
  createAccountSubjects?: CreateAccountSubjects;
  createBankAccount?: CreateBankAccount;
  createBusinessPartner?: CreateBusinessPartner;
  createCreditCard?: CreateCreditCard;
  createItem?: CreateItem;
  businessPartnerLoadError?: string;
  initialAccountSubjects?: RegisteredAccountSubject[];
  initialAccountSubjectCandidates?: OperatingAccountSubjectCandidate[];
  initialBankAccounts?: RegisteredBankAccount[];
  initialBusinessPartners?: BusinessPartner[];
  initialCreditCards?: RegisteredCreditCard[];
  initialItems?: RegisteredItem[];
  initialSection?: BasicInfoSection;
  manageAccountSubject?: ManageAccountSubject;
  canTransitionBudget?: boolean;
  updateBusinessPartner?: UpdateBusinessPartner;
  updateBankAccount?: UpdateBankAccount;
} = {}) {
  const activeSection = initialSection ?? "partners";
  const [accountSubjects, setAccountSubjects] = useState<RegisteredAccountSubject[]>(initialAccountSubjects ?? registeredAccountSubjects);
  const [bankAccounts, setBankAccounts] = useState<RegisteredBankAccount[]>(initialBankAccounts ?? registeredBankAccounts);
  const [partners, setPartners] = useState(initialBusinessPartners ?? []);
  const [items, setItems] = useState(initialItems ?? []);
  const [creditCards, setCreditCards] = useState<RegisteredCreditCard[]>(initialCreditCards ?? registeredCreditCards);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalType, setModalType] = useState<ModalType>(null);
  const [editingBusinessPartner, setEditingBusinessPartner] = useState<BusinessPartner | null>(null);
  const [editingBankAccount, setEditingBankAccount] = useState<RegisteredBankAccount | null>(null);
  const [editingAccountSubject, setEditingAccountSubject] = useState<RegisteredAccountSubject | null>(null);
  const activeDetailLabel = detailLabels[activeSection];

  function closeModal() {
    setModalError(null);
    setEditingBusinessPartner(null);
    setEditingBankAccount(null);
    setEditingAccountSubject(null);
    setModalType(null);
  }

  return (
    <ErpShell activeDetailLabel={activeDetailLabel} activeLabel="회계·자금" activeWorkspaceLabel="기준정보">
      <div className="mx-auto flex max-w-[1480px] flex-col gap-6">
        {activeSection === "partners" ? (
          <PartnerSection loadError={businessPartnerLoadError} onAdd={() => { setEditingBusinessPartner(null); setModalType("partner"); }} onEdit={(partner) => { setEditingBusinessPartner(partner); setModalError(null); setModalType("partner"); }} partners={partners} />
        ) : activeSection === "items" ? (
          <ItemSection items={items} onAdd={() => setModalType("item")} />
        ) : activeSection === "bank-accounts" ? (
          <BankAccountSection
            accounts={bankAccounts}
            onAdd={() => {
              setEditingBankAccount(null);
              setModalError(null);
              setModalType("bank-account");
            }}
            onEdit={(account) => {
              setEditingBankAccount(account);
              setModalError(null);
              setModalType("bank-account");
            }}
          />
        ) : activeSection === "cards" ? (
          <CreditCardSection cards={creditCards} onAdd={() => setModalType("card")} />
        ) : activeSection === "account-subjects" ? (
          <AccountSubjectSection
            canTransitionBudget={canTransitionBudget}
            accessError={accountSubjectAccessError}
            onAdd={() => { setEditingAccountSubject(null); setModalError(null); setModalType("account-subject"); }}
            onEdit={(subject) => { setEditingAccountSubject(subject); setModalError(null); setModalType("account-subject"); }}
            onRegister={async (recommendations) => {
              const subjects = recommendations.map(buildAccountSubjectFromRecommendation);
              const registrationInputs = recommendations.map((recommendation) => ({
                ...buildAccountSubjectFromRecommendation(recommendation),
                budgetIds: recommendation.budgetIds ?? [],
              }));
              const savedSubjects = createAccountSubjects ? await createAccountSubjects(registrationInputs) : subjects;
              setAccountSubjects((current) => mergeAccountSubjects(current, savedSubjects));
            }}
            operatingCandidates={initialAccountSubjectCandidates}
            subjects={accountSubjects}
          />
        ) : null}
      </div>

      {modalType === "bank-account" ? (
        <BankAccountModal
          initialAccount={editingBankAccount}
          onClose={closeModal}
          onSave={async (input) => {
            setModalError(null);
            try {
              if (editingBankAccount) {
                const account = updateBankAccount ? await updateBankAccount(editingBankAccount.id, input) : buildUpdatedLocalBankAccount(editingBankAccount, input);
                setBankAccounts((current) => current.map((item) => (item.id === account.id ? account : item)));
              } else {
                const account = createBankAccount ? await createBankAccount(input) : buildLocalBankAccount(input);
                setBankAccounts((current) => [...current, account]);
              }
              closeModal();
            } catch (error) {
              setModalError(error instanceof Error ? error.message : "은행통장 저장에 실패했습니다.");
            }
          }}
          saveError={modalError}
        />
      ) : null}

      {modalType === "card" ? (
        <CreditCardModal
          onClose={closeModal}
          onSave={async (input) => {
            setModalError(null);
            try { const card = createCreditCard ? await createCreditCard(input) : buildLocalCreditCard(input); setCreditCards((current) => [...current, card]); closeModal(); }
            catch (error) { setModalError(error instanceof Error ? error.message : "신용카드 저장에 실패했습니다."); }
          }}
          saveError={modalError}
        />
      ) : null}
      {modalType === "partner" ? <BusinessPartnerModal initialPartner={editingBusinessPartner} onClose={closeModal} onSave={async (input) => { setModalError(null); try { if (editingBusinessPartner) { const partner = updateBusinessPartner ? await updateBusinessPartner(editingBusinessPartner.id, input) : buildUpdatedLocalPartner(editingBusinessPartner, input); setPartners((current) => current.map((item) => item.id === partner.id ? partner : item)); } else { const partner = createBusinessPartner ? await createBusinessPartner(input) : buildLocalPartner(input); setPartners((current) => [...current, partner]); } closeModal(); } catch (error) { setModalError(error instanceof Error ? error.message : "거래처 저장에 실패했습니다."); } }} saveError={modalError} /> : null}
      {modalType === "item" ? <ItemModal onClose={closeModal} onSave={async (input) => { setModalError(null); try { const item = createItem ? await createItem(input) : buildLocalItem(input); setItems((current) => [...current, item]); closeModal(); } catch (error) { setModalError(error instanceof Error ? error.message : "품목 저장에 실패했습니다."); } }} saveError={modalError} /> : null}
      {modalType === "account-subject" ? <AccountSubjectModal initialSubject={editingAccountSubject} onClose={closeModal} onSave={async (input) => { setModalError(null); try { const subject = manageAccountSubject ? await manageAccountSubject(editingAccountSubject?.id ?? null, input) : buildLocalManagedAccountSubject(editingAccountSubject, input); setAccountSubjects((current) => mergeManagedAccountSubject(current, subject)); closeModal(); } catch (error) { setModalError(error instanceof Error ? error.message : "계정과목 저장에 실패했어."); } }} saveError={modalError} subjects={accountSubjects} /> : null}
    </ErpShell>
  );
}

function PartnerSection({ loadError, onAdd, onEdit, partners }: { loadError?: string; onAdd: () => void; onEdit: (partner: BusinessPartner) => void; partners: BusinessPartner[] }) {
  const summary = getBusinessPartnerSummary(partners);

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 lg:flex-row lg:items-end lg:justify-between lg:p-7">
        <div>
          <p className="mb-3 inline-flex rounded-full bg-[var(--color-morning-tint)] px-3 py-1 text-xs font-semibold text-[var(--color-deep-cobalt)]">
            회계·자금 &gt; 기준정보 &gt; 거래처 관리 &gt; 유형선택 &gt; 건별등록/엑셀 일괄등록
          </p>
          <h1 className="text-3xl font-bold tracking-normal">거래처 관리</h1>
          <p className="mt-3 max-w-3xl text-base leading-7 text-[var(--color-stone)]">
            세금계산서 및 채권/채무 관리를 위한 거래처 정보를 등록합니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full" size="lg" variant="outline">
            <Upload className="size-4" />
            엑셀 일괄등록
          </Button>
          <Button className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" onClick={onAdd} size="lg">
            <Plus className="size-4" />
            건별등록
          </Button>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-4">
        {basicInfoWorkflows.map((workflow, index) => (
          <a
            className={
              index === 0
                ? "rounded-2xl border border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)] p-5"
                : "rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 transition hover:border-[var(--color-deep-cobalt)]"
            }
            href={
              workflow.title === "은행계좌 관리"
                ? "/basic-info?section=bank-accounts"
                : workflow.title === "법인카드 관리"
                  ? "/basic-info?section=cards"
                  : workflow.title === "계정과목 등록" || workflow.title === "계정과목 관리"
                    ? "/basic-info?section=account-subjects"
                  : workflow.title === "품목 관리"
                    ? "/basic-info?section=items"
                    : "/basic-info?section=partners"
            }
            key={workflow.title}
          >
            <p className="text-xs font-bold text-[var(--color-fog)]">업무흐름 {index + 1}</p>
            <p className="mt-3 text-lg font-bold">{workflow.title}</p>
            <p className="mt-2 text-sm leading-6 text-[var(--color-stone)]">{workflow.description}</p>
          </a>
        ))}
      </section>

      {loadError ? <p className="rounded-xl border border-[var(--color-sunset-soft)] bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-semibold text-[var(--color-tangerine)]" role="alert">{loadError}</p> : null}

      <section className="grid gap-4 lg:grid-cols-4">
        <SummaryTile label="등록 거래처" value={`${summary.totalPartners}건`} />
        <SummaryTile label="채권 거래처" value={`${summary.receivablePartners}건`} />
        <SummaryTile label="채무 거래처" value={`${summary.payablePartners}건`} />
        <SummaryTile label="정보 미비" value={`${summary.missingEvidenceProfiles}건`} />
      </section>

      <section className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-2 rounded-full border border-[var(--color-soft-border)] bg-white px-4 py-2.5 text-sm text-[var(--color-fog)] xl:w-[440px]">
            <Search className="size-4 shrink-0" />
            <span>거래처명 or 사업자(주민)번호 검색</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-[var(--color-cloud-veil)] px-3 py-2 text-sm font-semibold text-[var(--color-stone)]">유형선택</span>
            {businessPartnerFilters.map((filter) => (
              <button
                className="rounded-full border border-[var(--color-soft-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-stone)] first:bg-[var(--color-pressed-charcoal)] first:text-white"
                key={filter}
                type="button"
              >
                {filter}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--color-cloud-veil)] px-4 py-3 text-sm text-[var(--color-stone)]">
          <span>방법 A. 건별등록 / 방법 B. 엑셀일괄등록</span>
          <div className="flex flex-wrap gap-2">
            <Button className="rounded-full" size="sm" variant="outline">
              <FileSpreadsheet className="size-4" />
              엑셀 가져오기
            </Button>
            <Button className="rounded-full" size="sm" variant="outline">
              <Download className="size-4" />
              엑셀 내보내기
            </Button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left text-sm">
            <thead className="bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)]">
              <tr>
                <th className="px-4 py-3 text-center">코드</th>
                <th className="px-4 py-3 text-center">유형</th>
                <th className="px-4 py-3 text-center">사업자구분</th>
                <th className="px-4 py-3 text-center">거래처명</th>
                <th className="px-4 py-3 text-center">사업자(주민)번호</th>
                <th className="px-4 py-3 text-center">대표자</th>
                <th className="px-4 py-3 text-center">업태</th>
                <th className="px-4 py-3 text-center">종목</th>
                <th className="px-4 py-3 text-center">프로젝트</th>
                <th className="px-4 py-3 text-center">채권/채무</th>
                <th className="px-4 py-3 text-center">잔액</th>
                <th className="px-4 py-3 text-center">정보</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-soft-border)]">
              {partners.length ? partners.map((partner) => (
                <tr className="bg-white/70" key={partner.id}>
                  <td className="px-4 py-4 font-semibold">{partner.code}</td>
                  <td className="px-4 py-4">
                    <Badge value={partner.type} />
                  </td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{partner.ownerType}</td>
                  <td className="px-4 py-4 font-semibold">{partner.name}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{partner.registrationNo}</td>
                  <td className="px-4 py-4">{partner.representative}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{partner.businessCategory}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{partner.businessItem}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{partner.projectScope}</td>
                  <td className="px-4 py-4">
                    <Badge value={partner.balanceType} />
                  </td>
                  <td className="px-4 py-4 text-right font-semibold">{formatKrw(partner.balanceAmount)}</td>
                  <td className="px-4 py-4">
                    <div className="flex items-center justify-center gap-2"><Badge value={partner.evidenceProfileStatus} /><button aria-label={`${partner.name} 수정`} className="inline-flex size-8 items-center justify-center rounded-full border border-[var(--color-soft-border)] text-[var(--color-stone)] transition hover:border-[var(--color-deep-cobalt)] hover:text-[var(--color-deep-cobalt)]" onClick={() => onEdit(partner)} title="거래처 수정" type="button"><Pencil className="size-3.5" /></button></div>
                  </td>
                </tr>
              )) : <tr><td className="px-4 py-10 text-center text-[var(--color-stone)]" colSpan={12}>등록된 거래처가 없습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ItemSection({ items, onAdd }: { items: RegisteredItem[]; onAdd: () => void }) {
  return <>
    <RegistrationHeader actionLabel="품목 추가" description="전표 적요와 거래 분류에 사용할 품목 기본정보를 등록합니다." onAdd={onAdd} title="품목 관리" />
    <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
      <table className="w-full border-collapse text-left text-sm"><thead className="bg-[var(--color-cloud-veil)] text-xs text-[var(--color-stone)]"><tr>{["품목코드", "품목명", "분류", "단위", "설명", "사용여부"].map((label) => <th className="px-4 py-3 text-center" key={label}>{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-[var(--color-soft-border)]">{items.length ? items.map((item) => <tr key={item.id}><td className="px-4 py-4 font-semibold">{item.code}</td><td className="px-4 py-4 font-semibold">{item.name}</td><td className="px-4 py-4">{item.category}</td><td className="px-4 py-4">{item.unit}</td><td className="px-4 py-4 text-[var(--color-stone)]">{item.description}</td><td className="px-4 py-4"><Badge value={item.usageStatus} /></td></tr>) : <tr><td className="px-4 py-10 text-center text-[var(--color-stone)]" colSpan={6}>등록된 품목이 없습니다.</td></tr>}</tbody></table>
    </section>
  </>;
}

function AccountSubjectSection({
  canTransitionBudget,
  accessError,
  onAdd,
  onEdit,
  onRegister,
  operatingCandidates,
  subjects,
}: {
  accessError?: string;
  canTransitionBudget?: boolean;
  onAdd: () => void;
  onEdit: (subject: RegisteredAccountSubject) => void;
  onRegister: (recommendations: DisplayAccountSubjectRecommendation[]) => Promise<void>;
  operatingCandidates?: OperatingAccountSubjectCandidate[];
  subjects: RegisteredAccountSubject[];
}) {
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fallbackRecommendations = getSelectableAccountSubjectRecommendations(subjects);
  const registeredNames = new Set(subjects.map((subject) => subject.name));
  const selectableRecommendations: DisplayAccountSubjectRecommendation[] = accessError ? [] : operatingCandidates === undefined
    ? fallbackRecommendations
    : [
      ...operatingCandidates.filter((recommendation) => !registeredNames.has(recommendation.name)),
      ...accountSubjectRecommendations.filter((recommendation) => recommendation.source === "수지분석표" && !registeredNames.has(recommendation.name)),
    ];
  const selectedRecommendations = selectableRecommendations.filter((item) => selectedCodes.includes(item.code));
  const operatingRecommendations = selectableRecommendations.filter((item) => item.source === "운영비 예산안");
  const feasibilityRecommendations = selectableRecommendations.filter((item) => item.source === "수지분석표");
  const summary = getAccountSubjectSummary(subjects);

  function toggleRecommendation(code: string) {
    setSelectedCodes((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
  }

  async function registerSelected() {
    if (selectedRecommendations.length === 0) {
      return;
    }

    setSaveError(null);
    setIsSaving(true);

    try {
      await onRegister(selectedRecommendations);
      setSelectedCodes([]);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "계정과목 등록에 실패했습니다.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 lg:flex-row lg:items-end lg:justify-between lg:p-7">
        <div>
          <p className="mb-3 inline-flex rounded-full bg-[var(--color-morning-tint)] px-3 py-1 text-xs font-semibold text-[var(--color-deep-cobalt)]">
            회계·자금 &gt; 기준정보 &gt; 계정과목 관리
          </p>
          <h1 className="text-3xl font-bold tracking-normal">계정과목 관리</h1>
          <p className="mt-3 max-w-3xl text-base leading-7 text-[var(--color-stone)]">
            ERP에서 계정과목을 직접 생성·수정하고 주요 계정과목의 표시순서를 관리해. Ledger 분류는 아래 ERP 계정과목에 연결할 때만 참고해.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full" onClick={onAdd} size="lg" type="button" variant="outline">
            <Plus className="size-4" />
            ERP 계정과목 추가
          </Button>
          {canTransitionBudget && (
            <Link className="inline-flex items-center rounded-full bg-blue-50 px-4 py-2 text-sm font-bold text-blue-800 hover:bg-blue-100" href="/basic-info/operating-2026">
              2026년 예산·계정 전환
            </Link>
          )}
          <Button
            className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]"
            disabled={selectedRecommendations.length === 0 || isSaving}
            onClick={registerSelected}
            size="lg"
            type="button"
          >
            <Plus className="size-4" />
            선택 항목 등록
          </Button>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-4">
        <SummaryTile label="사용 계정과목" value={`${summary.activeSubjects}개`} />
        <SummaryTile label="수입 계정" value={`${summary.incomeSubjects}개`} />
        <SummaryTile label="지출 계정" value={`${summary.expenseSubjects}개`} />
        <SummaryTile label="수지분석 연계" value={`${summary.valueOnReadySubjects}개`} />
      </section>

      {accessError ? (
        <section className="rounded-2xl border border-[var(--color-butter-soft)] bg-[var(--color-butter-soft)] p-5" role="alert">
          <h2 className="font-bold">계정과목 관리 로그인이 필요해</h2>
          <p className="mt-2 text-sm text-[var(--color-stone)]">{accessError}</p>
          <Link className="mt-3 inline-block rounded-full bg-[var(--color-pressed-charcoal)] px-4 py-2 text-sm font-semibold text-white" href="/finance">정산 업무 로그인</Link>
        </section>
      ) : null}

      {!accessError ? <section className="grid gap-4 xl:grid-cols-2">
        <RecommendationPanel
          description="급여, 임대료, 통신비처럼 매월 운영비 예산과 연결되는 계정과목입니다."
          recommendations={operatingRecommendations}
          selectedCodes={selectedCodes}
          title="업로드한 운영비 예산 기준"
          onToggle={toggleRecommendation}
        />
        <RecommendationPanel
          description="토지비, 공사비, 금융비용처럼 ValueOn 수지분석 항목과 비교할 수 있는 계정과목입니다."
          recommendations={feasibilityRecommendations}
          selectedCodes={selectedCodes}
          title="수지분석표 기준"
          onToggle={toggleRecommendation}
        />
      </section> : null}

      {saveError ? <p className="rounded-xl bg-[var(--color-sunset-soft)] px-4 py-3 text-sm font-semibold text-[var(--color-tangerine)]">{saveError}</p> : null}

      <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
        <div className="border-b border-[var(--color-soft-border)] px-5 py-4">
          <h2 className="text-lg font-bold">등록된 계정과목</h2>
          <p className="mt-1 text-sm text-[var(--color-stone)]">전표, 은행거래 매칭, 운영비 예산, 수지분석 비교에 공통으로 사용합니다.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
            <thead className="bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)]">
              <tr>
                <th className="px-4 py-3 text-center">계정과목</th>
                <th className="px-4 py-3 text-center">중요도</th>
                <th className="px-4 py-3 text-center">수입/지출</th>
                <th className="px-4 py-3 text-center">차대변</th>
                <th className="px-4 py-3 text-center">업무분류</th>
                <th className="px-4 py-3 text-center">출처</th>
                <th className="px-4 py-3 text-center">별칭</th>
                <th className="px-4 py-3 text-center">설명</th>
                <th className="px-4 py-3 text-center">사용</th>
                <th className="px-4 py-3 text-center">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-soft-border)]">
              {subjects.map((subject) => (
                <tr className="bg-white/70" key={subject.id}>
                  <td className="px-4 py-4 font-semibold"><span className="block">{subject.name}</span><span className="text-xs font-normal text-[var(--color-stone)]">{subject.code}</span></td>
                  <td className="px-4 py-4 text-center">{subject.isPrimary ? <span className="rounded-full bg-[var(--color-butter-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--color-mustard)]">주요 {subject.primaryOrder || ""}</span> : "-"}</td>
                  <td className="px-4 py-4">
                    <Badge value={subject.subjectType ?? "미확정"} />
                  </td>
                  <td className="px-4 py-4">{subject.normalBalance ?? "미확정"}</td>
                  <td className="px-4 py-4">{subject.businessCategory}</td>
                  <td className="px-4 py-4">
                    <Badge value={subject.source ?? "미확정"} />
                  </td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{subject.aliases.join(", ") || "-"}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{subject.description}</td>
                  <td className="px-4 py-4">
                    <Badge value={subject.isActive ? "사용" : "사용안함"} />
                  </td>
                  <td className="px-4 py-4 text-center"><Button aria-label={`${subject.name} 수정`} onClick={() => onEdit(subject)} size="sm" type="button" variant="outline"><Pencil className="size-4" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function RecommendationPanel({
  description,
  onToggle,
  recommendations,
  selectedCodes,
  title,
}: {
  description: string;
  onToggle: (code: string) => void;
  recommendations: DisplayAccountSubjectRecommendation[];
  selectedCodes: string[];
  title: string;
}) {
  return (
    <section className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--color-stone)]">{description}</p>
        </div>
        <span className="rounded-full bg-[var(--color-cloud-veil)] px-3 py-1 text-xs font-semibold text-[var(--color-stone)]">{recommendations.length}개</span>
      </div>
      <div className="grid max-h-[420px] gap-2 overflow-y-auto pr-1">
        {recommendations.map((recommendation) => {
          const isSelected = selectedCodes.includes(recommendation.code);

          return (
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                isSelected ? "border-[var(--color-deep-cobalt)] bg-[var(--color-morning-tint)]" : "border-[var(--color-soft-border)] bg-white"
              }`}
              key={recommendation.code}
            >
              <input
                aria-label={`추천 계정과목 ${recommendation.name} 선택`}
                checked={isSelected}
                className="mt-1 size-4"
                onChange={() => onToggle(recommendation.code)}
                type="checkbox"
              />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{recommendation.name}</span>
                  <span className="rounded-full bg-[var(--color-butter-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--color-mustard)]">{recommendation.businessCategory}</span>
                  {"mappingStatus" in recommendation && recommendation.mappingStatus === "POLICY_REVIEW" ? (
                    <span className="rounded-full bg-[var(--color-sunset-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--color-tangerine)]">정책 확인 필요</span>
                  ) : null}
                </span>
                <span className="mt-1 block text-sm leading-6 text-[var(--color-stone)]">{recommendation.description}</span>
                {"mappingNote" in recommendation && recommendation.mappingNote ? (
                  <span className="mt-1 block text-xs leading-5 text-[var(--color-tangerine)]">{recommendation.mappingNote}</span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

function BankAccountSection({
  accounts,
  onAdd,
  onEdit,
}: {
  accounts: RegisteredBankAccount[];
  onAdd: () => void;
  onEdit: (account: RegisteredBankAccount) => void;
}) {
  return (
    <>
      <RegistrationHeader
        actionLabel="은행통장 추가"
        description="조합 신탁계좌, 운영계좌, 토지비 계좌 등 계좌 기본정보를 등록하고 연동 상태를 확인합니다."
        onAdd={onAdd}
        title="은행계좌 관리"
      />

      <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1720px] border-collapse text-left text-sm">
            <thead className="bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)]">
              <tr>
                <th className="px-4 py-3 text-center">연번</th>
                <th className="px-4 py-3 text-center">통장명의</th>
                <th className="px-4 py-3 text-center">금융기관명</th>
                <th className="px-4 py-3 text-center">계좌번호</th>
                <th className="px-4 py-3 text-center">개설목적</th>
                <th className="px-4 py-3 text-center">계좌구분</th>
                <th className="px-4 py-3 text-center">개설일자</th>
                <th className="px-4 py-3 text-center">해지일자</th>
                <th className="px-4 py-3 text-center">확인일자</th>
                <th className="px-4 py-3 text-center">현재잔액</th>
                <th className="px-4 py-3 text-center">사용여부</th>
                <th className="px-4 py-3 text-center">최근 동기화</th>
                <th className="px-4 py-3 text-center">연동상태</th>
                <th className="px-4 py-3 text-center">미매칭</th>
                <th className="px-4 py-3 text-center">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-soft-border)]">
              {accounts.length === 0 ? (
                <tr className="bg-white/70">
                  <td className="px-4 py-10 text-center text-[var(--color-stone)]" colSpan={15}>
                    등록된 은행통장이 없습니다.
                  </td>
                </tr>
              ) : (
                accounts.map((account, index) => (
                  <tr className="bg-white/70" key={account.id}>
                    <td className="px-4 py-4 text-center text-[var(--color-stone)]">{index + 1}</td>
                    <td className="px-4 py-4 font-semibold">{account.accountName}</td>
                    <td className="px-4 py-4 text-[var(--color-stone)]">{account.bankName}</td>
                    <td className="px-4 py-4">{account.accountNo}</td>
                    <td className="px-4 py-4">{account.accountPurpose || "-"}</td>
                    <td className="px-4 py-4">{account.accountType}</td>
                    <td className="px-4 py-4 text-[var(--color-stone)]">{account.createdAt}</td>
                    <td className="px-4 py-4 text-[var(--color-stone)]">{account.closedAt || "-"}</td>
                    <td className="px-4 py-4 text-[var(--color-stone)]">{account.verifiedAt || "-"}</td>
                    <td className="px-4 py-4 text-right font-semibold">{account.currentBalance === null || account.currentBalance === undefined ? "-" : formatKrw(account.currentBalance)}</td>
                    <td className="px-4 py-4">
                      <Badge value={account.usageStatus} />
                    </td>
                    <td className="px-4 py-4 text-[var(--color-stone)]">{account.lastSyncedAt}</td>
                    <td className="px-4 py-4">
                      <Badge value={account.status} />
                    </td>
                    <td className="px-4 py-4 text-right font-semibold">{account.unmatchedCount}건</td>
                    <td className="px-4 py-4 text-right">
                      <Button className="rounded-full" onClick={() => onEdit(account)} size="sm" type="button" variant="outline">
                        <Pencil className="size-3.5" />
                        수정
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function CreditCardSection({ cards, onAdd }: { cards: RegisteredCreditCard[]; onAdd: () => void }) {
  return (
    <>
      <RegistrationHeader
        actionLabel="신용카드 추가"
        description="법인카드, 업무대행 카드 등 카드 기본정보와 인증정보를 등록하고 사용 상태를 관리합니다."
        onAdd={onAdd}
        title="법인카드 관리"
      />

      <section className="overflow-hidden rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
            <thead className="bg-[var(--color-cloud-veil)] text-xs font-semibold text-[var(--color-stone)]">
              <tr>
                <th className="px-4 py-3 text-center">카드사</th>
                <th className="px-4 py-3 text-center">카드명</th>
                <th className="px-4 py-3 text-center">카드번호</th>
                <th className="px-4 py-3 text-center">카드구분</th>
                <th className="px-4 py-3 text-center">카드 발급일</th>
                <th className="px-4 py-3 text-center">사용여부</th>
                <th className="px-4 py-3 text-center">결제은행</th>
                <th className="px-4 py-3 text-center">사용한도</th>
                <th className="px-4 py-3 text-center">최근 동기화</th>
                <th className="px-4 py-3 text-center">연동상태</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-soft-border)]">
              {cards.map((card) => (
                <tr className="bg-white/70" key={card.id}>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{card.cardCompany}</td>
                  <td className="px-4 py-4 font-semibold">{card.cardName}</td>
                  <td className="px-4 py-4">{card.cardNo}</td>
                  <td className="px-4 py-4">{card.cardType}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{card.createdAt}</td>
                  <td className="px-4 py-4">
                    <Badge value={card.usageStatus} />
                  </td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{card.settlementBank}</td>
                  <td className="px-4 py-4 text-right font-semibold">{formatKrw(card.limitAmount)}</td>
                  <td className="px-4 py-4 text-[var(--color-stone)]">{card.lastSyncedAt}</td>
                  <td className="px-4 py-4">
                    <Badge value={card.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function RegistrationHeader({
  actionLabel,
  description,
  onAdd,
  title,
}: {
  actionLabel: string;
  description: string;
  onAdd: () => void;
  title: string;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 lg:flex-row lg:items-end lg:justify-between lg:p-7">
      <div>
        <p className="mb-3 inline-flex rounded-full bg-[var(--color-morning-tint)] px-3 py-1 text-xs font-semibold text-[var(--color-deep-cobalt)]">
          회계·자금 &gt; 기준정보 &gt; {title}
        </p>
        <h1 className="text-3xl font-bold tracking-normal">{title}</h1>
        <p className="mt-3 max-w-3xl text-base leading-7 text-[var(--color-stone)]">{description}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="rounded-full" size="lg" variant="outline">
          <Upload className="size-4" />
          엑셀 가져오기
        </Button>
        <Button className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" onClick={onAdd} size="lg">
          <Plus className="size-4" />
          {actionLabel}
        </Button>
      </div>
    </section>
  );
}

function BankAccountModal({
  initialAccount,
  onClose,
  onSave,
  saveError,
}: {
  initialAccount?: RegisteredBankAccount | null;
  onClose: () => void;
  onSave: (input: BankAccountInput) => Promise<void>;
  saveError: string | null;
}) {
  const isEditMode = Boolean(initialAccount);
  const [form, setForm] = useState({
    accountPurpose: initialAccount?.accountPurpose ?? "",
    accountName: initialAccount?.accountName ?? "",
    accountNo: initialAccount?.accountNo ?? "",
    accountType: initialAccount?.accountType ?? ("운영계좌" as RegisteredBankAccount["accountType"]),
    bankName: initialAccount?.bankName ?? "우리은행",
    closedAt: initialAccount?.closedAt ?? "",
    createdAt: initialAccount?.createdAt ?? getTodayDate(),
    currentBalance: initialAccount?.currentBalance === null || initialAccount?.currentBalance === undefined ? "" : String(initialAccount.currentBalance),
    verifiedAt: initialAccount?.verifiedAt ?? "",
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await onSave({
      accountName: form.accountName,
      accountNo: form.accountNo,
      accountPurpose: form.accountPurpose,
      accountType: form.accountType,
      bankName: form.bankName,
      closedAt: form.closedAt,
      createdAt: form.createdAt || getTodayDate(),
      currentBalance: form.currentBalance.trim() ? Number(form.currentBalance) : null,
      verifiedAt: form.verifiedAt,
    });
  }

  return (
    <ModalFrame onClose={onClose} title={isEditMode ? "은행통장 수정" : "은행통장 등록"}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        <FormInput label="통장명의" onChange={(value) => setForm((current) => ({ ...current, accountName: value }))} value={form.accountName} />
        <FormInput label="금융기관명" onChange={(value) => setForm((current) => ({ ...current, bankName: value }))} value={form.bankName} />
        <FormInput label="계좌번호" onChange={(value) => setForm((current) => ({ ...current, accountNo: value }))} value={form.accountNo} />
        <FormInput label="개설목적" onChange={(value) => setForm((current) => ({ ...current, accountPurpose: value }))} value={form.accountPurpose} />
        <FormInput label="개설일자" onChange={(value) => setForm((current) => ({ ...current, createdAt: value }))} type="date" value={form.createdAt} />
        <FormInput label="해지일자" onChange={(value) => setForm((current) => ({ ...current, closedAt: value }))} type="date" value={form.closedAt} />
        <FormInput label="확인일자" onChange={(value) => setForm((current) => ({ ...current, verifiedAt: value }))} type="date" value={form.verifiedAt} />
        <FormInput label="현재잔액" onChange={(value) => setForm((current) => ({ ...current, currentBalance: value }))} type="number" value={form.currentBalance} />
        <label className="grid gap-1.5 text-sm font-semibold">
          계좌구분
          <select
            className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
            onChange={(event) => setForm((current) => ({ ...current, accountType: event.target.value as RegisteredBankAccount["accountType"] }))}
            value={form.accountType}
          >
            <option>신탁계좌</option>
            <option>운영계좌</option>
            <option>토지비계좌</option>
          </select>
        </label>
        {saveError ? <p className="rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold text-[var(--color-tangerine)] sm:col-span-2">{saveError}</p> : null}
        <div className="sm:col-span-2"><ModalActions onClose={onClose} /></div>
      </form>
    </ModalFrame>
  );
}

function AccountSubjectModal({
  initialSubject,
  onClose,
  onSave,
  saveError,
  subjects,
}: {
  initialSubject: RegisteredAccountSubject | null;
  onClose: () => void;
  onSave: (input: AccountSubjectManagementInput) => Promise<void>;
  saveError: string | null;
  subjects: RegisteredAccountSubject[];
}) {
  const [form, setForm] = useState({
    aliases: initialSubject?.aliases.join(", ") ?? "",
    businessCategory: initialSubject?.businessCategory ?? "미분류",
    code: initialSubject?.code ?? "",
    description: initialSubject?.description ?? "",
    isActive: initialSubject?.isActive ?? true,
    isPrimary: initialSubject?.isPrimary ?? false,
    name: initialSubject?.name ?? "",
    normalBalance: initialSubject?.normalBalance ?? "차변",
    parentId: initialSubject?.parentId ?? "",
    primaryOrder: String(initialSubject?.primaryOrder ?? 0),
    sortOrder: String(initialSubject?.sortOrder ?? 0),
    subjectType: initialSubject?.subjectType ?? "지출",
  });

  return (
    <ModalFrame onClose={onClose} title={initialSubject ? "ERP 계정과목 수정" : "ERP 계정과목 추가"}>
      <form className="grid max-h-[72vh] gap-4 overflow-y-auto pr-1 sm:grid-cols-2" onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          aliases: form.aliases.split(",").map((value) => value.trim()).filter(Boolean),
          businessCategory: form.businessCategory as AccountSubjectManagementInput["businessCategory"],
          code: form.code.trim(),
          description: form.description.trim(),
          isActive: form.isActive,
          isPrimary: form.isPrimary && form.isActive,
          name: form.name.trim(),
          normalBalance: form.normalBalance as AccountSubjectManagementInput["normalBalance"],
          parentId: form.parentId || null,
          primaryOrder: Number(form.primaryOrder) || 0,
          sortOrder: Number(form.sortOrder) || 0,
          subjectType: form.subjectType as AccountSubjectManagementInput["subjectType"],
        });
      }}>
        <FormInput label="계정코드" onChange={(value) => setForm((current) => ({ ...current, code: value }))} value={form.code} />
        <FormInput label="계정과목명" onChange={(value) => setForm((current) => ({ ...current, name: value }))} value={form.name} />
        <FormSelect label="수입/지출 유형" onChange={(value) => setForm((current) => ({ ...current, subjectType: value as typeof current.subjectType }))} options={["수입", "지출", "자산", "부채", "정산"]} value={form.subjectType} />
        <FormSelect label="차대변" onChange={(value) => setForm((current) => ({ ...current, normalBalance: value as typeof current.normalBalance }))} options={["차변", "대변"]} value={form.normalBalance} />
        <FormSelect label="업무분류" onChange={(value) => setForm((current) => ({ ...current, businessCategory: value as typeof current.businessCategory }))} options={["수입", "인건비", "운영비", "사업추진비", "토지비", "공사비", "인허가·부담금", "분양제비용", "기타개발비", "등기·법무비", "금융비용", "정산·환불", "미분류"]} value={form.businessCategory} />
        <label className="grid gap-1.5 text-sm font-semibold">상위 계정과목<select className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm" onChange={(event) => setForm((current) => ({ ...current, parentId: event.target.value }))} value={form.parentId}><option value="">없음</option>{subjects.filter((subject) => subject.isActive && subject.id !== initialSubject?.id).map((subject) => <option key={subject.id} value={subject.id}>{subject.code} · {subject.name}</option>)}</select></label>
        <FormInput label="별칭 (쉼표 구분)" onChange={(value) => setForm((current) => ({ ...current, aliases: value }))} value={form.aliases} />
        <FormInput label="설명" onChange={(value) => setForm((current) => ({ ...current, description: value }))} value={form.description} />
        <FormInput label="전체 표시순서" onChange={(value) => setForm((current) => ({ ...current, sortOrder: value }))} type="number" value={form.sortOrder} />
        <FormInput label="주요 표시순서" onChange={(value) => setForm((current) => ({ ...current, primaryOrder: value }))} type="number" value={form.primaryOrder} />
        <label className="flex items-center gap-2 rounded-lg border border-[var(--color-soft-border)] p-3 text-sm font-semibold"><input checked={form.isPrimary} onChange={(event) => setForm((current) => ({ ...current, isPrimary: event.target.checked }))} type="checkbox" />주요 계정과목으로 표시</label>
        <label className="flex items-center gap-2 rounded-lg border border-[var(--color-soft-border)] p-3 text-sm font-semibold"><input checked={form.isActive} onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))} type="checkbox" />사용 중</label>
        {initialSubject?.source === "Ledger 원장" ? <p className="rounded-lg bg-[var(--color-morning-tint)] p-3 text-sm text-[var(--color-deep-cobalt)] sm:col-span-2">Ledger에서 가져온 출처 표시는 보존하지만, 이후 이름·분류·사용 여부는 ERP에서 관리해.</p> : null}
        {saveError ? <div className="sm:col-span-2"><SaveError message={saveError} /></div> : null}
        <div className="sm:col-span-2"><ModalActions onClose={onClose} /></div>
      </form>
    </ModalFrame>
  );
}

function buildLocalBankAccount(input: BankAccountInput): RegisteredBankAccount {
  return {
    ...input,
    id: `bank-${Date.now()}`,
    lastSyncedAt: "미연동",
    status: "확인필요",
    unmatchedCount: 0,
    usageStatus: "사용",
  };
}

function buildUpdatedLocalBankAccount(account: RegisteredBankAccount, input: BankAccountInput): RegisteredBankAccount {
  return {
    ...account,
    ...input,
  };
}

function buildLocalPartner(input: BusinessPartnerInput): BusinessPartner {
  return { ...input, address: input.address, balanceAmount: 0, code: `BP-${Date.now()}`, evidenceProfileStatus: "미비", id: `partner-${Date.now()}`, registrationSource: "직접등록" };
}

function buildUpdatedLocalPartner(partner: BusinessPartner, input: BusinessPartnerInput): BusinessPartner {
  return { ...partner, ...input, evidenceProfileStatus: input.name.trim() && input.registrationNo.trim() && input.representative.trim() ? "완료" : "미비" };
}

function buildLocalItem(input: ItemInput): RegisteredItem {
  return { ...input, id: `item-${Date.now()}`, usageStatus: "사용" };
}

function buildLocalCreditCard(input: CreditCardInput): RegisteredCreditCard {
  return { ...input, cardNo: maskCardNo(input.cardNo), id: `card-${Date.now()}`, lastSyncedAt: "미연동", limitAmount: 0, settlementBank: "미지정", status: "확인필요", usageStatus: "사용" };
}

function mergeAccountSubjects(current: RegisteredAccountSubject[], additions: RegisteredAccountSubject[]) {
  const existingNames = new Set(current.map((subject) => subject.name));
  const nextSubjects = additions.filter((subject) => !existingNames.has(subject.name));

  return [...current, ...nextSubjects].sort((left, right) => left.sortOrder - right.sortOrder || left.code.localeCompare(right.code));
}

function mergeManagedAccountSubject(current: RegisteredAccountSubject[], subject: RegisteredAccountSubject) {
  const next = current.some((item) => item.id === subject.id)
    ? current.map((item) => item.id === subject.id ? subject : item)
    : [...current, subject];
  return next.sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary)
    || (left.primaryOrder ?? 0) - (right.primaryOrder ?? 0)
    || left.sortOrder - right.sortOrder
    || left.code.localeCompare(right.code));
}

function buildLocalManagedAccountSubject(initial: RegisteredAccountSubject | null, input: AccountSubjectManagementInput): RegisteredAccountSubject {
  return { ...input, id: initial?.id ?? `account-subject-${Date.now()}`, source: initial?.source ?? "직접등록" };
}

function BusinessPartnerModal({ initialPartner, onClose, onSave, saveError }: { initialPartner: BusinessPartner | null; onClose: () => void; onSave: (input: BusinessPartnerInput) => Promise<void>; saveError: string | null }) {
  const [form, setForm] = useState<BusinessPartnerInput>(initialPartner ? { address: initialPartner.address ?? "", balanceType: initialPartner.balanceType, businessCategory: initialPartner.businessCategory, businessItem: initialPartner.businessItem, name: initialPartner.name, ownerType: initialPartner.ownerType, phone: initialPartner.phone, projectScope: initialPartner.projectScope, registrationNo: initialPartner.registrationNo, representative: initialPartner.representative, type: initialPartner.type } : { address: "", balanceType: "채무", businessCategory: "", businessItem: "", name: "", ownerType: "사업자", phone: "", projectScope: "회계/자금", registrationNo: "", representative: "", type: "매입" });
  const change = <K extends keyof BusinessPartnerInput>(key: K, value: BusinessPartnerInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  return <ModalFrame onClose={onClose} title={initialPartner ? "거래처 정보 수정" : "거래처 건별등록"}><form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void onSave(form); }}>
    <div className="grid gap-4 sm:grid-cols-2"><FormInput label="거래처명" onChange={(v) => change("name", v)} value={form.name} /><FormInput label="사업자등록번호" onChange={(v) => change("registrationNo", v)} value={form.registrationNo} /><FormInput label="대표자" onChange={(v) => change("representative", v)} value={form.representative} /><FormInput label="전화번호" onChange={(v) => change("phone", v)} value={form.phone} /><FormInput label="업태" onChange={(v) => change("businessCategory", v)} value={form.businessCategory} /><FormInput label="종목" onChange={(v) => change("businessItem", v)} value={form.businessItem} /></div>
    <FormInput label="주소" onChange={(v) => change("address", v)} value={form.address ?? ""} />
    <FormInput label="프로젝트" onChange={(v) => change("projectScope", v)} value={form.projectScope} />
    <div className="grid gap-4 sm:grid-cols-3"><FormSelect label="거래유형" onChange={(v) => change("type", v as BusinessPartnerInput["type"])} options={["매출","매입","혼합"]} value={form.type} /><FormSelect label="사업자구분" onChange={(v) => change("ownerType", v as BusinessPartnerInput["ownerType"])} options={["사업자","개인"]} value={form.ownerType} /><FormSelect label="채권/채무" onChange={(v) => change("balanceType", v as BusinessPartnerInput["balanceType"])} options={["채권","채무","정산"]} value={form.balanceType} /></div>
    {saveError ? <SaveError message={saveError} /> : null}<ModalActions onClose={onClose} />
  </form></ModalFrame>;
}

function ItemModal({ onClose, onSave, saveError }: { onClose: () => void; onSave: (input: ItemInput) => Promise<void>; saveError: string | null }) {
  const [form, setForm] = useState<ItemInput>({ category: "운영비", code: "", description: "", name: "", unit: "식" });
  return <ModalFrame onClose={onClose} title="품목 등록"><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void onSave(form); }}><FormInput label="품목코드" onChange={(v) => setForm((c) => ({...c, code:v}))} value={form.code} /><FormInput label="품목명" onChange={(v) => setForm((c) => ({...c, name:v}))} value={form.name} /><FormInput label="분류" onChange={(v) => setForm((c) => ({...c, category:v}))} value={form.category} /><FormInput label="단위" onChange={(v) => setForm((c) => ({...c, unit:v}))} value={form.unit} /><FormInput label="설명" onChange={(v) => setForm((c) => ({...c, description:v}))} value={form.description} />{saveError ? <SaveError message={saveError} /> : null}<ModalActions onClose={onClose} /></form></ModalFrame>;
}

function CreditCardModal({ onClose, onSave, saveError }: { onClose: () => void; onSave: (input: CreditCardInput) => Promise<void>; saveError: string | null }) {
  const [form, setForm] = useState({
    cardCompany: "KB국민카드",
    cardName: "",
    cardNo: "",
    cardType: "법인카드" as RegisteredCreditCard["cardType"],
    createdAt: getTodayDate(),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    void onSave({ cardCompany: form.cardCompany || "KB국민카드", cardName: form.cardName || "신규 법인카드", cardNo: form.cardNo, cardType: form.cardType, createdAt: form.createdAt || getTodayDate() });
  }

  return (
    <ModalFrame onClose={onClose} title="신용카드 등록">
      <form className="grid gap-4" onSubmit={submit}>
        <FormInput label="카드사" onChange={(value) => setForm((current) => ({ ...current, cardCompany: value }))} value={form.cardCompany} />
        <FormInput label="카드명" onChange={(value) => setForm((current) => ({ ...current, cardName: value }))} value={form.cardName} />
        <FormInput label="카드번호" onChange={(value) => setForm((current) => ({ ...current, cardNo: value }))} value={form.cardNo} />
        <FormInput label="카드 발급일" onChange={(value) => setForm((current) => ({ ...current, createdAt: value }))} type="date" value={form.createdAt} />
        <label className="grid gap-1.5 text-sm font-semibold">
          카드구분
          <select
            className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
            onChange={(event) => setForm((current) => ({ ...current, cardType: event.target.value as RegisteredCreditCard["cardType"] }))}
            value={form.cardType}
          >
            <option>법인카드</option>
            <option>업무대행카드</option>
          </select>
        </label>
        {saveError ? <SaveError message={saveError} /> : null}
        <ModalActions onClose={onClose} />
      </form>
    </ModalFrame>
  );
}

function ModalFrame({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4">
      <section
        aria-labelledby="basic-info-modal-title"
        aria-modal="true"
        className="w-full max-w-xl rounded-xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5 shadow-2xl"
        role="dialog"
      >
        <div className="mb-4 flex items-center justify-between gap-4 border-b border-[var(--color-soft-border)] pb-3">
          <h2 className="text-lg font-bold" id="basic-info-modal-title">
            {title}
          </h2>
          <button
            aria-label="닫기"
            className="flex size-8 items-center justify-center rounded-full border border-[var(--color-soft-border)] text-[var(--color-stone)]"
            onClick={onClose}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function FormInput({ label, onChange, type = "text", value }: { label: string; onChange: (value: string) => void; type?: string; value: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold">
      {label}
      <input
        className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm font-medium text-[var(--color-midnight-ink)]"
        onChange={(event) => onChange(event.target.value)}
        type={type}
        value={value}
      />
    </label>
  );
}

function FormSelect({ label, onChange, options, value }: { label: string; onChange: (value: string) => void; options: string[]; value: string }) {
  return <label className="grid gap-1.5 text-sm font-semibold">{label}<select className="h-10 rounded-md border border-[var(--color-soft-border)] bg-white px-3 text-sm" onChange={(event) => onChange(event.target.value)} value={value}>{options.map((option) => <option key={option}>{option}</option>)}</select></label>;
}

function SaveError({ message }: { message: string }) {
  return <p className="rounded-lg bg-[var(--color-sunset-soft)] px-3 py-2 text-sm font-semibold text-[var(--color-tangerine)]">{message}</p>;
}

function getTodayDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function ModalActions({ onClose }: { onClose: () => void }) {
  return (
    <div className="mt-2 flex justify-end gap-2 border-t border-[var(--color-soft-border)] pt-4">
      <Button className="rounded-full" onClick={onClose} type="button" variant="outline">
        취소
      </Button>
      <Button className="rounded-full bg-[var(--color-pressed-charcoal)] px-5 text-white hover:bg-[var(--color-midnight-ink)]" type="submit">
        저장
      </Button>
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--color-soft-border)] bg-[var(--color-paper-white)] p-5">
      <p className="text-sm font-semibold text-[var(--color-stone)]">{label}</p>
      <p className="mt-3 text-2xl font-bold">{value}</p>
    </div>
  );
}
