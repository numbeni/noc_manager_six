import { db, sitesTable, checksTable, dnsResolverTestsTable, type Site, type Check, type InsertCheck } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { logger } from "../lib/logger";
import { logEvent } from "./logger";
import { checkHttp } from "./http";
import { checkTcpPort } from "./tcp";
import { checkSsl } from "./ssl";
import { quickDnsCheck } from "./dns";
import { detectBlockedStatus } from "./blocked";
import { processCheckResult } from "./incidents";
import { maybeAlertOnCheck } from "./alerts";
import {
  isMonitoringPaused,
  isSweepCancelRequested,
  clearSweepCancel,
  markSweepStarted,
  markSweepCompleted,
  setCurrentTarget,
  clearCurrentTarget,
} from "./monitor-state";
import { emitConsoleEvent } from "./console-events";
import { broadcastSse } from "../services/sse-broadcast";
import {
  setQueue,
  markChecking,
  markCompleted,
  markFailed,
  markQueueCompleted,
  setNextCycleQueue,
  clearNextCycleQueue,
  skipAllWaiting,
} from "./queue-state";

export type OverallStatus =
  | "up"
  | "slow"
  | "down"
  | "degraded"
  | "blocked"
  | "unknown";

export interface FullCheckResult {
  overallStatus: OverallStatus;
  httpStatus: number | null;
  responseTimeMs: number | null;
  dnsStatus: string | null;
  dnsResolveMs: number | null;
  resolvedIp: string | null;
  resolverUsed: string | null;
  resolverAddress: string | null;
  tcp80Open: boolean | null;
  tcp443Open: boolean | null;
  sslStatus: string | null;
  sslDaysRemaining: number | null;
  sslIssuer: string | null;
  errorType: string | null;
  errorMessage: string | null;
  blockedReason: string | null;
}

