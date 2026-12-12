"use strict";

const personalMarket = (() => {
  const secret = new URLSearchParams(location.hash.slice(1)).get("personal");
  const header = new TextEncoder().encode("IMMK1");
  let keyPromise;
  let previous = {};

  function importKey() {
    const bytes = Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="),
      letter => letter.charCodeAt(0));
    return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
  }

  return {
    async load(cacheKey) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(secret ?? "")) return {};
      try {
        keyPromise ??= importKey();
        const response = await fetch("./personal-market.bin?v=" + cacheKey, {
          cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(6000)
        });
        if (!response.ok) return previous;
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length <= 33 || data.length >= 250_000 || header.some((byte, i) => data[i] !== byte)) {
          return previous;
        }
        const start = header.length;
        const decoded = await crypto.subtle.decrypt({name: "AES-GCM", iv: data.slice(start, start + 12)},
          await keyPromise, data.slice(start + 12));
        const stream = new Blob([decoded]).stream().pipeThrough(new DecompressionStream("gzip"));
        previous = await new Response(stream).json();
      } catch {
        // A cached successful view stays visible during temporary sync or network errors.
      }
      return previous;
    }
  };
})();
