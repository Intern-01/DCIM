import type { ComponentType } from "react";
import { Navigate } from "react-router";
import type { RouteObject } from "react-router";

import { FloorPlanSetupPage } from "@/modules/settings/pages/FloorPlanSetupPage";
import { VisualizationPage } from "@/modules/visualization/pages/VisualizationPage";

import { LoginPage, ChangePasswordPage } from "@/modules/auth/pages/LoginPage";

import { AppLayout } from "./layout/AppLayout";
import { RequireAuth, RequireRole } from "./layout/RequireAuth";
import { SectionPage } from "./pages/SectionPage";
import { REPORTS_TABS, SETTINGS_TABS } from "./pages/sections";

/** A screen loaded on first visit, so the settings screens stay out of the first download. */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return async () => ({ Component: (await load())[name] });
}

/**
 * Route table (plan §5). Sign-in and the first password change stand alone; everything else needs a session.
 * Dashboard › Overview is the landing page; NOC mode runs outside the app frame; Settings is for administrators.
 */
const settingsRoutes: RouteObject[] = [
  { path: "settings", element: <Navigate to="/settings/locations" replace /> },
  { path: "settings/locations", lazy: page(() => import("@/modules/settings/pages/LocationsPage"), "LocationsPage") },
  { path: "settings/floor-plans", element: <FloorPlanSetupPage /> },
  { path: "settings/models", lazy: page(() => import("@/modules/settings/pages/ModelsPage"), "ModelsPage") },
  { path: "settings/models/:id", lazy: page(() => import("@/modules/settings/pages/ModelEditPage"), "ModelEditPage") },
  { path: "settings/custom-fields", lazy: page(() => import("@/modules/settings/pages/CustomFieldsPage"), "CustomFieldsPage") },
  { path: "settings/alarm-rules", lazy: page(() => import("@/modules/settings/pages/AlarmRulesPage"), "AlarmRulesPage") },
  { path: "settings/notifications", lazy: page(() => import("@/modules/settings/pages/NotificationsPage"), "NotificationsPage") },
  { path: "settings/system", lazy: page(() => import("@/modules/settings/pages/SystemPage"), "SystemPage") },
  { path: "settings/retention", element: <Navigate to="/settings/system" replace /> },
  { path: "settings/audit", lazy: page(() => import("@/modules/settings/pages/AuditPage"), "AuditPage") },
  { path: "settings/users", lazy: page(() => import("@/modules/settings/pages/UsersPage"), "UsersPage") },
  { path: "settings/:page", element: <SectionPage title="Settings" tabs={SETTINGS_TABS} /> },
];

const appRoutes: RouteObject[] = [
  { path: "dashboard/noc", lazy: page(() => import("@/modules/dashboard/pages/NocPage"), "NocPage") },
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/dashboard/overview" replace /> },

      { path: "dashboard", element: <Navigate to="/dashboard/overview" replace /> },
      { path: "dashboard/:page", lazy: page(() => import("@/modules/dashboard/pages/DashboardPage"), "DashboardPage") },

      { path: "visualization", element: <VisualizationPage /> },

      { path: "assets", lazy: page(() => import("@/modules/assets/pages/AssetsPage"), "AssetsPage") },
      { path: "assets/:id", lazy: page(() => import("@/modules/assets/pages/ItemPage"), "ItemPage") },

      { path: "power", lazy: page(() => import("@/modules/power/pages/PowerPage"), "PowerPage") },
      { path: "monitoring", lazy: page(() => import("@/modules/monitoring/pages/MonitoringPage"), "MonitoringPage") },
      { path: "monitoring/devices/:id", lazy: page(() => import("@/modules/monitoring/pages/DevicePage"), "DevicePage") },

      { path: "events", element: <Navigate to="/events/active" replace /> },
      { path: "events/:page", lazy: page(() => import("@/modules/events/pages/EventsPage"), "EventsPage") },

      { path: "reports", element: <Navigate to="/reports/assets" replace /> },
      { path: "reports/assets", lazy: page(() => import("@/modules/reports/pages/AssetReportPage"), "AssetReportPage") },
      { path: "reports/trends", lazy: page(() => import("@/modules/reports/pages/TrendReportPage"), "TrendReportPage") },
      { path: "reports/alarms", lazy: page(() => import("@/modules/reports/pages/AlarmReportPage"), "AlarmReportPage") },
      { path: "reports/elevation", lazy: page(() => import("@/modules/reports/pages/ElevationReportPage"), "ElevationReportPage") },
      { path: "reports/:page", element: <SectionPage title="Reports" tabs={REPORTS_TABS} /> },

      { element: <RequireRole role="admin" title="Settings" />, children: settingsRoutes },
      // Development only: every shared component on one page.
      ...(import.meta.env.DEV ? [{ path: "dev/kit", lazy: async () => ({ Component: (await import("@/modules/dev/KitPage")).KitPage }) }] : []),

      { path: "*", element: <SectionPage title="Page not found" /> },
    ],
  },
];

export const routes: RouteObject[] = [
  { path: "login", element: <LoginPage /> },
  { path: "change-password", element: <ChangePasswordPage /> },
  { element: <RequireAuth />, children: appRoutes },
];
