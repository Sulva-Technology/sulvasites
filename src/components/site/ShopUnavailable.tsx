"use client";

export default function ShopUnavailable({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-6 py-16">
      <h1 className="text-2xl font-semibold">The shop is temporarily unavailable</h1>
      <p>Give it a moment, then try again. Your bag stays on this device.</p>
      <button type="button" className="rounded-full bg-koi-deep px-5 py-2.5 text-white" onClick={reset}>Try again</button>
    </main>
  );
}
