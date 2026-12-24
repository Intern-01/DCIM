import type { ReactNode } from "react";

/** A section of a tab as a card: its title on a grey band, buttons at the right of it, a table below. */
export function SectionCard({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <section className="form-card table-card">
      <div className="form-section">
        <h3>{title}</h3>
        {tools}
      </div>
      {children}
    </section>
  );
}
