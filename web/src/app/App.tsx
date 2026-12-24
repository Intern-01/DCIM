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
        position="bottom-right"
        offset={{ bottom: 46, right: 16 }} // clear of the status bar
        mobileOffset={{ bottom: 46 }}
        closeButton
        toastOptions={{ style: { fontFamily: "inherit" } }}
      />
    </QueryClientProvider>
  );
}
