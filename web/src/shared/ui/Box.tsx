import clsx from "clsx";
import type { ReactNode } from "react";

interface BoxProps {
  title?: ReactNode;
  /** Icon buttons or controls at the right of the header. */
  tools?: ReactNode;
  footer?: ReactNode;
  /** Blue top border: the main box of a screen. */
  primary?: boolean;
  /** Removes the body padding (tables that run edge to edge). */
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}

/** White card with a 3 px top border, an optional title row and footer. */
export function Box({ title, tools, footer, primary, flush, className, bodyClassName, children }: BoxProps) {
  return (
    <section className={clsx("box", primary && "box-primary", className)}>
      {title || tools ? (
        <header className="box-header">
          {title ? <h2 className="box-title">{title}</h2> : null}
          {tools ? <div className="box-tools">{tools}</div> : null}
        </header>
      ) : null}
      <div className={clsx(!flush && "box-body", bodyClassName)}>{children}</div>
      {footer ? <footer className="box-footer">{footer}</footer> : null}
    </section>
  );
}
