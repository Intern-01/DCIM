import { ButtonGroup } from "@/shared/ui/Button";

type Rotation = "0" | "90" | "180" | "270";
const OPTIONS: ReadonlyArray<{ value: Rotation; label: string }> = [
  { value: "0", label: "0°" },
  { value: "90", label: "90°" },
  { value: "180", label: "180°" },
  { value: "270", label: "270°" },
];

/** The one way to turn something on the floor map: an asset being placed, a placed one, an area. */
export function RotationPick({ value, onChange }: { value: number; onChange: (deg: number) => void }) {
  return (
    <div className="btn-group-fill">
      <ButtonGroup size="sm" label="Rotation" value={String(value) as Rotation} options={OPTIONS} onChange={(v) => Number(v) !== value && onChange(Number(v))} />
    </div>
  );
}
