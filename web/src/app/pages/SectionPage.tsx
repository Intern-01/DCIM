import { PageHeader } from "@/shared/ui/PageHeader";
import type { Crumb } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";
import type { SubTab } from "@/shared/ui/SubTabs";

import { Workspace } from "../layout/AppLayout";

interface SectionPageProps {
  title: string;
  breadcrumb?: Crumb[];
  tabs?: ReadonlyArray<SubTab>;
  children?: React.ReactNode;
}

/** Page frame used by every tab: header, optional sub-tab strip, workspace. Screens of later phases fill the workspace. */
export function SectionPage({ title, breadcrumb, tabs, children }: SectionPageProps) {
  return (
    <>
      <PageHeader title={title} breadcrumb={breadcrumb} />
      <Workspace>
        {tabs ? <SubTabs tabs={tabs} label={`${title} sections`} /> : null}
        {children}
      </Workspace>
    </>
  );
}
