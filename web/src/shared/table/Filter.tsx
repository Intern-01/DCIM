import { Select } from "@/shared/ui/Field";

interface FilterProps {
  id: string;
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
}

/** A dropdown above a table; empty = All. */
export function Filter({ id, label, value, options, onChange }: FilterProps) {
  return (
    <>
      <label className="control-label ml-1" htmlFor={id}>
        {label}
      </label>
      <Select id={id} className="auto" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </>
  );
}
