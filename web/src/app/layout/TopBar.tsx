import {
  mdiAccountCircleOutline,
  mdiAccountOutline,
  mdiBellRing,
  mdiCalendarBlankOutline,
  mdiChartBar,
  mdiChevronDown,
  mdiCogOutline,
  mdiCubeOutline,
  mdiFileCodeOutline,
  mdiFileDocumentOutline,
  mdiFlashOutline,
  mdiKeyOutline,
  mdiLogout,
  mdiPulse,
  mdiViewGridOutline,
} from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router";

import { roleLabel } from "@/modules/auth/api";
import { ChangePasswordForm } from "@/modules/auth/pages/LoginPage";
import { clearSession, hasRole, useSession } from "@/shared/api/session";
import { setTemperatureUnit, temperatureUnit } from "@/shared/units";
import { Modal } from "@/shared/ui/Modal";

import { ALARMS_KEY, ALARM_REFRESH_MS, getAlarmCounts } from "@/modules/events/api";
import { apiBaseUrl } from "@/shared/api/config";
import { Icon } from "@/shared/ui/Icon";

import { Brand } from "./Brand";
import { QuickSearch } from "./QuickSearch";

/** The icon set has only filled thermometers; this one matches the outlined icons beside it. */
const THERMOMETER_OUTLINE =
  "M15 13V5A3 3 0 0 0 9 5V13A5 5 0 1 0 15 13M10.5 13.84V5A1.5 1.5 0 0 1 13.5 5V13.84A3.5 3.5 0 1 1 10.5 13.84M12.6 15.09V8H11.4V15.09A2 2 0 1 0 12.6 15.09Z";

export const NAV_TABS = [
  { to: "/visualization", label: "Visualization", icon: mdiChartBar },
  { to: "/dashboard", label: "Dashboard", icon: mdiViewGridOutline },
  { to: "/assets", label: "Assets", icon: mdiCubeOutline },
  { to: "/power", label: "Power", icon: mdiFlashOutline },
  { to: "/monitoring", label: "Monitoring", icon: mdiPulse },
  { to: "/events", label: "Events", icon: mdiCalendarBlankOutline },
  { to: "/reports", label: "Reports", icon: mdiFileDocumentOutline },
  { to: "/settings", label: "Settings", icon: mdiCogOutline },
] as const;

/** Active alarms of all locations: red with any critical, amber with warnings only; opens Events › Active alarms. */
export function AlarmCount() {
  const { data } = useQuery({
    queryKey: [...ALARMS_KEY, "counts", null],
    queryFn: ({ signal }) => getAlarmCounts(null, signal),
    refetchInterval: ALARM_REFRESH_MS,
    meta: { silent: true },
  });
  const active = data?.active ?? 0;
  const level = !data || active === 0 ? "none" : data.critical > 0 ? "crit" : "warn";
  const title = data ? `${data.active} active (${data.critical} critical, ${data.warning} warning), ${data.unacknowledged} not acknowledged` : "Active alarms";
  return (
    <Link to="/events/active" className={`topbar-alarms topbar-alarms-${level}`} title={title} aria-label={`Active alarms: ${active}`}>
      <Icon path={mdiBellRing} size={18} />
      <span className="topbar-alarms-count">{data ? active : "—"}</span>
    </Link>
  );
}

function UserMenu() {
  const session = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const unit = temperatureUnit();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const user = session?.user;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="topbar-user" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon path={mdiAccountCircleOutline} size={22} />
        {user?.username ?? "—"}
        <Icon path={mdiChevronDown} size={18} />
      </button>
      {open && user ? (
        <div className="dropdown-menu user-menu">
          <div className="user-card">
            <span className="user-avatar">
              <Icon path={mdiAccountOutline} size={24} />
            </span>
            <div className="min-w-0">
              <div className="user-name">{user.fullName ?? user.username}</div>
              <div className="user-role">Role: {roleLabel(user.role)}</div>
            </div>
          </div>
          <hr />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setChanging(true);
            }}
          >
            <Icon path={mdiKeyOutline} size={20} className="rotate-[135deg]" />
            Change password
          </button>
          <button
            type="button"
            onClick={() => {
              setTemperatureUnit(unit === "C" ? "F" : "C");
              window.location.reload();
            }}
          >
            <Icon path={THERMOMETER_OUTLINE} size={20} />
            Temperature in {unit === "C" ? "°F" : "°C"}
          </button>
          <a href={`${apiBaseUrl}/scalar`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            <Icon path={mdiFileCodeOutline} size={20} />
            API reference
          </a>
          <hr />
          <button
            type="button"
            className="user-logout"
            onClick={() => {
              setOpen(false);
              clearSession();
              void navigate("/login", { replace: true });
            }}
          >
            <Icon path={mdiLogout} size={20} />
            Log out
          </button>
        </div>
      ) : null}
      {changing ? (
        <Modal open onClose={() => setChanging(false)} title="Change password" width={520}>
          <ChangePasswordForm minLength={10} onDone={() => setChanging(false)} onCancel={() => setChanging(false)} />
        </Modal>
      ) : null}
    </div>
  );
}

/** Two dark rows at the top: brand, quick search, alarms and user menu; then the tabs (Settings for administrators). */
export function TopBar() {
  const session = useSession();
  const tabs = NAV_TABS.filter((t) => t.to !== "/settings" || hasRole(session, "admin"));
  return (
    <header className="topbar-wrap">
      <div className="topbar">
        <Brand
          wrap={(logo) => (
            <Link to="/" className="topbar-logo">
              {logo}
            </Link>
          )}
        />
        <div className="topbar-tools">
          <QuickSearch />
          <AlarmCount />
          <UserMenu />
        </div>
      </div>
      <nav className="topnav" aria-label="Main">
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={tab.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
            <Icon path={tab.icon} size={18} />
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
