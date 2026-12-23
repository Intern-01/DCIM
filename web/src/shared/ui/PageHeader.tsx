import type { ReactNode } from "react";
import { Link } from "react-router";

export interface Crumb {
  label: string;
  to?: string;
}

interface PageHeaderProps {
  title: string;
  breadcrumb?: Crumb[];
  /** Page controls at the right (room picker, refresh interval, actions). */
  children?: ReactNode;
}

/** White bar under the navigation: page title, breadcrumb from Home, page controls at the right. */
export function PageHeader({ title, breadcrumb, children }: PageHeaderProps) {
  return (
    <header className="content-header">
      <h1>{title}</h1>
      {breadcrumb?.length ? (
        <nav aria-label="Breadcrumb">
          <ol className="breadcrumb">
            <li>
              <Link to="/">Home</Link>
            </li>
            {breadcrumb.map((c) => (
              <li key={c.label}>{c.to ? <Link to={c.to}>{c.label}</Link> : c.label}</li>
            ))}
          </ol>
        </nav>
      ) : null}
      {children ? <div className="header-tools">{children}</div> : null}
    </header>
  );
}
