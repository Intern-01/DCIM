// Phase 0 placeholder page. Phase 6 replaces it with the top-tab layout and router.
export function App() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex items-center gap-3 bg-nav px-4 py-3 text-white">
        <span className="font-bold">DCIM</span>
        <span className="text-sm text-slate-300">Data Centre Infrastructure Management</span>
      </header>
      <main className="p-6 text-sm text-slate-600">Web app scaffold is running.</main>
    </div>
  );
}
