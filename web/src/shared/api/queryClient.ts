import { QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiError, errorMessage } from "./apiFetch";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** true = never toast when this query fails (the screen shows the state itself). */
      silent?: boolean;
    };
  }
}

/** Live values are polled; see the plan: GET /api/telemetry/latest every 5 s. */
export const LIVE_REFETCH_MS = 5000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.silent) return;
        // One toast per failing query until it works again; background refetches that fail stay quiet.
        if (query.state.data !== undefined) return;
        toast.error(errorMessage(error), { id: `query ${query.queryHash}` });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failures < 2,
      },
    },
  });
}
