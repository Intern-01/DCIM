import { Fragment } from "react";

import { TextInput } from "./Field";

/** Width × depth × height in mm. An empty part follows the model. */
export interface Size {
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
}

export type SizeText = Record<keyof Size, string>;

export const NO_SIZE: Size = { widthMm: null, depthMm: null, heightMm: null };
export const NO_SIZE_TEXT: SizeText = { widthMm: "", depthMm: "", heightMm: "" };

const PARTS = [
  { key: "widthMm", letter: "W", label: "Width (mm)" },
  { key: "depthMm", letter: "D", label: "Depth (mm)" },
  { key: "heightMm", letter: "H", label: "Height (mm)" },
] as const;

export const sizeText = (s: Size | null | undefined): SizeText => ({
  widthMm: s?.widthMm == null ? "" : String(s.widthMm),
  depthMm: s?.depthMm == null ? "" : String(s.depthMm),
  heightMm: s?.heightMm == null ? "" : String(s.heightMm),
});

export const parseSize = (t: SizeText): Size => {
  const part = (v: string) => (v.trim() === "" ? null : Number(v));
  return { widthMm: part(t.widthMm), depthMm: part(t.depthMm), heightMm: part(t.heightMm) };
};

/** "W 800 × D 1200 × H 1991"; a dash when nothing is known. */
function formatSize(s: Partial<Size> | null | undefined): string {
  if (!s || PARTS.every((p) => s[p.key] == null)) return "—";
  return PARTS.map((p) => `${p.letter} ${s[p.key] ?? "—"}`).join(" × ");
}

/** The size as text on one line; a narrow column leaves the letters out. */
export function SizeLine({ size }: { size: Partial<Size> | null | undefined }) {
  const text = formatSize(size);
  if (!size || text === "—") return <div className="plain">—</div>;
  return (
    <div className="size-line">
      <div className="plain" title={text}>
        {PARTS.map((p, i) => (
          <Fragment key={p.key}>
            {i > 0 ? " × " : null}
            <span className="size-letter">{p.letter} </span>
            {size[p.key] ?? "—"}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

interface SizeInputsProps {
  /** Id of the first box, for the label in front of the line. */
  id?: string;
  value: SizeText;
  onChange: (key: keyof Size, value: string) => void;
  /** What an empty box stands for, shown in grey. */
  model: Partial<Size> | null | undefined;
  invalid?: (key: keyof Size) => boolean;
  /** Enter, or the pointer or keyboard leaving the line. */
  onCommit?: () => void;
}

/** One line of three boxes: width, depth, height. */
export function SizeInputs({ id, value, onChange, model, invalid, onCommit }: SizeInputsProps) {
  return (
    <div
      className="size-line"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onCommit?.();
      }}
    >
      <div className="size-inputs">
        {PARTS.map((p, i) => (
          <label key={p.key} title={p.label}>
            <span className="size-letter" aria-hidden="true">
              {p.letter}
            </span>
            <TextInput
              id={i === 0 ? id : undefined}
              type="number"
              min="1"
              step="any"
              aria-label={p.label}
              placeholder={model?.[p.key] == null ? "—" : String(model[p.key])}
              value={value[p.key]}
              invalid={invalid?.(p.key) ?? false}
              onChange={(e) => onChange(p.key, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && onCommit) {
                  e.preventDefault();
                  onCommit();
                }
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
