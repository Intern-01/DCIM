import { NavLink } from "react-router";

export interface SubTab {
  label: string;
  to: string;
}

/** Grey tab strip under the page header; each tab is a route. */
export function SubTabs({ tabs, label }: { tabs: ReadonlyArray<SubTab>; label: string }) {
  return (
    <nav className="subtabs" aria-label={label}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
