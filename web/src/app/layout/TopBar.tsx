import {
  mdiAccountCircleOutline,
  mdiBellRing,
  mdiCalendarBlankOutline,
  mdiChartBar,
  mdiChevronDown,
  mdiCogOutline,
  mdiCubeOutline,
  mdiFileDocumentOutline,
  mdiFlashOutline,
  mdiPulse,
  mdiViewGridOutline,
} from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";

import { roleLabel } from "@/modules/auth/api";
import { ChangePasswordForm } from "@/modules/auth/pages/LoginPage";
import { clearSession, hasRole, useSession } from "@/shared/api/session";
import { setTemperatureUnit, temperatureUnit } from "@/shared/units";
import { Modal } from "@/shared/ui/Modal";

import { ALARMS_KEY, ALARM_REFRESH_MS, getAlarmCounts } from "@/modules/events/api";
import { apiBaseUrl } from "@/shared/api/config";
import { Icon } from "@/shared/ui/Icon";

import { flattenLocations, useLocationScope, useLocationTree } from "./locations";
import { Brand } from "./Brand";
import { QuickSearch } from "./QuickSearch";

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

function LocationPicker() {
  const { data } = useLocationTree();
  const { locationId, setLocationId } = useLocationScope();
  const flat = flattenLocations(data ?? []);
  return (
    <select
      className="topbar-control w-[170px]"
      aria-label="Location"
      value={locationId ?? ""}
      onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">All locations</option>
      {flat.map((l) => (
        <option key={l.id} value={l.id}>
          {"\u00a0\u00a0".repeat(l.depth)}
          {l.name}
        </option>
      ))}
    </select>
  );
}

/** Active alarms in the chosen location: red with any critical, amber with warnings only; opens Events › Active alarms. */
export function AlarmCount() {
  const { locationId } = useLocationScope();
  const { data } = useQuery({
    queryKey: [...ALARMS_KEY, "counts", locationId],
    queryFn: ({ signal }) => getAlarmCounts(locationId, signal),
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
        <div className="dropdown-menu right-0 min-w-[220px]">
          <dl className="props props-compact border-b border-[var(--color-line-soft)] px-[12px] py-[8px]">
            <dt>Name</dt>
            <dd>{user.fullName ?? user.username}</dd>
            <dt>Role</dt>
            <dd>{roleLabel(user.role)}</dd>
          </dl>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setChanging(true);
            }}
          >
            Change password
          </button>
          <button
            type="button"
            onClick={() => {
              setTemperatureUnit(unit === "C" ? "F" : "C");
              window.location.reload();
            }}
          >
            Temperature in {unit === "C" ? "°F" : "°C"}
          </button>
          <a href={`${apiBaseUrl}/scalar`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            API reference
          </a>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              clearSession();
              void navigate("/login", { replace: true });
            }}
          >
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

/** Two dark rows at the top: brand, location picker, quick search, alarms and user menu; then the tabs (Settings for administrators). */
export function TopBar() {
  const session = useSession();
  // Assets has its own tree of locations
  const picker = !/^\/assets(\/|$)/.test(useLocation().pathname);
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
          {picker ? <LocationPicker /> : null}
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
