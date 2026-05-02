/**
 * App-wide runtime settings.
 *
 * Storage: `app_settings` (key/value table). Rows override env defaults.
 * Cache : in-memory; refreshed on every PUT and on scheduler restarts.
 */

import { db, appSettingsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { logger } from "../lib/logger";

export type AlertLanguage = "fa" | "en";
export type ThemeMode = "dark" | "light";
export type DashboardView = "list" | "grid";
export type DateFormat = "iso" | "relative" | "local";
export type AlertSeverity = "info" | "warning" | "critical";

export interface AppSettings {
  // Alerts
  nextcloudAlertsEnabled: boolean;
  alertLanguage: AlertLanguage;
  suppressResolvedAlerts: boolean;
  alertCooldownSec: number;
  alertSeverities: AlertSeverity[];

  // Monitoring
  monitorIntervalMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
  requestTimeoutMs: number;
  slowResponseMs: number;

  // Display
  themeMode: ThemeMode;
  autoRefreshSec: number;
  dateFormat: DateFormat;
  defaultDashboardView: DashboardView;
}

export const MIN_MONITOR_INTERVAL_MS = 30_000;
export const DEFAULT_MONITOR_INTERVAL_MS = 120_000;

const KNOWN_KEYS = [
  "nextcloudAlertsEnabled",
  "alertLanguage",
  "monitorIntervalMs",
  "suppressResolvedAlerts",
  "alertCooldownSec",
  "alertSeverities",
  "failureThreshold",
  "recoveryThreshold",
  "requestTimeoutMs",
  "slowResponseMs",
  "themeMode",
  "autoRefreshSec",
  "dateFormat",
  "defaultDashboardView",
] as const;
type SettingKey = (typeof KNOWN_KEYS)[number];

let cache: AppSettings | null = null;

function envMonitorIntervalMs(): number {
  const rawMs = process.env["MONITOR_INTERVAL_MS"];
  const rawSec = process.env["MONITOR_INTERVAL_SECONDS"];
  if (rawMs !== undefined) {
    const n = Number(rawMs);
    if (Number.isFinite(n) && n > 0) {
      return Math.max(MIN_MONITOR_INTERVAL_MS, n);
    }
  }
  if (rawSec !== undefined) {
    const n = Number(rawSec);
    if (Number.isFinite(n) && n > 0) {
      return Math.max(MIN_MONITOR_INTERVAL_MS, n * 1000);
    }
  }
  return DEFAULT_MONITOR_INTERVAL_MS;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const v = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return fallback;
}

function parseLang(value: string | undefined, fallback: AlertLanguage): AlertLanguage {
  if (value === "en" || value === "fa") return value;
  return fallback;
}

function parseTheme(value: string | undefined, fallback: ThemeMode): ThemeMode {
  if (value === "dark" || value === "light") return value;
  return fallback;
}

function parseDateFormat(value: string | undefined, fallback: DateFormat): DateFormat {
  if (value === "iso" || value === "relative" || value === "local") return value;
  return fallback;
}

function parseDashboardView(value: string | undefined, fallback: DashboardView): DashboardView {
  if (value === "list" || value === "grid") return value;
  return fallback;
}

function parseInt(value: string | undefined, fallback: number, min?: number, max?: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  let out = Math.floor(n);
  if (min !== undefined) out = Math.max(min, out);
  if (max !== undefined) out = Math.min(max, out);
  return out;
}

function parseSeverities(value: string | undefined, fallback: AlertSeverity[]): AlertSeverity[] {
  if (value === undefined) return fallback;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return fallback;
    const allowed: AlertSeverity[] = ["info", "warning", "critical"];
    const out = parsed.filter((v): v is AlertSeverity => allowed.includes(v));
    return out.length > 0 ? out : fallback;
  } catch {
    return fallback;
  }
}

function defaultsFromEnv(): AppSettings {
  return {
    nextcloudAlertsEnabled: true,
    alertLanguage: "fa",
    suppressResolvedAlerts: false,
    alertCooldownSec: 1800, // 30 min
    alertSeverities: ["warning", "critical"],

    monitorIntervalMs: envMonitorIntervalMs(),
    failureThreshold: 2,
    recoveryThreshold: 2,
    requestTimeoutMs: 15_000,
    slowResponseMs: 3_000,

    themeMode: "light",
    autoRefreshSec: 30,
    dateFormat: "relative",
    defaultDashboardView: "list",
  };
}

