import clsx from "clsx";

interface IconProps {
  /** SVG path from @mdi/js. */
  path: string;
  size?: number;
  className?: string;
  /** Accessible name; leave out for decoration next to a text label. */
  title?: string;
}

/** Solid glyph icon (Material Design Icons paths), coloured by the surrounding text. */
export function Icon({ path, size = 16, className, title }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      className={clsx("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path d={path} />
    </svg>
  );
}
