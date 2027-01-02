import { HrPayrollPage } from "@/features/hr-payroll/hr-payroll-page";
import { sections, type HrPayrollSection } from "@/features/hr-payroll/hr-payroll-data";
import { payrollContext, readPayroll } from "@/features/hr-payroll/payroll-repository";
import { FinanceAccessPanel } from "@/features/finance/finance-access-panel";

export const dynamic = "force-dynamic";

export function parseHrPayrollSection(section: string | string[] | undefined): HrPayrollSection {
  const value = Array.isArray(section) ? section[0] : section;
  return value && Object.hasOwn(sections, value) ? value as HrPayrollSection : "summary";
}

export default async function HrPayrollRoute({ searchParams }: {
  searchParams?: Promise<{section?:string | string[]; year?:string; filter?: string}>;
}) {
  const params = await searchParams;
  const section = parseHrPayrollSection(params?.section);
  const payrollYear = section==="payroll-entry" || section==="settlement" || section==="bonus"
    ? Number(new Intl.DateTimeFormat("en", {year:"numeric",timeZone:"Asia/Seoul"}).format(new Date())) : 2026;
  const year = /^20\d\d$/.test(params?.year ?? "") ? Number(params?.year) : payrollYear;
  let data;
  try {
    data = await readPayroll(await payrollContext(),year);
  } catch (error) {
    return <FinanceAccessPanel title="인건비 현황" workspace="인사·급여" error={error} />;
  }
  return <HrPayrollPage key={year + section + (params?.filter ?? "")} data={data} year={year} initialSection={section} filter={params?.filter} />;
}
