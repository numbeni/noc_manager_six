import { performance } from "node:perf_hooks";

const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 10;

export type StatusGroup = "1xx" | "2xx" | "3xx" | "4xx" | "5xx" | "none";

export interface CurlCheckResult {
  url: string;
  finalUrl: string;
  statusCode: number | null;
  statusGroup: StatusGroup;
  responseTimeMs: number;
  redirectCount: number;
  contentType: string | null;
  server: string | null;
  ok: boolean;
  errorMessage: string | null;
  generatedAt: string;
}

function groupOf(status: number | null): StatusGroup {
  if (status == null) return "none";
  if (status >= 100 && status < 200) return "1xx";
  if (status >= 200 && status < 300) return "2xx";
  if (status >= 300 && status < 400) return "3xx";
  if (status >= 400 && status < 500) return "4xx";
  if (status >= 500 && status < 600) return "5xx";
  return "none";
}

/**
 * Lightweight curl-style probe. Follows up to MAX_REDIRECTS redirects manually
 * so we can count hops and capture the final URL accurately.
 *
 * NOTE: This is a DIAGNOSTIC. It must never affect a site's overall status.
 * The result is purely advisory.
 */
export async function runCurlCheck(initialUrl: string): Promise<CurlCheckResult> {
  const generatedAt = new Date().toISOString();
  const start = performance.now();
  let current = initialUrl;
  let redirectCount = 0;
  let lastStatus: number | null = null;
  let lastContentType: string | null = null;
  let lastServer: string | null = null;
  let errorMessage: string | null = null;

  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: ac.signal,
        headers: { "User-Agent": "NOC-Monitor-Curl/1.0" },
      });
      lastStatus = res.status;
      lastContentType = res.headers.get("content-type");
      lastServer = res.headers.get("server");
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) break;
        try {
          const next = new URL(location, current).toString();
          if (next === current) break; // redirect loop
          current = next;
          redirectCount++;
          continue;
        } catch {
          break;
        }
      }
      break;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
      lastStatus = null;
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  const responseTimeMs = Math.round(performance.now() - start);
  const ok =
    lastStatus !== null &&
    ((lastStatus >= 200 && lastStatus < 300) ||
      lastStatus === 301 ||
      lastStatus === 302);

  return {
    url: initialUrl,
    finalUrl: current,
    statusCode: lastStatus,
    statusGroup: groupOf(lastStatus),
    responseTimeMs,
    redirectCount,
    contentType: lastContentType,
    server: lastServer,
    ok,
    errorMessage,
    generatedAt,
  };
}