export function deriveHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export async function runFullCheck(site: Site): Promise<FullCheckResult> {
  const host = site.host;
  const useHttps = isHttps(site.url);

  // DNS first — every check resolves DNS and stores the result.
  setCurrentTarget(site.id, site.name, "dns");
  const dns = await quickDnsCheck(host);
  emitConsoleEvent({
    type: "dns",
    level: dns.ok ? "info" : "warn",
    siteId: site.id,
    siteName: site.name,
    message: `dns ${dns.ok ? "ok" : "fail"} ${dns.resolveMs ? `(${dns.resolveMs}ms)` : ""} ${dns.addresses[0] ?? ""}`.trim(),
    details: { ok: dns.ok, status: dns.status, addresses: dns.addresses },
  });

  setCurrentTarget(site.id, site.name, "http+tcp+ssl");
  // Independent layers run in parallel
  const [http, tcp80, tcp443, ssl] = await Promise.all([
    checkHttp(site.url),
    checkTcpPort(host, 80),
    checkTcpPort(host, 443),
    useHttps
      ? checkSsl(host, 443)
      : Promise.resolve({
          status: "unknown" as const,
          daysRemaining: null,
          issuer: null,
          error: null,
        }),
  ]);

  emitConsoleEvent({
    type: "http",
    level: http.status === "ok" ? "info" : http.status === "slow" ? "warn" : "error",
    siteId: site.id,
    siteName: site.name,
    message: `http ${http.status}${http.httpStatus ? ` ${http.httpStatus}` : ""}${http.responseTimeMs ? ` ${Math.round(http.responseTimeMs)}ms` : ""}`,
    details: { status: http.status, httpStatus: http.httpStatus, responseTimeMs: http.responseTimeMs },
  });
  emitConsoleEvent({
    type: "tcp",
    level: tcp80 || tcp443 ? "info" : "warn",
    siteId: site.id,
    siteName: site.name,
    message: `tcp 80=${tcp80 ? "open" : "closed"} 443=${tcp443 ? "open" : "closed"}`,
    details: { tcp80, tcp443 },
  });
  if (useHttps) {
    emitConsoleEvent({
      type: "ssl",
      level: ssl.status === "valid" ? "info" : ssl.status === "expiring_soon" ? "warn" : ssl.status === "unknown" ? "debug" : "error",
      siteId: site.id,
      siteName: site.name,
      message: `ssl ${ssl.status}${ssl.daysRemaining != null ? ` (${ssl.daysRemaining}d)` : ""}`,
      details: { status: ssl.status, daysRemaining: ssl.daysRemaining, issuer: ssl.issuer },
    });
  }

  // Evidence-based blocked detection — never relies on hardcoded lists.
  const blocked = detectBlockedStatus({
    httpStatus: http.httpStatus,
    bodySample: http.bodySample,
    headers: http.headers,
  });

  let overallStatus: OverallStatus = "up";
  let errorType: string | null = null;
  let errorMessage: string | null = null;

  if (blocked.blocked) {
    overallStatus = "blocked";
    errorType = "blocked";
    errorMessage = blocked.reason;
  } else if (!dns.ok) {
    overallStatus = "down";
    errorType = "dns_failure";
    errorMessage = dns.error || "DNS resolution failed";
  } else if (http.status === "down" || http.status === "timeout") {
    overallStatus = "down";
    errorType = http.errorType;
    errorMessage = http.errorMessage;
  } else if (http.status === "server_error") {
    overallStatus = "down";
    errorType = "application_issue";
    errorMessage = http.errorMessage;
  } else if (
    useHttps &&
    (ssl.status === "expired" ||
      ssl.status === "hostname_mismatch" ||
      ssl.status === "invalid")
  ) {
    overallStatus = "degraded";
    errorType = "ssl_issue";
    errorMessage = ssl.error || `SSL ${ssl.status}`;
  } else if (http.status === "slow" || dns.status === "slow") {
    overallStatus = "slow";
    errorType = "latency_issue";
    errorMessage = http.errorMessage || `Slow DNS (${dns.resolveMs}ms)`;
  } else if (http.status === "client_error") {
    overallStatus = "degraded";
    errorType = "application_issue";
    errorMessage = http.errorMessage;
  } else if (useHttps && ssl.status === "expiring_soon") {
    overallStatus = "degraded";
    errorType = "ssl_issue";
    errorMessage = `SSL cert expires in ${ssl.daysRemaining} days`;
  }

  return {
    overallStatus,
    httpStatus: http.httpStatus,
    responseTimeMs: http.responseTimeMs,
    dnsStatus: dns.status,
    dnsResolveMs: dns.resolveMs,
    resolvedIp: dns.addresses.length > 0 ? dns.addresses.join(",") : null,
    resolverUsed: dns.resolverUsed,
    resolverAddress: dns.resolverAddress,
    tcp80Open: tcp80,
    tcp443Open: tcp443,
    sslStatus: useHttps ? ssl.status : null,
    sslDaysRemaining: ssl.daysRemaining,
    sslIssuer: ssl.issuer,
    errorType,
    errorMessage,
    blockedReason: blocked.reason,
  };
}

