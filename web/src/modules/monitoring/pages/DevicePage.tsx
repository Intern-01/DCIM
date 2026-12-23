import {
  mdiChartLine,
  mdiContentSave,
  mdiDeleteOutline,
  mdiLanConnect,
  mdiPencil,
  mdiPlus,
  mdiTableArrowDown,
} from "@mdi/js";
import { useMutation, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Suspense, lazy, useState } from "react";
import type { CSSProperties } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { numberOrNull } from "@/modules/settings/api";
import { useCan } from "@/shared/api/session";
import { errorMessage } from "@/shared/api/apiFetch";
import {
  formatDateTime,
  formatNumber,
  humanize,
} from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Field, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { PageHeader } from "@/shared/ui/PageHeader";
import { StatusBadge } from "@/shared/ui/Status";

import {
  applyTemplate,
  deleteDevice,
  deletePoint,
  deviceKey,
  devicePointsKey,
  getDevice,
  getDevicePoints,
  pointValue,
  protocolLabel,
  testDevice,
  toDeviceWrite,
} from "../api";
import type { DeviceRow, DeviceTest, PointRow } from "../api";
import { ConnectionForm } from "../components/ConnectionForm";
import { NEW_DEVICE, useConnection, useDeviceRefresh } from "../components/useConnection";
import { PointDialog } from "../components/PointDialog";
import { commCell } from "./MonitoringPage";

const PointTrendModal = lazy(async () => ({
  default: (await import("@/modules/assets/components/PointTrendModal"))
    .PointTrendModal,
}));

const LABELS = { "--label-width": "130px" } as CSSProperties;

/** Device connection page: connection settings (SNMP / Modbus / BACnet), status, points with live values, test read, template, trends. */
export function DevicePage() {
  const isAdmin = useCan("admin");
  const { id: idParam } = useParams();
  const isNew = idParam === "new";
  const id = isNew ? null : Number(idParam);
  const [params] = useSearchParams();
  const navigate = useNavigate();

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

  const connection = useConnection(id, isNew ? { ...NEW_DEVICE, itemId: Number(params.get("itemId")) || 0 } : null, (saved) => {
    if (isNew) navigate(`/monitoring/devices/${saved.id}`, { replace: true });
  });
  const [test, setTest] = useState<DeviceTest | null>(null);
  const [pointDialog, setPointDialog] = useState<PointRow | "new" | null>(null);
  const [removing, setRemoving] = useState<PointRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [trend, setTrend] = useState<PointRow | null>(null);

  const d = device.data;
  const editing = connection.draft !== null;
  const invalidate = useDeviceRefresh();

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
            {connection.formError ? (
              <span className="help-error !mt-0" role="alert">
                {connection.formError}
              </span>
            ) : null}
            <Button
              onClick={() => {
                if (isNew) navigate("/monitoring");
                connection.cancel();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={mdiContentSave}
              busy={connection.save.isPending}
              disabled={!connection.draft?.itemId}
              onClick={() => connection.save.mutate()}
            >
              Save
            </Button>
          </>
        ) : d && isAdmin ? (
          <>
            <Button
              variant="primary"
              icon={mdiPencil}
              onClick={() => connection.start(toDeviceWrite(d))}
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
              {isNew || d ? <ConnectionForm connection={connection} device={d ?? null} /> : <div className="table-empty">Loading…</div>}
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
