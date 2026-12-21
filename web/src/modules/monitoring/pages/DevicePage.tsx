import {
  mdiChartLine,
  mdiContentSave,
  mdiDeleteOutline,
  mdiLanConnect,
  mdiPencil,
  mdiPlus,
  mdiTableArrowDown,
} from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Suspense, lazy, useDeferredValue, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { getItem, getItems } from "@/modules/assets/api";
import { fieldError, formLine, numberOrNull } from "@/modules/settings/api";
import { useCan } from "@/shared/api/session";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import {
  formatDateTime,
  formatNumber,
  formatValue,
  humanize,
} from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { PageHeader } from "@/shared/ui/PageHeader";
import { StatusBadge } from "@/shared/ui/Status";

import {
  AUTH_PROTOCOLS,
  DEFAULT_PORT,
  MONITORING_KEY,
  PRIV_PROTOCOLS,
  PROTOCOLS,
  SNMP_VERSIONS,
  applyTemplate,
  createDevice,
  deleteDevice,
  deletePoint,
  deviceBody,
  deviceKey,
  devicePointsKey,
  getDevice,
  getDevicePoints,
  protocolLabel,
  testDevice,
  toDeviceWrite,
  updateDevice,
} from "../api";
import type { DeviceRow, DeviceTest, DeviceWrite, PointRow } from "../api";
import { PointDialog } from "../components/PointDialog";
import { commCell } from "./MonitoringPage";

const PointTrendModal = lazy(async () => ({
  default: (await import("@/modules/assets/components/PointTrendModal"))
    .PointTrendModal,
}));

const SHOWN = [
  "itemId",
  "protocol",
  "host",
  "port",
  "snmpVersion",
  "community",
  "v3User",
  "v3AuthProto",
  "v3AuthSecret",
  "v3PrivProto",
  "v3PrivSecret",
  "modbusUnitId",
  "bacnetDeviceInstance",
  "pollIntervalS",
  "timeoutMs",
  "retries",
  "enabled",
];
const LABELS = { "--label-width": "130px" } as CSSProperties;

export const NEW_DEVICE: DeviceWrite = {
  itemId: 0,
  protocol: "snmp",
  host: "",
  port: 161,
  snmpVersion: "v2c",
  community: null,
  v3User: null,
  v3AuthProto: null,
  v3AuthSecret: null,
  v3PrivProto: null,
  v3PrivSecret: null,
  modbusUnitId: 1,
  bacnetDeviceInstance: null,
  pollIntervalS: 30,
  timeoutMs: 3000,
  retries: 1,
  enabled: true,
};

function pointValue(p: {
  lastValue: number | null;
  lastText: string | null;
  unit: string | null;
}) {
  if (p.lastText) return p.lastText;
  return formatValue(
    p.lastValue,
    p.unit,
    p.unit === "%" || p.unit === "W" ? 0 : 2,
  );
}

/** Text box for a stored secret: blank keeps it, the button clears it. */
function SecretInput({
  id,
  value,
  stored,
  onChange,
}: {
  id: string;
  value: string | null;
  stored: boolean;
  onChange: (v: string | null) => void;
}) {
  const cleared = value === "";
  return (
    <div className="flex items-center gap-2">
      <TextInput
        id={id}
        type="password"
        autoComplete="new-password"
        className="!w-[220px]"
        placeholder={stored && !cleared ? "*** stored" : ""}
        value={value ?? ""}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : e.target.value)
        }
      />
      {stored && value === null ? (
        <Button size="sm" onClick={() => onChange("")}>
          Clear
        </Button>
      ) : null}
      {cleared ? <span className="text-muted">cleared on save</span> : null}
    </div>
  );
}

