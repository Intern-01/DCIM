import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { Icon } from "./Icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** ghost: no border until hovered, for toolbar actions next to a primary button. soft: light blue with blue text, an action that shows something. */
  variant?: "default" | "primary" | "soft" | "danger" | "ghost";
  size?: "md" | "sm";
  /** @mdi/js path shown before the label. */
  icon?: string;
  /** Pressed state for toggles. */
  active?: boolean;
  /** Disables the button while a request runs. */
  busy?: boolean;
  children?: ReactNode;
}

export function Button({ variant = "default", size = "md", icon, active, busy, className, children, disabled, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={clsx("btn", variant === "primary" && "btn-primary", variant === "soft" && "btn-soft", variant === "danger" && "btn-danger", variant === "ghost" && "btn-ghost", size === "sm" && "btn-sm", active && "active", className)}
      disabled={disabled || busy}
      aria-pressed={active === undefined ? undefined : active}
      aria-busy={busy || undefined}
      {...rest}
    >
      {icon ? <Icon path={icon} size={size === "sm" ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

/** Small grey icon button for box headers (download, full screen, settings…). */
export function ToolButton({ icon, label, ...rest }: { icon: string; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="btn-tool" title={label} aria-label={label} {...rest}>
      <Icon path={icon} size={16} />
    </button>
  );
}

/** Joined buttons where exactly one is active (2D | 3D, Front | Back). */
export function ButtonGroup<T extends string>({ value, options, onChange, size, label }: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  size?: "md" | "sm";
  label: string;
}) {
  return (
    <div className="btn-group" role="group" aria-label={label}>
      {options.map((o) => (
        <Button key={o.value} size={size} active={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </Button>
      ))}
    </div>
  );
}
