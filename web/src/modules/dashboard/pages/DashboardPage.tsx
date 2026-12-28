import { mdiMonitorDashboard, mdiRefresh } from "@mdi/js";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationFilter } from "@/app/layout/LocationFilter";
import { useLocationScope } from "@/app/layout/locations";
import { DASHBOARD_TABS } from "@/app/pages/sections";
import { TREND_RANGES } from "@/modules/reports/api";
import type { TrendRange } from "@/modules/reports/api";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { PageHeader } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";

import { DASHBOARD_BODIES, RANGE_PAGES } from "./DashboardBodies";
import type { DashboardPageKey } from "./DashboardBodies";

const isPage = (p: string | undefined): p is DashboardPageKey => !!p && p in DASHBOARD_BODIES;
const isRange = (v: string | null): v is TrendRange => TREND_RANGES.some((r) => r.value === v);
/** The chosen range is kept for the session, so it carries over between the Power and Environment tabs. */
const RANGE_KEY = "dcim.dashboard.range";

/** Hours of a range value; 24 h when the value is unknown. */
export function rangeHours(value: string | null): number {
  return TREND_RANGES.find((r) => r.value === value)?.hours ?? 24;
}

/** Dashboard: five tabs for the chosen location. Each fits the screen; what it shows opens the page it comes from. */
export function DashboardPage() {
  const { page } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { locationId } = useLocationScope();
  const thresholds = useSystemThresholds();
  const client = useQueryClient();
  const fetching = useIsFetching({ queryKey: ["dashboard"] });

  if (!isPage(page)) return <Navigate to="/dashboard/overview" replace />;
  const Body = DASHBOARD_BODIES[page];
  const fromUrl = params.get("range");
  const saved = sessionStorage.getItem(RANGE_KEY);
  const range: TrendRange = isRange(fromUrl) ? fromUrl : isRange(saved) ? saved : "24h";
  const label = DASHBOARD_TABS.find((t) => t.to.endsWith(`/${page}`))?.label ?? page;

  return (
    <>
      <PageHeader title="Dashboard" breadcrumb={[{ label: "Dashboard" }, { label }]}>
        <LocationFilter />
        <ToolButton icon={mdiRefresh} label="Refresh" disabled={fetching > 0} onClick={() => void client.invalidateQueries({ queryKey: ["dashboard"] })} />
        <Button size="sm" icon={mdiMonitorDashboard} onClick={() => navigate(`/dashboard/noc?page=${page === "inventory" ? "overview" : page}`)}>
          NOC mode
        </Button>
      </PageHeader>
      <Workspace className="dash-page">
        <div className="dash-tabs">
          <SubTabs tabs={DASHBOARD_TABS} label="Dashboard sections" />
          {RANGE_PAGES.includes(page) ? (
            <ButtonGroup
              label="Trend range"
              size="sm"
              value={range}
              options={TREND_RANGES.map((r) => ({ value: r.value, label: r.label }))}
              onChange={(v) => {
                sessionStorage.setItem(RANGE_KEY, v);
                setParams((p) => {
                  p.set("range", v);
                  return p;
                }, { replace: true });
              }}
            />
          ) : null}
        </div>
        <Body locationId={locationId} thresholds={thresholds} hours={rangeHours(range)} />
      </Workspace>
    </>
  );
}
