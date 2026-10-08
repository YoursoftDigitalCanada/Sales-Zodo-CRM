import { useEffect, useState } from "react";

/** No Google iframe or request is created until the user asks to load this address. */
export function ConsentMapPreview({ query }: { query: string }) {
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  useEffect(() => setLoadedQuery(null), [query]);

  if (loadedQuery === query) {
    return <div className="space-y-2">
      <iframe
        title="Job site map preview"
        src={`https://maps.google.com/maps?q=${query}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
        width="100%"
        height="260"
        loading="lazy"
        referrerPolicy="no-referrer"
        className="w-full rounded-md border"
      />
      <button type="button" className="min-h-11 rounded-md border px-4 py-2 text-sm font-medium" onClick={() => setLoadedQuery(null)}>
        Unload map
      </button>
    </div>;
  }

  return <div className="space-y-3 rounded-md border border-dashed p-4 text-sm">
    <p>The map is optional. Loading it sends this site address and your IP address to Google, which may use cookies. See our <a href="/cookie-policy" target="_blank" rel="noopener noreferrer" className="underline">Cookie Policy (opens in a new tab)</a>.</p>
    <button type="button" className="min-h-11 rounded-md border px-4 py-2 font-medium" onClick={() => setLoadedQuery(query)}>
      Load Google map
    </button>
  </div>;
}
