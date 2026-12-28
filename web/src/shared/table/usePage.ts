import { useState } from "react";

/** Rows of the last list that was measured: the next one starts with it, so it seldom has to ask twice. */
let lastFit = 50;

/** Page of a list. A page has as many rows as fit on the screen (`onFit`, from the table); other filters start again at page 1. */
export function usePage(filters: unknown) {
  const key = JSON.stringify(filters);
  const [pageSize, setPageSize] = useState(lastFit);
  // the first row, not the page: it stays in sight when the window, and so the number of rows, changes
  const [at, setAt] = useState({ key, first: 0 });
  return {
    page: at.key === key ? Math.floor(at.first / pageSize) + 1 : 1,
    pageSize,
    onPageChange: (page: number) => setAt({ key, first: (page - 1) * pageSize }),
    onFit: (rows: number) => {
      lastFit = rows;
      setPageSize(rows);
    },
  };
}
