import type { ReactNode } from "react";

import { Workspace } from "@/app/layout/AppLayout";
import { REPORTS_TABS } from "@/app/pages/sections";
import { PageHeader } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";

/** Frame of every report screen: header, the reports tab strip, workspace. */
export function ReportsFrame({ crumb, tools, children }: { crumb: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader title="Reports" breadcrumb={[{ label: "Reports" }, { label: crumb }]}>
        {tools}
      </PageHeader>
      <Workspace>
        <div className="no-print">
          <SubTabs tabs={REPORTS_TABS} label="Reports sections" />
        </div>
        {children}
      </Workspace>
    </>
  );
}
