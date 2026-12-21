import { Outlet } from "react-router";

import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

/** Frame of every screen: top bar, the routed page (its own page header + workspace), status bar. */
export function AppLayout() {
  return (
    <div className="flex h-full min-w-[1200px] flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">
        Skip to content
      </a>
      <TopBar />
      <main id="main" className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </main>
      <StatusBar />
    </div>
  );
}

/** Scrolling grey workspace under a page header. */
export function Workspace({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={`min-h-0 flex-1 overflow-auto p-[15px] ${className ?? ""}`}>{children}</div>;
}
