import { MemberListPage } from "@/features/members/member-list-page";
import { redirect } from "next/navigation";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { ErpShell } from "@/components/erp-shell";
import { fetchPeopleOnMembersTable, type PeopleOnMembersTableParams } from "@/lib/peopleon/members-table";

type MembersRouteProps = {
  searchParams?: Promise<PeopleOnMembersTableParams>;
};

export default async function MembersRoute({ searchParams }: MembersRouteProps) {
  const viewer = await reimbursementIdentity().catch(() => null);
  if (!viewer) redirect("/");
  const params = (await searchParams) ?? {};
  const query = { tier: "등기조합원", ...params };
  const peopleOnMembers = await fetchPeopleOnMembersTable(query).catch(() => null);

  if (!peopleOnMembers?.pagination) {
    return <ErpShell activeLabel="조합원관리" userLabel={viewer.display_name}>
      <form role="alert" className="rounded-xl bg-white p-5">
        peopleON 조합원 명단을 불러오지 못했습니다.{" "}
        <button type="submit" className="text-blue-700 underline">다시 조회</button>
      </form>
    </ErpShell>;
  }
  return <MemberListPage userLabel={viewer.display_name} initialMembers={peopleOnMembers.rows} pagination={peopleOnMembers.pagination} query={query} />;
}
