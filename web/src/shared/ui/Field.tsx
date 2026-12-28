import clsx from "clsx";
import { useId } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

interface FieldProps {
  label: string;
  required?: boolean;
  /** Validation message under the control. */
  error?: string;
  /** Receives the id to put on the control. */
  children: (id: string) => ReactNode;
}

/** One row of a `.form-horizontal` grid: bold right-aligned label, control, error text. */
export function Field({ label, required, error, children }: FieldProps) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className={clsx(required && "required")}>
        {label}
      </label>
      <div>
        {children(id)}
        {error ? (
          <div className="help-error" role="alert">
            {error}
          </div>
        ) : null}
      </div>
    </>
  );
}

export function TextInput({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={clsx("form-control", invalid && "has-error", className)} aria-invalid={invalid || undefined} data-autofocus={rest.autoFocus || undefined} {...rest} />;
}

export function TextArea({ className, invalid, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={clsx("form-control", invalid && "has-error", className)} aria-invalid={invalid || undefined} data-autofocus={rest.autoFocus || undefined} {...rest} />;
}

export function Select({ className, invalid, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select className={clsx("form-control", invalid && "has-error", className)} aria-invalid={invalid || undefined} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({ label, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string }) {
  return (
    <label className="checkbox">
      <input type="checkbox" {...rest} />
      {label}
    </label>
  );
}