async function loadFromDb(): Promise<AppSettings> {
  const defaults = defaultsFromEnv();
  try {
    const rows = await db
      .select()
      .from(appSettingsTable)
      .where(inArray(appSettingsTable.key, KNOWN_KEYS as unknown as string[]));
    const map = new Map(rows.map((r) => [r.key, r.value]));

    const intervalRaw = map.get("monitorIntervalMs");
    const intervalParsed = intervalRaw !== undefined ? Number(intervalRaw) : NaN;
    const intervalFromDb =
      Number.isFinite(intervalParsed) && intervalParsed > 0
        ? Math.max(MIN_MONITOR_INTERVAL_MS, intervalParsed)
        : null;

    return {
      nextcloudAlertsEnabled: parseBool(map.get("nextcloudAlertsEnabled"), defaults.nextcloudAlertsEnabled),
      alertLanguage: parseLang(map.get("alertLanguage"), defaults.alertLanguage),
      suppressResolvedAlerts: parseBool(map.get("suppressResolvedAlerts"), defaults.suppressResolvedAlerts),
      alertCooldownSec: parseInt(map.get("alertCooldownSec"), defaults.alertCooldownSec, 30, 24 * 60 * 60),
      alertSeverities: parseSeverities(map.get("alertSeverities"), defaults.alertSeverities),

      monitorIntervalMs: intervalFromDb ?? defaults.monitorIntervalMs,
      failureThreshold: parseInt(map.get("failureThreshold"), defaults.failureThreshold, 1, 10),
      recoveryThreshold: parseInt(map.get("recoveryThreshold"), defaults.recoveryThreshold, 1, 10),
      requestTimeoutMs: parseInt(map.get("requestTimeoutMs"), defaults.requestTimeoutMs, 2_000, 60_000),
      slowResponseMs: parseInt(map.get("slowResponseMs"), defaults.slowResponseMs, 200, 30_000),

      themeMode: parseTheme(map.get("themeMode"), defaults.themeMode),
      autoRefreshSec: parseInt(map.get("autoRefreshSec"), defaults.autoRefreshSec, 5, 600),
      dateFormat: parseDateFormat(map.get("dateFormat"), defaults.dateFormat),
      defaultDashboardView: parseDashboardView(map.get("defaultDashboardView"), defaults.defaultDashboardView),
    };
  } catch (err) {
    logger.warn({ err }, "Failed to load app_settings, using env defaults");
    return defaults;
  }
}

export async function getSettings(force = false): Promise<AppSettings> {
  if (!cache || force) {
    cache = await loadFromDb();
  }
  return cache;
}

/** Synchronous accessor — falls back to env defaults until first load. */
export function getCachedSettings(): AppSettings {
  return cache ?? defaultsFromEnv();
}

export async function refreshSettingsCache(): Promise<AppSettings> {
  cache = await loadFromDb();
  return cache;
}

export type SettingsPatch = Partial<AppSettings>;

export async function updateSettings(patch: SettingsPatch): Promise<AppSettings> {
  const writes: { key: SettingKey; value: string }[] = [];

  const pushBool = (key: SettingKey, v: unknown) => {
    if (typeof v === "boolean") writes.push({ key, value: v ? "true" : "false" });
  };
  const pushStr = (key: SettingKey, v: unknown) => {
    if (typeof v === "string") writes.push({ key, value: v });
  };
  const pushIntClamped = (key: SettingKey, v: unknown, min: number, max?: number) => {
    if (typeof v === "number" && Number.isFinite(v)) {
      let n = Math.floor(v);
      n = Math.max(min, n);
      if (max !== undefined) n = Math.min(max, n);
      writes.push({ key, value: String(n) });
    }
  };

  pushBool("nextcloudAlertsEnabled", patch.nextcloudAlertsEnabled);
  pushBool("suppressResolvedAlerts", patch.suppressResolvedAlerts);
  if (patch.alertLanguage === "fa" || patch.alertLanguage === "en") {
    pushStr("alertLanguage", patch.alertLanguage);
  }
  pushIntClamped("alertCooldownSec", patch.alertCooldownSec, 30, 24 * 60 * 60);
  if (Array.isArray(patch.alertSeverities)) {
    const allowed: AlertSeverity[] = ["info", "warning", "critical"];
    const filtered = patch.alertSeverities.filter((v) => allowed.includes(v as AlertSeverity));
    if (filtered.length > 0) writes.push({ key: "alertSeverities", value: JSON.stringify(filtered) });
  }

  pushIntClamped("monitorIntervalMs", patch.monitorIntervalMs, MIN_MONITOR_INTERVAL_MS);
  pushIntClamped("failureThreshold", patch.failureThreshold, 1, 10);
  pushIntClamped("recoveryThreshold", patch.recoveryThreshold, 1, 10);
  pushIntClamped("requestTimeoutMs", patch.requestTimeoutMs, 2_000, 60_000);
  pushIntClamped("slowResponseMs", patch.slowResponseMs, 200, 30_000);

  if (patch.themeMode === "dark" || patch.themeMode === "light") {
    pushStr("themeMode", patch.themeMode);
  }
  pushIntClamped("autoRefreshSec", patch.autoRefreshSec, 5, 600);
  if (patch.dateFormat === "iso" || patch.dateFormat === "relative" || patch.dateFormat === "local") {
    pushStr("dateFormat", patch.dateFormat);
  }
  if (patch.defaultDashboardView === "list" || patch.defaultDashboardView === "grid") {
    pushStr("defaultDashboardView", patch.defaultDashboardView);
  }

  for (const { key, value } of writes) {
    const existing = await db
      .select()
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, key))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(appSettingsTable)
        .set({ value, updatedAt: new Date() })
        .where(eq(appSettingsTable.key, key));
    } else {
      await db.insert(appSettingsTable).values({ key, value });
    }
  }

  return refreshSettingsCache();
}
