import { FITTINGS } from "../fittings";
import type { FittingKind, StandingFitting } from "../fittings";

const LINE = "#7b858e";
const BODY = "#eef1f3";
const DARK = "#c9d0d6";
const CARD = "#ead9bd";

type Draw = (props: { w: number; d: number; s: number }) => React.ReactNode;

/** Each one from above, front at the bottom, around its middle. `s` is pixels per metre. */
const DRAWINGS: Record<FittingKind, Draw> = {
  battery_cabinet: ({ w, d, s }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={BODY} />
      <path d={`M${-w / 2} ${d / 2 - 0.1 * s}H${w / 2}M${-w * 0.32} 0h${w * 0.24}M${w * 0.08} 0h${w * 0.24}M${w * 0.2} ${-w * 0.12}v${w * 0.24}`} />
    </>
  ),
  switchboard: ({ w, d, s }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={DARK} />
      <path d={`M${-w / 2} ${d / 2 - 0.08 * s}H${w / 2}M${w * 0.06} ${-d * 0.3}L${-w * 0.08} ${d * 0.02}H${w * 0.08}L${-w * 0.06} ${d * 0.3}`} fill="none" />
    </>
  ),
  fuel_tank: ({ w, d, s }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={d * 0.28} fill={DARK} />
      <path d={`M${-w * 0.27} ${-d / 2}V${d / 2}M${w * 0.27} ${-d / 2}V${d / 2}`} />
      <circle r={0.16 * s} fill={BODY} />
    </>
  ),
  fibre_frame: ({ w, d }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={BODY} />
      <path d={`M${-w * 0.36} ${d * 0.2}H${w * 0.36}`} stroke="#c99a1c" strokeWidth={2} />
    </>
  ),
  desk: ({ w, d, s }) => (
    <>
      <rect x={-w / 2 + 0.05 * s} y={-d / 2} width={w - 0.1 * s} height={0.8 * s} fill={BODY} />
      <path d={`M${-0.62 * s} ${-d / 2 + 0.24 * s}h${0.58 * s}M${0.04 * s} ${-d / 2 + 0.24 * s}h${0.58 * s}`} stroke="#4b545c" strokeWidth={Math.max(1.5, 0.07 * s)} />
      <circle cy={d / 2 - 0.36 * s} r={0.24 * s} fill={DARK} />
      <path d={`M${-0.22 * s} ${d / 2 - 0.2 * s}Q0 ${d / 2 + 0.06 * s} ${0.22 * s} ${d / 2 - 0.2 * s}`} fill="none" strokeWidth={2} />
    </>
  ),
  video_wall: ({ w, d, s }) => (
    <>
      <rect x={-w / 2} y={-0.07 * s} width={w} height={0.14 * s} fill="#4b545c" />
      <path d={[-1, 0, 1].map((k) => `M${(k * w) / 4} ${-0.07 * s}V${0.07 * s}`).join("") + [-1, 1].map((k) => `M${k * w * 0.4} ${-d / 2}V${d / 2}`).join("")} stroke={DARK} />
    </>
  ),
  workbench: ({ w, d, s }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={CARD} />
      <rect x={-w * 0.3} y={-d * 0.25} width={0.5 * s} height={0.36 * s} fill={DARK} />
      <path d={`M${w * 0.1} ${-d * 0.1}h${0.4 * s}`} />
    </>
  ),
  shelf: ({ w, d }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={BODY} />
      {[-0.42, -0.12, 0.14].map((k, i) => (
        <rect key={k} x={k * w} y={-d * 0.34} width={w * [0.26, 0.22, 0.28][i]!} height={d * 0.68} fill={CARD} />
      ))}
    </>
  ),
  trolley: ({ w, d }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w * 0.9} height={d} fill={BODY} />
      <path d={`M${w / 2} ${-d * 0.4}V${d * 0.4}M${w * 0.4} ${-d * 0.4}H${w / 2}M${w * 0.4} ${d * 0.4}H${w / 2}`} strokeWidth={2} />
    </>
  ),
  pallet: ({ w, d }) => (
    <>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} fill="#dcc39a" />
      <rect x={-w * 0.42} y={-d * 0.42} width={w * 0.42} height={d * 0.84} fill={CARD} />
      <rect x={0} y={-d * 0.42} width={w * 0.42} height={d * 0.84} fill={CARD} />
      <path d={`M${-w * 0.21} ${-d * 0.42}V${d * 0.42}M${w * 0.21} ${-d * 0.42}V${d * 0.42}`} strokeOpacity={0.5} />
    </>
  ),
  pallet_jack: ({ w, d }) => (
    <>
      <path d={`M${-w * 0.36} ${-d / 2}h${w * 0.24}V${d * 0.14}h${w * 0.24}V${-d / 2}h${w * 0.24}V${d * 0.3}H${-w * 0.36}z`} fill="#e3b9a0" />
      <path d={`M0 ${d * 0.3}V${d * 0.46}M${-w * 0.2} ${d * 0.46}H${w * 0.2}`} strokeWidth={2.5} />
    </>
  ),
};

/** A fitting on the 2D map, drawn as on an architect's plan. */
export function FittingSymbol({ fitting: f, pxPerM }: { fitting: StandingFitting; pxPerM: number }) {
  const { label, widthM, depthM } = FITTINGS[f.kind];
  return (
    <g transform={`translate(${f.x * pxPerM} ${f.y * pxPerM}) rotate(${f.rotationDeg})`} stroke={LINE} strokeWidth={1}>
      <title>{label}</title>
      {DRAWINGS[f.kind]({ w: widthM * pxPerM, d: depthM * pxPerM, s: pxPerM })}
    </g>
  );
}
