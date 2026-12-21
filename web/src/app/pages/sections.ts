import type { SubTab } from "@/shared/ui/SubTabs";

/** Sub-tabs of the tabs that have them (plan §5). The first entry is the tab's landing page. */
export const DASHBOARD_TABS: ReadonlyArray<SubTab> = [
  { label: "Overview", to: "/dashboard/overview" },
  { label: "Inventory", to: "/dashboard/inventory" },
  { label: "Space", to: "/dashboard/space" },
  { label: "Power", to: "/dashboard/power" },
  { label: "Environment", to: "/dashboard/environment" },
  { label: "Alarms", to: "/dashboard/alarms" },
];

export const EVENTS_TABS: ReadonlyArray<SubTab> = [
  { label: "Active alarms", to: "/events/active" },
  { label: "Alarm history", to: "/events/history" },
];

export const REPORTS_TABS: ReadonlyArray<SubTab> = [
  { label: "Assets", to: "/reports/assets" },
  { label: "Alarms", to: "/reports/alarms" },
  { label: "Trends", to: "/reports/trends" },
  { label: "Rack elevation", to: "/reports/elevation" },
];

export const SETTINGS_TABS: ReadonlyArray<SubTab> = [
  { label: "Locations", to: "/settings/locations" },
  { label: "Floor plans", to: "/settings/floor-plans" },
  { label: "Models", to: "/settings/models" },
  { label: "Users", to: "/settings/users" },
  { label: "Custom fields", to: "/settings/custom-fields" },
  { label: "Alarm rules", to: "/settings/alarm-rules" },
  { label: "Notifications", to: "/settings/notifications" },
  { label: "Data retention", to: "/settings/retention" },
  { label: "Audit log", to: "/settings/audit" },
];
