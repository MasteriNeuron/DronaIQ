"use client";

/* A console page that failed to load shows this inside the console (the sidebar stays), with a retry, instead of a blank screen. */
export default function ConsoleError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-amber-300 bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold text-adm-navy">This page could not load</h1>
      <p className="mt-2 text-sm text-adm-mute">Your data is safe. This is usually a short network problem. Try again, or open another page from the menu.</p>
      <button type="button" onClick={() => retry()} className="mt-4 rounded-lg bg-adm-navy px-4 py-2 text-sm font-medium text-white hover:bg-adm-navy-2">Try again</button>
    </div>
  );
}
