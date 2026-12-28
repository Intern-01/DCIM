import type { ReactNode } from "react";

import { Workspace } from "@/app/layout/AppLayout";
import { REPORTS_TABS } from "@/app/pages/sections";
import { PageHeader } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";

/** Frame of every report: header with its main button, the reports tab strip, and the report in the rest of the screen. */
export function ReportsFrame({ crumb, tools, children }: { crumb: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader title="Reports" breadcrumb={[{ label: "Reports" }, { label: crumb }]}>
        {tools}
      </PageHeader>
      <Workspace className="flex flex-col">
        <SubTabs tabs={REPORTS_TABS} label="Reports sections" />
        <div className="report-body">{children}</div>
      </Workspace>
    </>
  );
}
