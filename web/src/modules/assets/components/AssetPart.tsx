import type { ReactNode } from "react";

/** A titled part of a view of an asset: the drawing of a face, the summary. */
export function AssetPart({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <section className="asset-part">
      <header>
        <h3>{title}</h3>
        {tools}
      </header>
      {children}
    </section>
  );
}
