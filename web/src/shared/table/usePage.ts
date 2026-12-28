import { useState } from "react";

/** Page and rows per page of a list. Other filters start again at page 1. */
export function usePage(filters: unknown) {
  const key = JSON.stringify(filters);
  const [at, setAt] = useState({ key, page: 1 });
  const [pageSize, setPageSize] = useState(50);
  return {
    page: at.key === key ? at.page : 1,
    pageSize,
    onPageChange: (page: number) => setAt({ key, page }),
    onPageSizeChange: (size: number) => {
      setPageSize(size);
      setAt({ key, page: 1 });
    },
  };
}
