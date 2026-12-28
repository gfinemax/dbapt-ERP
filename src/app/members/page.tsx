import { MemberListPage } from "@/features/members/member-list-page";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";
import { FinanceAccessError } from "@/features/finance/finance-access-error";
import { RetryRead } from "@/features/finance/retry-read";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ErpShell } from "@/components/erp-shell";
import { fetchPeopleOnMembersTable, type PeopleOnMembersTableParams } from "@/lib/peopleon/members-table";

type MembersRouteProps = {
  searchParams?: Promise<PeopleOnMembersTableParams>;
};

export default async function MembersRoute({ searchParams }: MembersRouteProps) {
  let viewer;
  try {
    viewer = await reimbursementIdentity();
    if (!viewer) throw new FinanceAccessError("AUTH_REQUIRED", "로그인이 필요합니다.");
  } catch (error) {
    return <FinanceAccessPanel title="조합원 명단" section="조합원관리" workspace="조합원관리" error={error} />;
  }
  const params = (await searchParams) ?? {};
  const query = { tier: "등기조합원", ...params };
  const peopleOnMembers = await fetchPeopleOnMembersTable(query).catch(() => null);

  if (!peopleOnMembers?.pagination) {
    return <ErpShell activeLabel="조합원관리" userLabel={viewer.display_name}>
      <section role="alert" className="rounded-xl bg-white p-5">
        peopleON 조합원 명단을 불러오지 못했습니다.{" "}
        <RetryRead />
      </section>
    </ErpShell>;
  }
  return <MemberListPage userLabel={viewer.display_name} initialMembers={peopleOnMembers.rows} pagination={peopleOnMembers.pagination} query={query} />;
}