export async function runAndStoreCheck(site: Site) {
  // Capture the previous check BEFORE running the new one — used by the alert
  // engine to detect state transitions (UP→DOWN, DOWN→UP, etc.).
  let previousCheck: Check | null = null;
  try {
    const prevRows = await db
      .select()
      .from(checksTable)
      .where(eq(checksTable.siteId, site.id))
      .orderBy(desc(checksTable.timestamp))
      .limit(1);
    previousCheck = prevRows[0] ?? null;
  } catch (err) {
    logger.warn({ err, siteId: site.id }, "Failed to fetch previous check");
  }

  const result = await runFullCheck(site);
  const insert: InsertCheck = {
    siteId: site.id,
    overallStatus: result.overallStatus,
    httpStatus: result.httpStatus,
    responseTimeMs: result.responseTimeMs,
    dnsStatus: result.dnsStatus,
    dnsResolveMs: result.dnsResolveMs,
    tcp80Open: result.tcp80Open,
    tcp443Open: result.tcp443Open,
    sslStatus: result.sslStatus,
    sslDaysRemaining: result.sslDaysRemaining,
    sslIssuer: result.sslIssuer,
    errorType: result.errorType,
    errorMessage: result.errorMessage,
    blockedReason: result.blockedReason,
    resolvedIp: result.resolvedIp,
    resolverUsed: result.resolverUsed,
  };
  const [row] = await db.insert(checksTable).values(insert).returning();
  if (!row) throw new Error("Failed to insert check");

  // Save DNS resolver test result for performance analytics (fire-and-forget)
  if (result.resolverUsed && result.resolverAddress) {
    db.insert(dnsResolverTestsTable).values({
      resolverName: result.resolverUsed,
      resolverAddress: result.resolverAddress,
      domain: site.host,
      siteId: site.id,
      success: result.dnsStatus !== "failed",
      latencyMs: result.dnsResolveMs != null ? Math.round(result.dnsResolveMs) : null,
      resolvedIp: result.resolvedIp ? result.resolvedIp.split(",")[0] ?? null : null,
      errorMessage: result.dnsStatus === "failed" ? (result.errorMessage ?? null) : null,
      source: "auto",
    }).catch(() => {});
  }

  if (result.overallStatus === "up" || result.overallStatus === "slow") {
    if (!site.hasEverBeenUp) {
      await db
        .update(sitesTable)
        .set({ hasEverBeenUp: true, lastSuccessAt: row.timestamp })
        .where(eq(sitesTable.id, site.id));
    } else {
      await db
        .update(sitesTable)
        .set({ lastSuccessAt: row.timestamp })
        .where(eq(sitesTable.id, site.id));
    }
  }

  const level =
    result.overallStatus === "down"
      ? "error"
      : result.overallStatus === "degraded" ||
          result.overallStatus === "slow" ||
          result.overallStatus === "blocked"
        ? "warn"
        : "info";

  if (result.overallStatus === "blocked") {
    logEvent(
      "warn",
      "monitor",
      `[BLOCKED] ${site.host} — HTTP ${result.httpStatus ?? "—"} (${result.blockedReason ?? "unknown"})`,
      {
        siteId: site.id,
        details: {
          url: site.url,
          httpStatus: result.httpStatus,
          blockedReason: result.blockedReason,
        },
      },
    );
  }

  const detailParts: string[] = [];
  if (result.httpStatus) detailParts.push(`HTTP ${result.httpStatus}`);
  if (result.responseTimeMs != null)
    detailParts.push(`${Math.round(result.responseTimeMs)}ms`);
  if (result.resolvedIp) detailParts.push(`→ ${result.resolvedIp.split(",")[0]}`);
  if (result.errorMessage) detailParts.push(result.errorMessage);
  logEvent(
    level,
    "monitor",
    `${site.name} → ${result.overallStatus.toUpperCase()}${
      detailParts.length ? " (" + detailParts.join(", ") + ")" : ""
    }`,
    {
      siteId: site.id,
      details: {
        url: site.url,
        overallStatus: result.overallStatus,
        httpStatus: result.httpStatus,
        responseTimeMs: result.responseTimeMs,
        dnsStatus: result.dnsStatus,
        resolvedIp: result.resolvedIp,
        resolverUsed: result.resolverUsed,
        sslStatus: result.sslStatus,
        sslDaysRemaining: result.sslDaysRemaining,
        errorType: result.errorType,
        errorMessage: result.errorMessage,
        blockedReason: result.blockedReason,
      },
    },
  );

  await processCheckResult(site, row);
  await maybeAlertOnCheck(site, previousCheck, row);
  return row;
}

let intervalHandle: NodeJS.Timeout | null = null;
let inFlight = false;

