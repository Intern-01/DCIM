import type { ReactNode } from "react";

import { Workspace } from "@/app/layout/AppLayout";
import { SETTINGS_TABS } from "@/app/pages/sections";
import { PageHeader } from "@/shared/ui/PageHeader";
import type { Crumb } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";

interface SettingsFrameProps {
  /** Breadcrumb entries after "Settings". */
  crumbs: Crumb[];
  /** Page controls at the right of the header. */
  tools?: ReactNode;
  /** true = the page fills the workspace and scrolls inside its own panes. */
  fill?: boolean;
  children: ReactNode;
}

/** Frame of every settings screen: header, breadcrumb, the settings tab strip, workspace. */
export function SettingsFrame({ crumbs, tools, fill, children }: SettingsFrameProps) {
  return (
    <>
      <PageHeader title="Settings" breadcrumb={[{ label: "Settings" }, ...crumbs]}>
        {tools}
      </PageHeader>
      <Workspace className={fill ? "flex flex-col !overflow-hidden" : undefined}>
        <SubTabs tabs={SETTINGS_TABS} label="Settings sections" />
        {children}
      </Workspace>
    </>
  );
}
