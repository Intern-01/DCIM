import { mdiArrowExpandAll, mdiClose, mdiPause, mdiPlay } from "@mdi/js";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { formatTime } from "@/shared/format";
import { Button } from "@/shared/ui/Button";

import { NOC_PAGES, NOC_ROTATE_S, nextNocPage } from "../api";
import type { NocPage as NocKey } from "../api";
import { DASHBOARD_BODIES } from "./DashboardBodies";

const isNoc = (p: string | null): p is NocKey => NOC_PAGES.some((n) => n.key === p);

/** Seconds left before the next page; counts down once a second while running. */
function useCountdown(running: boolean, key: string): number {
  const [left, setLeft] = useState(NOC_ROTATE_S);
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setLeft(NOC_ROTATE_S);
  }
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setLeft((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  return left;
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return <span className="tabular-nums text-white">{formatTime(now)}</span>;
}

/**
 * NOC mode (plan 13.3): full window without the navigation, pages rotate every 30 s, data refreshes on its own.
 * Space pauses or resumes, arrow keys step, Escape leaves (or ends browser full screen first).
 */
export function NocPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const thresholds = useSystemThresholds();
  const { locationId } = useLocationScope();
  const tree = useLocationTree();
  const page: NocKey = isNoc(params.get("page")) ? (params.get("page") as NocKey) : "overview";
  const [running, setRunning] = useState(true);
  const left = useCountdown(running, page);

  const go = (p: NocKey) =>
    setParams((s) => {
      s.set("page", p);
      return s;
    }, { replace: true });

  useEffect(() => {
    if (running && left === 0) go(nextNocPage(page));
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === " ") {
        e.preventDefault();
        setRunning((r) => !r);
      } else if (e.key === "ArrowRight") go(nextNocPage(page));
      else if (e.key === "ArrowLeft") go(nextNocPage(page, -1));
      else if (e.key === "Escape" && !document.fullscreenElement) navigate(`/dashboard/${page}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const Body = DASHBOARD_BODIES[page];
  const location = locationId ? flattenLocations(tree.data ?? []).find((l) => l.id === locationId)?.path : "All locations";

  return (
    <div className="noc">
      <header className="noc-bar">
        <h1>NOC</h1>
        <nav className="noc-pages" aria-label="NOC pages">
          {NOC_PAGES.map((p) => (
            <button key={p.key} type="button" aria-current={p.key === page ? "page" : undefined} onClick={() => go(p.key)}>
              {p.label}
            </button>
          ))}
        </nav>
        <span className="ml-auto">{location}</span>
        <Clock />
        <span className="tabular-nums w-[52px] text-right" aria-label="Next page in">{running ? `${left} s` : "Paused"}</span>
        <Button size="sm" icon={running ? mdiPause : mdiPlay} onClick={() => setRunning((r) => !r)}>
          {running ? "Pause" : "Resume"}
        </Button>
        <Button size="sm" icon={mdiArrowExpandAll} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
          Full screen
        </Button>
        <Button size="sm" icon={mdiClose} onClick={() => navigate(`/dashboard/${page}`)}>
          Exit
        </Button>
      </header>
      <div className="noc-progress" aria-hidden>
        <i style={{ width: `${running ? ((NOC_ROTATE_S - left) / NOC_ROTATE_S) * 100 : 0}%` }} />
      </div>
      <main className="dash-page min-h-0 flex-1 overflow-auto p-[15px]">
        <Body locationId={locationId} thresholds={thresholds} hours={24} />
      </main>
    </div>
  );
}