export async function runMonitoringSweep() {
  if (isMonitoringPaused()) {
    logger.info("Monitoring sweep skipped — monitoring is paused");
    return;
  }
  if (inFlight) {
    logger.warn("Monitoring sweep already in progress, skipping");
    return;
  }
  inFlight = true;
  // Always reset the cancel signal at the start of a fresh sweep so a stale
  // flag from a previous cancelled sweep never blocks the new one.
  clearSweepCancel();
  markSweepStarted();
  let checked = 0;
  let wasCancelled = false;
  try {
    const allSites = await db.select().from(sitesTable).where(eq(sitesTable.enabled, true));
    // Skip sites that have per-site monitoring paused
    const sites = allSites.filter((s) => !s.monitoringPaused);
    const pausedCount = allSites.length - sites.length;
    if (sites.length === 0) {
      if (pausedCount > 0) {
        logEvent("info", "system", `Monitoring sweep skipped — all ${pausedCount} enabled site(s) have per-site monitoring paused`);
      }
      markSweepCompleted(0);
      return;
    }
    logger.info({ count: sites.length, pausedCount }, "Starting monitoring sweep");
    logEvent("info", "system", `Monitoring sweep started for ${sites.length} sites${pausedCount > 0 ? ` (${pausedCount} paused)` : ""}`);
    broadcastSse({ type: "sweep_started", siteCount: sites.length, timestamp: new Date().toISOString() });
    emitConsoleEvent({
      type: "cycle",
      level: "info",
      message: `sweep started — ${sites.length} site(s)${pausedCount > 0 ? ` (${pausedCount} paused)` : ""}`,
      details: { count: sites.length, pausedCount },
    });

    setQueue(
      "scheduled-sweep",
      sites.map((s) => ({ id: s.id, name: s.name, host: s.host, url: s.url })),
    );

    const concurrency = 4;
    let i = 0;

    async function worker() {
      while (true) {
        // Check for pause/cancel BEFORE picking the next site — this is the
        // critical safety gate that stops in-progress sweeps when paused.
        if (isMonitoringPaused() || isSweepCancelRequested()) {
          wasCancelled = true;
          return;
        }
        const idx = i++;
        if (idx >= sites.length) return;
        const site = sites[idx]!;
        // Re-check per-site pause in case it changed during the sweep
        if (site.monitoringPaused) {
          continue;
        }
        try {
          markChecking(site.id);
          emitConsoleEvent({
            type: "site",
            level: "info",
            siteId: site.id,
            siteName: site.name,
            message: `checking ${site.host}`,
          });
          await runAndStoreCheck(site);
          markCompleted(site.id);
          checked++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          markFailed(site.id, msg);
          logger.error({ err, siteId: site.id }, "Check failed");
          emitConsoleEvent({
            type: "site",
            level: "error",
            siteId: site.id,
            siteName: site.name,
            message: `check error — ${msg}`,
          });
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, sites.length) }, () => worker()),
    );

    broadcastSse({
      type: "sweep_completed",
      checked,
      siteCount: sites.length,
      cancelled: wasCancelled,
      timestamp: new Date().toISOString(),
    });
    emitConsoleEvent({
      type: "cycle",
      level: "info",
      message: `sweep ${wasCancelled ? "cancelled" : "completed"} — ${checked}/${sites.length} site(s)`,
      details: { count: sites.length, checked, cancelled: wasCancelled },
    });
  } finally {
    inFlight = false;
    clearCurrentTarget();
    // Mark any items still waiting as skipped (sweep ended before they ran)
    if (wasCancelled) {
      skipAllWaiting();
    }
    clearSweepCancel();
    markQueueCompleted();
    markSweepCompleted(checked);

    // Pre-populate the "next cycle" list so the UI shows what's coming up
    // during the countdown. Skip this when monitoring is paused — there is
    // no next cycle to preview.
    if (!isMonitoringPaused()) {
      try {
        const nextSites = await db
          .select()
          .from(sitesTable)
          .where(eq(sitesTable.enabled, true));
        setNextCycleQueue(
          nextSites.map((s) => ({ id: s.id, name: s.name, host: s.host, url: s.url })),
        );
      } catch {
        // Non-critical — UI just won't show the preview
      }
    } else {
      clearNextCycleQueue();
    }
  }
}

let currentIntervalMs = 60_000;

export function getCurrentMonitorIntervalMs(): number {
  return currentIntervalMs;
}

export function startMonitoringScheduler(intervalMs = 60_000) {
  if (intervalHandle) return;
  currentIntervalMs = intervalMs;
  runMonitoringSweep().catch((err) =>
    logger.error({ err }, "Initial monitoring sweep failed"),
  );
  intervalHandle = setInterval(() => {
    runMonitoringSweep().catch((err) =>
      logger.error({ err }, "Monitoring sweep failed"),
    );
  }, intervalMs);
  logger.info({ intervalMs }, "Monitoring scheduler started");
  logEvent(
    "info",
    "system",
    `Monitoring scheduler started — interval ${intervalMs}ms (~${Math.round(intervalMs / 1000)}s)`,
  );
}

/**
 * Live-reschedule the monitoring loop without restarting the server.
 * Used by the Settings UI when an operator changes monitorIntervalMs.
 */
export function restartMonitoringScheduler(intervalMs: number) {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
  startMonitoringScheduler(intervalMs);
  logEvent(
    "info",
    "system",
    `Monitoring scheduler re-scheduled — new interval ${intervalMs}ms (~${Math.round(intervalMs / 1000)}s)`,
  );
}
