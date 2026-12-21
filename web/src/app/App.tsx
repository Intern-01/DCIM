import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { RouterProvider, createBrowserRouter } from "react-router";
import { Toaster } from "sonner";

import { createQueryClient } from "@/shared/api/queryClient";

import { LocationScopeProvider } from "./layout/locations";
import { routes } from "./routes";

type Router = ReturnType<typeof createBrowserRouter>;

/** Providers around the routed screens. Tests pass their own router (memory history). */
export function App({ router }: { router?: Router }) {
  const [queryClient] = useState(createQueryClient);
  const [appRouter] = useState(() => router ?? createBrowserRouter(routes));
  return (
    <QueryClientProvider client={queryClient}>
      <LocationScopeProvider>
        <RouterProvider router={appRouter} />
      </LocationScopeProvider>
      <Toaster
        position="top-right"
        offset={58}
        richColors
        closeButton
        toastOptions={{ style: { borderRadius: 3, fontFamily: "inherit", fontSize: 13 } }}
      />
    </QueryClientProvider>
  );
}