/** Device connection page: connection settings (SNMP / Modbus / BACnet), status, points with live values, test read, template, trends. */
export function DevicePage() {
  const isAdmin = useCan("admin");
  const { id: idParam } = useParams();
  const isNew = idParam === "new";
  const id = isNew ? null : Number(idParam);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const device = useQuery({
    queryKey: deviceKey(id ?? 0),
    queryFn: ({ signal }) => getDevice(id!, signal),
    enabled: id !== null,
    refetchInterval: 10_000,
  });
  const points = useQuery({
    queryKey: devicePointsKey(id ?? 0),
    queryFn: ({ signal }) => getDevicePoints(id!, signal),
    enabled: id !== null,
    refetchInterval: 10_000,
    meta: { silent: true },
  });

  const presetItem = Number(params.get("itemId")) || 0;
  const [draft, setDraft] = useState<DeviceWrite | null>(
    isNew ? { ...NEW_DEVICE, itemId: presetItem } : null,
  );
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [test, setTest] = useState<DeviceTest | null>(null);
  const [pointDialog, setPointDialog] = useState<PointRow | "new" | null>(null);
  const [removing, setRemoving] = useState<PointRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [trend, setTrend] = useState<PointRow | null>(null);

  const d = device.data;
  const editing = draft !== null;
  const form: DeviceWrite | null = draft ?? (d ? toDeviceWrite(d) : null);
  const set = <K extends keyof DeviceWrite>(k: K, v: DeviceWrite[K]) =>
    setDraft((x) => (x ? { ...x, [k]: v } : x));
  const err = (k: string) => fieldError(errors, k);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: MONITORING_KEY });
    void queryClient.invalidateQueries({ queryKey: ["devices"] });
    void queryClient.invalidateQueries({ queryKey: ["points"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const body = deviceBody(draft!);
      return id === null ? createDevice(body) : updateDevice(id, body);
    },
    onSuccess: (saved) => {
      toast.success(`${saved.itemName} ${protocolLabel(saved.protocol)} saved`);
      queryClient.setQueryData(deviceKey(saved.id), saved);
      invalidate();
      setDraft(null);
      setErrors({});
      setFormError(null);
      if (isNew) navigate(`/monitoring/devices/${saved.id}`, { replace: true });
    },
    onError: (error) => {
      setErrors(error instanceof ApiError ? error.fieldErrors : {});
      setFormError(formLine(error, SHOWN));
    },
  });

  const runTest = useMutation({
    mutationFn: () => testDevice(id!),
    onSuccess: (r) => {
      setTest(r);
      const bad = r.points.filter((p) => p.error).length;
      if (!r.reached) toast.error(r.error ?? "Device not reached");
      else if (bad > 0)
        toast.warning(
          `${r.points.length - bad} of ${r.points.length} points read`,
        );
      else
        toast.success(`${r.points.length} points read in ${r.durationMs} ms`);
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteDevice(id!),
    onSuccess: () => {
      toast.success("Device deleted");
      invalidate();
      navigate("/monitoring", { replace: true });
    },
  });

  const removePoint = useMutation({
    mutationFn: (p: PointRow) => deletePoint(p.id),
    onSuccess: () => {
      toast.success("Point deleted");
      setRemoving(null);
      invalidate();
    },
  });

  const name = d?.itemName ?? (isNew ? "New device" : "");
  const testFor = (pointId: number) =>
    test?.points.find((t) => t.pointId === pointId);

  if (!isNew && device.isError) {
    return (
      <>
        <PageHeader
          title="Monitoring"
          breadcrumb={[
            { label: "Devices", to: "/monitoring" },
            { label: `#${idParam}` },
          ]}
        />
        <Workspace>
          <Box title="Device">
            <div className="table-empty">{errorMessage(device.error)}</div>
          </Box>
        </Workspace>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Monitoring"
        breadcrumb={[{ label: "Devices", to: "/monitoring" }, { label: name }]}
      >
        {editing ? (
          <>
            {formError ? (
              <span className="help-error !mt-0" role="alert">
                {formError}
              </span>
            ) : null}
            <Button
              onClick={() => {
                if (isNew) navigate("/monitoring");
                setDraft(null);
                setErrors({});
                setFormError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={mdiContentSave}
              busy={save.isPending}
              disabled={!draft?.itemId}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
          </>
        ) : d && isAdmin ? (
          <>
            <Button
              variant="primary"
              icon={mdiPencil}
              onClick={() => setDraft(toDeviceWrite(d))}
            >
              Edit
            </Button>
            <Button
              icon={mdiLanConnect}
              busy={runTest.isPending}
              onClick={() => runTest.mutate()}
            >
              Test
            </Button>
            <Button icon={mdiDeleteOutline} onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </>
        ) : null}
      </PageHeader>
      <Workspace>
        <div className="flex items-start gap-[15px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[15px]">
            <Box
              primary
              title={
                d ? `${d.itemName}  ${protocolLabel(d.protocol)}` : "Connection"
              }
              flush
            >
              {form ? (
                <ConnectionForm
                  form={form}
                  device={d ?? null}
                  editing={editing}
                  isNew={isNew}
                  set={set}
                  err={err}
                />
              ) : (
                <div className="table-empty">Loading…</div>
              )}
            </Box>

            {id !== null ? (
              <Box
                flush
                title={
                  <span className="inline-flex items-center gap-2">
                    Points
                    {test ? (
                      <StatusBadge
                        level={
                          !test.reached
                            ? "crit"
                            : test.points.some((p) => p.error)
                              ? "warn"
                              : "ok"
                        }
                      >
                        {test.reached
                          ? `Test read ${test.durationMs} ms`
                          : "Not reached"}
                      </StatusBadge>
                    ) : null}
                  </span>
                }
                tools={
                  isAdmin ? (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        icon={mdiLanConnect}
                        busy={runTest.isPending}
                        onClick={() => runTest.mutate()}
                      >
                        Test read
                      </Button>
                      <Button
                        size="sm"
                        icon={mdiTableArrowDown}
                        onClick={() => setApplying(true)}
                      >
                        Apply template
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        icon={mdiPlus}
                        onClick={() => setPointDialog("new")}
                      >
                        Point
                      </Button>
                    </div>
                  ) : null
                }
              >
                {test && !test.reached ? (
                  <div className="help-error m-[10px]" role="alert">
                    {test.error}
                  </div>
                ) : null}
                <table className="table table-hover" aria-label="Points">
                  <thead>
                    <tr>
                      <th>Point</th>
                      <th>Role</th>
                      <th>Address</th>
                      <th>Type</th>
                      <th className="num">Scale</th>
                      <th className="num">Log</th>
                      <th className="num">Value</th>
                      <th>Quality</th>
                      <th>Updated</th>
                      {test ? <th className="num">Test read</th> : null}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(points.data ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={test ? 11 : 10} className="table-empty">
                          {points.isPending ? "Loading…" : "No points"}
                        </td>
                      </tr>
                    ) : null}
                    {(points.data ?? []).map((p) => {
                      const t = testFor(p.id);
                      return (
                        <tr
                          key={p.id}
                          className={clsx(!p.enabled && "text-muted")}
                        >
                          <td>
                            <button
                              type="button"
                              className="link"
                              onClick={() => setTrend(p)}
                            >
                              {p.name}
                            </button>
                          </td>
                          <td>{humanize(p.role)}</td>
                          <td className="font-mono text-[12px]">{p.address}</td>
                          <td>{p.dataType}</td>
                          <td className="num">
                            {p.scale === 1 && p.offset === 0
                              ? "—"
                              : `×${formatNumber(p.scale, 3)}${p.offset ? ` ${p.offset > 0 ? "+" : "−"}${formatNumber(Math.abs(p.offset), 2)}` : ""}`}
                          </td>
                          <td className="num">{p.logIntervalS} s</td>
                          <td className="num">{pointValue(p)}</td>
                          <td>
                            <StatusBadge
                              status={p.enabled ? p.quality : "unknown"}
                            >
                              {p.enabled ? humanize(p.quality) : "Disabled"}
                            </StatusBadge>
                          </td>
                          <td>{formatDateTime(p.lastTs)}</td>
                          {test ? (
                            <td
                              className={clsx(
                                "num",
                                t?.error && "text-[var(--color-crit)]",
                              )}
                              title={t?.error ?? undefined}
                            >
                              {t
                                ? t.error
                                  ? "Error"
                                  : pointValue({
                                      lastValue: t.value,
                                      lastText: t.text,
                                      unit: t.unit,
                                    })
                                : "—"}
                            </td>
                          ) : null}
                          <td className="whitespace-nowrap text-right">
                            <ToolButton
                              icon={mdiChartLine}
                              label={`Trend ${p.name}`}
                              onClick={() => setTrend(p)}
                            />
                            {isAdmin ? (
                              <>
                                <ToolButton
                                  icon={mdiPencil}
                                  label={`Edit ${p.name}`}
                                  onClick={() => setPointDialog(p)}
                                />
                                <ToolButton
                                  icon={mdiDeleteOutline}
                                  label={`Delete ${p.name}`}
                                  onClick={() => setRemoving(p)}
                                />
                              </>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {test?.points.some((p) => p.error) ? (
                  <table
                    className="table border-t border-[var(--color-line-soft)]"
                    aria-label="Test errors"
                  >
                    <thead>
                      <tr>
                        <th>Point</th>
                        <th>Address</th>
                        <th>Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {test.points
                        .filter((p) => p.error)
                        .map((p) => (
                          <tr key={p.pointId}>
                            <td>{p.name}</td>
                            <td className="font-mono text-[12px]">
                              {p.address}
                            </td>
                            <td>{p.error}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                ) : null}
              </Box>
            ) : null}
          </div>

          <div className="flex w-[320px] shrink-0 flex-col gap-[15px]">
            <Box title="Status">
              {d ? (
                <dl className="props">
                  <dt>Comm</dt>
                  <dd>{commCell(d)}</dd>
                  <dt>Last good read</dt>
                  <dd>{formatDateTime(d.lastSuccessAt)}</dd>
                  <dt>Last error</dt>
                  <dd className="break-words">{d.lastError ?? "—"}</dd>
                  <dt>Points</dt>
                  <dd>{d.pointCount}</dd>
                  <dt>Item</dt>
                  <dd>
                    <Link className="link" to={`/assets/${d.itemId}`}>
                      {d.itemName}
                    </Link>
                  </dd>
                  <dt>Class</dt>
                  <dd>{classLabel(d.itemClass)}</dd>
                </dl>
              ) : (
                <div className="text-muted">
                  {isNew ? "Not saved" : "Loading…"}
                </div>
              )}
            </Box>
            {test ? (
              <Box title="Test read">
                <dl className="props">
                  <dt>Result</dt>
                  <dd>
                    <StatusBadge
                      level={
                        !test.reached
                          ? "crit"
                          : test.points.some((p) => p.error)
                            ? "warn"
                            : "ok"
                      }
                    >
                      {!test.reached
                        ? "Not reached"
                        : test.points.some((p) => p.error)
                          ? "Partly read"
                          : "Read"}
                    </StatusBadge>
                  </dd>
                  <dt>Duration</dt>
                  <dd>{test.durationMs} ms</dd>
                  <dt>Points read</dt>
                  <dd>
                    {test.points.filter((p) => !p.error).length} /{" "}
                    {test.points.length}
                  </dd>
                  {test.error ? (
                    <>
                      <dt>Error</dt>
                      <dd className="break-words">{test.error}</dd>
                    </>
                  ) : null}
                </dl>
              </Box>
            ) : null}
          </div>
        </div>
      </Workspace>

      {pointDialog && d ? (
        <PointDialog
          deviceId={d.id}
          protocol={d.protocol}
          point={pointDialog === "new" ? null : pointDialog}
          onClose={() => setPointDialog(null)}
        />
      ) : null}
      {applying && d ? (
        <ApplyTemplateDialog
          device={d}
          onClose={() => setApplying(false)}
          onDone={invalidate}
        />
      ) : null}
      {trend && d ? (
        <Suspense fallback={null}>
          <PointTrendModal
            point={trend}
            itemName={trend.itemName}
            onClose={() => setTrend(null)}
          />
        </Suspense>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        title="Delete point"
        busy={removePoint.isPending}
        onConfirm={() => removing && removePoint.mutate(removing)}
        onClose={() => setRemoving(null)}
      >
        {removing ? (
          <dl className="props">
            <dt>Point</dt>
            <dd>{removing.name}</dd>
            <dt>Address</dt>
            <dd>{removing.address}</dd>
            <dt>Role</dt>
            <dd>{humanize(removing.role)}</dd>
          </dl>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting}
        title="Delete device"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleting(false)}
      >
        {d ? (
          <dl className="props">
            <dt>Item</dt>
            <dd>{d.itemName}</dd>
            <dt>Protocol</dt>
            <dd>{protocolLabel(d.protocol)}</dd>
            <dt>Address</dt>
            <dd>
              {d.host}:{d.port}
            </dd>
            <dt>Points</dt>
            <dd>{d.pointCount} (deleted with the device)</dd>
          </dl>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

interface ConnectionFormProps {
  form: DeviceWrite;
  device: DeviceRow | null;
  editing: boolean;
  isNew: boolean;
  set: <K extends keyof DeviceWrite>(k: K, v: DeviceWrite[K]) => void;
  err: (k: string) => string | undefined;
}

function Column({ children }: { children: ReactNode }) {
  return (
    <div
      className="form-horizontal min-w-0 flex-1 content-start self-start"
      style={LABELS}
    >
      {children}
    </div>
  );
}

/** Connection settings in two columns; view mode is the same form read as text. */
function ConnectionForm({
  form,
  device,
  editing,
  isNew,
  set,
  err,
}: ConnectionFormProps) {
  const snmp = form.protocol === "snmp";
  const v3 = snmp && form.snmpVersion === "v3";
  const num = (text: string) => numberOrNull(text);
  return (
    <fieldset
      disabled={!editing}
      className={clsx("flex gap-[30px] p-[10px]", !editing && "view")}
    >
      <Column>
        <div className="form-section">Device</div>
        <Field label="Item" required error={err("itemId")}>
          {(id) =>
            isNew ? (
              <ItemPicker
                id={id}
                value={form.itemId}
                onChange={(v) => set("itemId", v)}
              />
            ) : (
              <TextInput
                id={id}
                value={device?.itemName ?? ""}
                disabled
                readOnly
              />
            )
          }
        </Field>
        <Field label="Protocol" required error={err("protocol")}>
          {(id) => (
            <Select
              id={id}
              value={form.protocol}
              onChange={(e) => {
                const p = e.target.value;
                set("protocol", p);
                set("port", DEFAULT_PORT[p] ?? form.port);
                if (p === "snmp" && !form.snmpVersion)
                  set("snmpVersion", "v2c");
              }}
            >
              {PROTOCOLS.map((p) => (
                <option key={p} value={p}>
                  {protocolLabel(p)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Host" required error={err("host")}>
          {(id) => (
            <TextInput
              id={id}
              value={form.host}
              maxLength={253}
              placeholder="IP address or name"
              onChange={(e) => set("host", e.target.value)}
            />
          )}
        </Field>
        <Field label="Port" required error={err("port")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={1}
              max={65535}
              className="!w-[120px]"
              value={form.port}
              onChange={(e) => set("port", num(e.target.value) ?? 0)}
            />
          )}
        </Field>
        <span />
        <div>
          <Checkbox
            label="Enabled (polled)"
            checked={form.enabled}
            onChange={(e) => set("enabled", e.target.checked)}
          />
        </div>

        <div className="form-section">Polling</div>
        <Field label="Poll every (s)" required error={err("pollIntervalS")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={1}
              className="!w-[120px]"
              value={form.pollIntervalS}
              onChange={(e) => set("pollIntervalS", num(e.target.value) ?? 0)}
            />
          )}
        </Field>
        <Field label="Timeout (ms)" required error={err("timeoutMs")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={100}
              step={100}
              className="!w-[120px]"
              value={form.timeoutMs}
              onChange={(e) => set("timeoutMs", num(e.target.value) ?? 0)}
            />
          )}
        </Field>
        <Field label="Retries" required error={err("retries")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={0}
              max={5}
              className="!w-[120px]"
              value={form.retries}
              onChange={(e) => set("retries", num(e.target.value) ?? 0)}
            />
          )}
        </Field>
      </Column>

      <Column>
        <div className="form-section">{protocolLabel(form.protocol)}</div>
        {snmp ? (
          <>
            <Field label="Version" required error={err("snmpVersion")}>
              {(id) => (
                <Select
                  id={id}
                  className="!w-[120px]"
                  value={form.snmpVersion ?? "v2c"}
                  onChange={(e) => set("snmpVersion", e.target.value)}
                >
                  {SNMP_VERSIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {v3 ? (
              <>
                <Field label="User" required error={err("v3User")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      className="!w-[220px]"
                      value={form.v3User ?? ""}
                      onChange={(e) => set("v3User", e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Auth protocol" error={err("v3AuthProto")}>
                  {(id) => (
                    <Select
                      id={id}
                      className="!w-[120px]"
                      value={form.v3AuthProto ?? ""}
                      onChange={(e) =>
                        set("v3AuthProto", e.target.value || null)
                      }
                    >
                      <option value="">None</option>
                      {AUTH_PROTOCOLS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Auth password" error={err("v3AuthSecret")}>
                  {(id) => (
                    <SecretInput
                      id={id}
                      value={form.v3AuthSecret}
                      stored={device?.hasV3AuthSecret ?? false}
                      onChange={(v) => set("v3AuthSecret", v)}
                    />
                  )}
                </Field>
                <Field label="Privacy protocol" error={err("v3PrivProto")}>
                  {(id) => (
                    <Select
                      id={id}
                      className="!w-[120px]"
                      value={form.v3PrivProto ?? ""}
                      onChange={(e) =>
                        set("v3PrivProto", e.target.value || null)
                      }
                    >
                      <option value="">None</option>
                      {PRIV_PROTOCOLS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Privacy password" error={err("v3PrivSecret")}>
                  {(id) => (
                    <SecretInput
                      id={id}
                      value={form.v3PrivSecret}
                      stored={device?.hasV3PrivSecret ?? false}
                      onChange={(v) => set("v3PrivSecret", v)}
                    />
                  )}
                </Field>
              </>
            ) : (
              <Field label="Community" error={err("community")}>
                {(id) => (
                  <SecretInput
                    id={id}
                    value={form.community}
                    stored={device?.hasCommunity ?? false}
                    onChange={(v) => set("community", v)}
                  />
                )}
              </Field>
            )}
          </>
        ) : null}
        {form.protocol === "modbus" ? (
          <Field label="Unit id" required error={err("modbusUnitId")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={255}
                className="!w-[120px]"
                value={form.modbusUnitId ?? ""}
                onChange={(e) => set("modbusUnitId", num(e.target.value))}
              />
            )}
          </Field>
        ) : null}
        {form.protocol === "bacnet" ? (
          <Field
            label="Device instance"
            required
            error={err("bacnetDeviceInstance")}
          >
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={4194302}
                className="!w-[140px]"
                value={form.bacnetDeviceInstance ?? ""}
                onChange={(e) =>
                  set("bacnetDeviceInstance", num(e.target.value))
                }
              />
            )}
          </Field>
        ) : null}
      </Column>
    </fieldset>
  );
}

/** Item search + select for a new device. */
function ItemPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const query = {
    search: deferred,
    itemClass: "",
    status: "",
    locationId: null,
    page: 1,
    pageSize: 50,
    sort: "name",
  };
  const items = useQuery({
    queryKey: ["items", "list", query],
    queryFn: ({ signal }) => getItems(query, signal),
    enabled: deferred.length > 0,
    meta: { silent: true },
  });
  const chosen = useQuery({
    queryKey: ["items", "detail", value],
    queryFn: ({ signal }) => getItem(value, signal),
    enabled: value > 0,
  });
  const options = items.data?.items ?? [];
  return (
    <div className="flex flex-col gap-1">
      <TextInput
        aria-label="Find item"
        placeholder="Name, serial, asset tag, IP"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Select
        id={id}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      >
        <option value="">
          {deferred ? `${options.length} found` : "Type to search"}
        </option>
        {chosen.data && !options.some((o) => o.id === value) ? (
          <option value={chosen.data.id}>{chosen.data.name}</option>
        ) : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} ({classLabel(o.itemClass)}
            {o.cabinetName ? `, ${o.cabinetName}` : ""})
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Creates points from the item's model templates; asks for the index when template addresses contain {n}. */
function ApplyTemplateDialog({
  device,
  onClose,
  onDone,
}: {
  device: DeviceRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [index, setIndex] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: () => applyTemplate(device.id, numberOrNull(index)),
    onSuccess: (r) => {
      toast.success(
        `${r.created} points created${r.skipped ? `, ${r.skipped} already there` : ""}`,
      );
      onDone();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Apply model template"
      width={480}
      footer={
        <>
          {error ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {error}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={run.isPending}
            onClick={() => run.mutate()}
          >
            Apply
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={LABELS}>
        <label>Item</label>
        <div className="pt-[7px]">{device.itemName}</div>
        <label>Existing points</label>
        <div className="pt-[7px]">
          {device.pointCount} (kept; same address skipped)
        </div>
        <Field label="Index {n}">
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={0}
              className="!w-[120px]"
              placeholder="—"
              value={index}
              onChange={(e) => setIndex(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
