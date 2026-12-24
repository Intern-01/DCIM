import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";

import { apiFetch } from "@/shared/api/apiFetch";
import { apiBaseUrl } from "@/shared/api/config";
import { formatDateTime } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Field, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";

import { SettingsFrame } from "../SettingsFrame";
import { useSettingsGroup } from "../useSettingsGroup";
import type { SettingsGroup } from "../useSettingsGroup";

interface SystemInfo {
  name: string;
  version: string;
  environment: string;
  serverTimeUtc: string;
  settingsCount: number;
  currentUser: string;
}

const THRESHOLD_ROWS = [
  { label: "Rack inlet temperature", unit: "°C", warn: "threshold_inlet_temp_warn_c", crit: "threshold_inlet_temp_crit_c" },
  { label: "Rack power", unit: "% of limit", warn: "threshold_power_pct_warn", crit: "threshold_power_pct_crit" },
  { label: "Rack U used", unit: "%", warn: "threshold_u_used_pct_warn", crit: "threshold_u_used_pct_crit" },
];

function Footer({ g }: { g: SettingsGroup }) {
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" busy={g.saving} disabled={!g.dirty} onClick={g.save}>
        Save
      </Button>
      {g.dirty ? <Button onClick={g.revert}>Revert</Button> : null}
      {g.formError ? (
        <span className="help-error !mt-0" role="alert">
          {g.formError}
        </span>
      ) : null}
    </div>
  );
}

function NumberCell({ g, k, label }: { g: SettingsGroup; k: string; label: string }) {
  const d = g.def(k);
  return (
    <td>
      <TextInput
        type="number"
        step="any"
        min={d?.min ?? undefined}
        max={d?.max ?? undefined}
        aria-label={label}
        className="num !w-[90px]"
        value={g.value(k)}
        invalid={Boolean(g.error(k))}
        onChange={(e) => g.set(k, e.target.value)}
      />
      {g.error(k) ? (
        <div className="help-error" role="alert">
          {g.error(k)}
        </div>
      ) : null}
    </td>
  );
}

/** Settings › System: how long raw readings are kept, the limits racks are coloured by, and the server's own facts. */
export function SystemPage() {
  const retention = useSettingsGroup("Data retention saved");
  const thresholds = useSettingsGroup("Thresholds saved");
  const info = useQuery({ queryKey: ["system", "info"], queryFn: ({ signal }) => apiFetch<SystemInfo>("/api/system/info", { signal }), meta: { silent: true } });
  const days = retention.def("retention_raw_days");

  return (
    <SettingsFrame crumbs={[{ label: "System" }]}>
      <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-[15px]">
        <div>
          <Box primary title="Data retention" footer={<Footer g={retention} />}>
            {retention.loaded ? (
              <form
                className="form-horizontal"
                style={{ "--label-width": "150px" } as CSSProperties}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (retention.dirty && !retention.saving) retention.save();
                }}
              >
                <Field label="Raw readings (days)" required error={retention.error("retention_raw_days")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      type="number"
                      min={days?.min ?? 1}
                      max={days?.max ?? 3650}
                      className="num !w-[110px]"
                      value={retention.value("retention_raw_days")}
                      invalid={Boolean(retention.error("retention_raw_days"))}
                      onChange={(e) => retention.set("retention_raw_days", e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Allowed">{() => <div className="pt-[6px]">{days ? `${days.min} – ${days.max?.toLocaleString("en-GB")} days` : "—"}</div>}</Field>
                <Field label="Default">{() => <div className="pt-[6px]">{days?.default ?? "—"} days</div>}</Field>
                <Field label="Clean-up">{() => <div className="pt-[6px]">Daily, whole days</div>}</Field>
                <button type="submit" hidden />
              </form>
            ) : (
              <div className="table-empty" role={retention.loadError ? "alert" : undefined}>
                {retention.loadError ?? "Loading…"}
              </div>
            )}
          </Box>

          <Box title="Server" className="mt-[15px]">
            <InfoTable head={false}>
              <InfoRow label="Product">{info.data?.name ?? "—"}</InfoRow>
              <InfoRow label="Version">{info.data?.version ?? "—"}</InfoRow>
              <InfoRow label="Environment">{info.data?.environment ?? "—"}</InfoRow>
              <InfoRow label="Server time">{formatDateTime(info.data?.serverTimeUtc)}</InfoRow>
              <InfoRow label="API address">{apiBaseUrl}</InfoRow>
              <InfoRow label="User">{info.data?.currentUser ?? "—"}</InfoRow>
            </InfoTable>
          </Box>
        </div>

        <Box primary flush title="Status thresholds" footer={<Footer g={thresholds} />}>
          <table className="table table-edit">
            <thead>
              <tr>
                <th>Measure</th>
                <th style={{ width: 150 }}>
                  <span className="label label-warn">Warning</span> from
                </th>
                <th style={{ width: 150 }}>
                  <span className="label label-crit">Critical</span> from
                </th>
                <th style={{ width: 110 }}>Unit</th>
              </tr>
            </thead>
            <tbody>
              {thresholds.loaded ? (
                THRESHOLD_ROWS.map((r) => (
                  <tr key={r.warn}>
                    <td>{r.label}</td>
                    <NumberCell g={thresholds} k={r.warn} label={`${r.label} warning`} />
                    <NumberCell g={thresholds} k={r.crit} label={`${r.label} critical`} />
                    <td>{r.unit}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="table-empty" role={thresholds.loadError ? "alert" : undefined}>
                    {thresholds.loadError ?? "Loading…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Box>
      </div>
    </SettingsFrame>
  );
}
