import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import {
  useGetDashboardSummary,
  getGetDashboardSummaryQueryKey,
  useListSites,
  getListSitesQueryKey,
  useRunCheckAllSites,
  useBulkDeleteSites,
  useBulkClearSiteChecks,
  useDeleteSite,
  useGetMonitorStatus,
  getGetMonitorStatusQueryKey,
  useGetMonitorLiveState,
  getGetMonitorLiveStateQueryKey,
  usePauseMonitoring,
  useResumeMonitoring,
  useGetAppSettings,
  getGetAppSettingsQueryKey,
  useRunSiteCheck,
  useAddSiteToMonitoringQueue,
  useBulkAddSitesToMonitoringQueue,
  OverallStatus,
  type SiteStatus,
} from "@workspace/api-client-react";
import {
  Activity,
  AlertTriangle,
  Clock,
  Globe,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  PlayCircle,
  Pause,
  Play,
  Trash2,
  MoreHorizontal,
  ChevronRight,
  FileText,
  ClipboardCopy,
  Download,
  LayoutGrid,
  List,
  ListPlus,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/status-badge";
import { MonitoringQueue } from "@/components/monitoring-queue";
import { useToast } from "@/hooks/use-toast";
import { useT } from "@/i18n/LanguageProvider";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";

const VIEW_MODE_KEY = "noc.sites.viewMode";

function getSiteCause(
  site: SiteStatus,
  t: (key: string) => string,
): { label: string; technical: string | null } {
  if (site.overallStatus === "up") return { label: "", technical: null };

  if (site.overallStatus === "blocked" || site.blockedReason) {
    return { label: t("dash.causeBlocked"), technical: site.blockedReason ?? null };
  }

  if (site.dnsStatus && site.dnsStatus !== "ok" && site.dnsStatus !== "slow") {
    if (site.dnsStatus === "timeout") {
      return { label: t("dash.causeDnsTimeout"), technical: `DNS timeout: ${site.host}` };
    }
    if (site.dnsStatus.toLowerCase().includes("error")) {
      return { label: t("dash.causeDnsError"), technical: `DNS: ${site.dnsStatus}` };
    }
    return { label: t("dash.causeDnsFailed"), technical: `DNS: ${site.dnsStatus}` };
  }

  if (site.sslStatus === "expired") return { label: t("dash.causeSslExpired"), technical: "SSL expired" };
  if (site.sslStatus === "error") return { label: t("dash.causeSslInvalid"), technical: "SSL: invalid certificate" };
  if (site.sslStatus === "expiring_soon" && site.sslDaysRemaining != null) {
    return { label: t("dash.causeSslExpiring"), technical: `${site.sslDaysRemaining}d remaining` };
  }

  if (site.httpStatus) {
    if (site.httpStatus >= 500) return { label: t("dash.causeHttp5xx"), technical: `HTTP ${site.httpStatus}` };
    if (site.httpStatus >= 400) return { label: t("dash.causeHttp4xx"), technical: `HTTP ${site.httpStatus}` };
  }

  if (site.overallStatus === "slow" || (site.responseTimeMs != null && site.responseTimeMs > 3000)) {
    return { label: t("dash.causeHigh"), technical: site.responseTimeMs ? `${site.responseTimeMs}ms` : null };
  }

  if (site.overallStatus === "not_stable") {
    return { label: t("dash.causeUnstable"), technical: null };
  }

  if (site.overallStatus === "degraded") {
    const tech = [
      site.httpStatus ? `HTTP ${site.httpStatus}` : null,
      site.dnsStatus && site.dnsStatus !== "ok" ? `DNS: ${site.dnsStatus}` : null,
    ].filter(Boolean).join("; ");
    return { label: t("dash.causeFetchFailed"), technical: tech || null };
  }

  return { label: t("dash.causeUnknown"), technical: null };
}

const statusOrder: Record<OverallStatus, number> = {
  down: 0,
  blocked: 1,
  not_stable: 2,
  degraded: 3,
  slow: 4,
  unknown: 5,
  up: 6,
};

// Per-status card color classes for grid view — matches StatusBadge colors.
const GRID_STATUS_COLORS: Record<OverallStatus, string> = {
  up: "border-green-500/50 bg-green-500/10 dark:bg-green-500/15",
  slow: "border-yellow-500/50 bg-yellow-500/10 dark:bg-yellow-500/15",
  down: "border-red-500/50 bg-red-500/10 dark:bg-red-500/15",
  degraded: "border-orange-500/50 bg-orange-500/10 dark:bg-orange-500/15",
  blocked: "border-slate-500/40 bg-slate-500/10 dark:bg-slate-500/15",
  not_stable: "border-purple-500/50 bg-purple-500/10 dark:bg-purple-500/15",
  unknown: "border-gray-400/40 bg-gray-400/10 dark:bg-gray-500/15",
};

const GRID_STATUS_DOT: Record<OverallStatus, string> = {
  up: "bg-green-500",
  slow: "bg-yellow-500",
  down: "bg-red-500",
  degraded: "bg-orange-500",
  blocked: "bg-slate-500",
  not_stable: "bg-purple-500",
  unknown: "bg-gray-400",
};

function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : `{${k}}`,
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {children}
      </h3>
      <div className="flex-1 h-px bg-border" />
    </div>
  );
}


export default function Dashboard() {
  const [, setLocation] = useLocation();
  const { t } = useT();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmBulkClearChecks, setConfirmBulkClearChecks] = useState(false);
  const [pendingSingleDelete, setPendingSingleDelete] = useState<{ id: number; name: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportRange, setReportRange] = useState("24");
  const [reportText, setReportText] = useState("");

  const { data: appSettings } = useGetAppSettings({
    query: { queryKey: getGetAppSettingsQueryKey(), staleTime: 30000, refetchOnWindowFocus: false },
  });

  // View mode — grid or list.
  // Priority: 1) existing localStorage value  2) appSettings.defaultDashboardView  3) "list"
  const hasStoredViewMode = (() => {
    try { return !!window.localStorage.getItem(VIEW_MODE_KEY); } catch { return false; }
  })();
  const [viewMode, setViewMode] = useState<"list" | "grid">(() => {
    try {
      const stored = window.localStorage.getItem(VIEW_MODE_KEY);
      if (stored === "grid" || stored === "list") return stored;
    } catch { /* ignore */ }
    return "list";
  });
  const appliedDefaultViewRef = useRef(hasStoredViewMode); // skip effect if localStorage already had a value
  useEffect(() => {
    if (appliedDefaultViewRef.current) return;
    if (!appSettings?.defaultDashboardView) return;
    const def = appSettings.defaultDashboardView;
    if (def === "grid" || def === "list") {
      setViewMode(def);
    }
    appliedDefaultViewRef.current = true;
  }, [appSettings]);
  useEffect(() => {
    try { window.localStorage.setItem(VIEW_MODE_KEY, viewMode); } catch { /* ignore */ }
  }, [viewMode]);

  const runSiteCheckFromCtx = useRunSiteCheck();
  const addToQueueMutation = useAddSiteToMonitoringQueue();
  const bulkAddToQueueMutation = useBulkAddSitesToMonitoringQueue();
  const [sitePauseLoading, setSitePauseLoading] = useState<Record<number, boolean>>({});

  async function handleSitePause(siteId: number) {
    setSitePauseLoading((prev) => ({ ...prev, [siteId]: true }));
    try {
      const res = await fetch(`/api/sites/${siteId}/pause`, { method: "PATCH", credentials: "include" });
      if (res.ok) {
        toast({ title: t("dash.sitePauseSuccess") });
        queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
      } else {
        toast({ title: t("dash.sitePauseError"), variant: "destructive" });
      }
    } catch {
      toast({ title: t("dash.sitePauseError"), variant: "destructive" });
    } finally {
      setSitePauseLoading((prev) => ({ ...prev, [siteId]: false }));
    }
  }

  async function handleSiteResume(siteId: number) {
    setSitePauseLoading((prev) => ({ ...prev, [siteId]: true }));
    try {
      const res = await fetch(`/api/sites/${siteId}/resume`, { method: "PATCH", credentials: "include" });
      if (res.ok) {
        toast({ title: t("dash.siteResumeSuccess") });
        queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
      } else {
        toast({ title: t("dash.siteResumeError"), variant: "destructive" });
      }
    } catch {
      toast({ title: t("dash.siteResumeError"), variant: "destructive" });
    } finally {
      setSitePauseLoading((prev) => ({ ...prev, [siteId]: false }));
    }
  }

  function handleAddToQueue(siteId: number, siteName: string) {
    addToQueueMutation.mutate(
      { data: { siteId } },
      {
        onSuccess: (result) => {
          if (result.added) {
            toast({ title: t("queue.addedToQueue") || `${siteName} added to queue` });
          } else {
            toast({ title: t("queue.alreadyInQueue") || `${siteName} is already in queue`, variant: "destructive" });
          }
        },
        onError: (err: unknown) => {
          const body = (err as { response?: { data?: { error?: string } } })?.response?.data;
          if (body?.error === "monitoring_paused") {
            toast({ title: t("queue.pausedCannotAdd") || "Monitoring is paused", variant: "destructive" });
          } else {
            toast({ title: t("common.tryAgain") || "Error", variant: "destructive" });
          }
        },
      },
    );
  }

  function handleBulkAddToQueue() {
    const ids = Array.from(selected);
    bulkAddToQueueMutation.mutate(
      { data: { siteIds: ids } },
      {
        onSuccess: (result) => {
          toast({
            title: result.addedCount > 0
              ? (t("queue.bulkAdded") || `${result.addedCount} sites added to queue`)
                  .replace("{added}", String(result.addedCount))
                  .replace("{skipped}", String(result.skippedCount))
              : (t("queue.bulkAllSkipped") || "All sites already in queue"),
          });
        },
        onError: (err: unknown) => {
          const body = (err as { response?: { data?: { error?: string } } })?.response?.data;
          if (body?.error === "monitoring_paused") {
            toast({ title: t("queue.pausedCannotAdd") || "Monitoring is paused", variant: "destructive" });
          } else {
            toast({ title: t("common.tryAgain") || "Error", variant: "destructive" });
          }
        },
      },
    );
  }

  const { data: summary, isLoading: isLoadingSummary } = useGetDashboardSummary({
    query: {
      queryKey: getGetDashboardSummaryQueryKey(),
      refetchInterval: 10000,
      staleTime: 5000,
      refetchOnWindowFocus: false,
    },
  });

  const { data: sites, isLoading: isLoadingSites } = useListSites({
    query: {
      queryKey: getListSitesQueryKey(),
      refetchInterval: 10000,
      staleTime: 5000,
      refetchOnWindowFocus: false,
    },
  });

  const runCheckAll = useRunCheckAllSites();
  const bulkDelete = useBulkDeleteSites();
  const bulkClearChecks = useBulkClearSiteChecks();
  const deleteSite = useDeleteSite();
  const pauseMonitor = usePauseMonitoring();
  const resumeMonitor = useResumeMonitoring();

  // Dashboard-level keyboard shortcuts
  useKeyboardShortcuts([
    {
      key: "g",
      handler: () => setViewMode("grid"),
    },
    {
      key: "l",
      handler: () => setViewMode("list"),
    },
    {
      key: "r",
      handler: () => {
        queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
      },
    },
    {
      key: "p",
      handler: () => {
        const action = monitorStatus?.paused ? resumeMonitor : pauseMonitor;
        action.mutate(undefined as any);
      },
    },
  ]);

  const { data: monitorStatus } = useGetMonitorStatus({
    query: { queryKey: getGetMonitorStatusQueryKey(), refetchInterval: 5000 },
  });

  // Live engine state — current target, last sweep timing. Polled faster than
  // the headline status so the operator can watch each step land.
  const { data: liveState } = useGetMonitorLiveState({
    query: {
      queryKey: getGetMonitorLiveStateQueryKey(),
      refetchInterval: 2000,
      staleTime: 1500,
    },
  });

  const sortedSites = useMemo(() => {
    if (!sites) return [];
    return [...sites].sort((a, b) => {
      const diff = statusOrder[a.overallStatus] - statusOrder[b.overallStatus];
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }, [sites]);

  // SSL health overview — derived from live site list so it always shows the
  // last known data even when monitoring is paused or stopped.
  const sslStats = useMemo(() => {
    if (!sortedSites.length) return null;
    const httpsSites = sortedSites.filter((s) => s.url?.startsWith("https://") || s.host);
    let valid = 0, expiring = 0, expired = 0, invalid = 0, noData = 0;
    for (const s of sortedSites) {
      if (!s.sslStatus) { noData++; continue; }
      switch (s.sslStatus) {
        case "valid": valid++; break;
        case "expiring_soon": expiring++; break;
        case "expired": expired++; break;
        default: invalid++; break;
      }
    }
    return { valid, expiring, expired, invalid, noData, total: httpsSites.length };
  }, [sortedSites]);

  const statusDistribution = useMemo(() => {
    if (!sortedSites.length) return [];
    const counts: Record<string, number> = {};
    for (const site of sortedSites) {
      counts[site.overallStatus] = (counts[site.overallStatus] ?? 0) + 1;
    }
    const colorMap: Record<string, string> = {
      up: "hsl(160, 84%, 39%)",
      slow: "hsl(38, 92%, 50%)",
      down: "hsl(0, 84%, 60%)",
      degraded: "hsl(25, 95%, 53%)",
      blocked: "hsl(215, 16%, 47%)",
      not_stable: "hsl(43, 96%, 56%)",
      unknown: "hsl(215, 16%, 35%)",
    };
    const labelKey: Record<string, string> = {
      up: "status.up",
      slow: "status.slow",
      down: "status.down",
      degraded: "status.degraded",
      blocked: "status.blocked",
      not_stable: "status.notStable",
      unknown: "status.unknown",
    };
    const order = ["up", "slow", "degraded", "not_stable", "blocked", "down", "unknown"];
    return Object.entries(counts)
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([status, value]) => ({
        status,
        name: t(labelKey[status] ?? "status.unknown"),
        value,
        color: colorMap[status] ?? "hsl(215, 16%, 47%)",
      }));
  }, [sortedSites, t]);

  const allSelected = sortedSites.length > 0 && selected.size === sortedSites.length;
  const someSelected = selected.size > 0 && !allSelected;

  function toggleAll(next: boolean) {
    if (next) setSelected(new Set(sortedSites.map((s) => s.id)));
    else setSelected(new Set());
  }
  function toggleOne(id: number, next: boolean) {
    setSelected((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(id);
      else copy.delete(id);
      return copy;
    });
  }

  function invalidateSiteQueries() {
    queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
  }

  function handleGenerateReport() {
    const hours = parseInt(reportRange, 10);
    const label =
      hours === 1 ? "Last 1 hour" :
      hours === 6 ? "Last 6 hours" :
      hours === 12 ? "Last 12 hours" :
      hours === 168 ? "Last 7 days" : "Last 24 hours";

    const total = sortedSites.length;
    const upCount = sortedSites.filter((s) => s.overallStatus === "up").length;
    const downCount = sortedSites.filter((s) => s.overallStatus === "down").length;
    const degradedCount = sortedSites.filter((s) => s.overallStatus === "degraded").length;
    const slowCount = sortedSites.filter((s) => s.overallStatus === "slow").length;
    const blockedCount = sortedSites.filter((s) => s.overallStatus === "blocked").length;
    const downSites = sortedSites.filter((s) => s.overallStatus === "down").map((s) => `  - ${s.name} (${s.host})`);
    const degradedSites = sortedSites.filter((s) => ["degraded","slow","blocked"].includes(s.overallStatus)).map((s) => `  - ${s.name} → ${s.overallStatus}`);
    const sslExpiring = summary?.sslExpiringSoon?.map((s) => `  - ${s.name} (${s.daysRemaining} days left)`) ?? [];
    const openIncidents = summary?.openIncidents ?? 0;
    const avgResponse = Math.round(summary?.avgResponseTimeMs ?? 0);

    const worstResponseSites = [...sortedSites]
      .filter((s) => s.responseTimeMs)
      .sort((a, b) => (b.responseTimeMs ?? 0) - (a.responseTimeMs ?? 0))
      .slice(0, 5)
      .map((s) => `  - ${s.name}: ${Math.round(s.responseTimeMs ?? 0)}ms`);

    const now = new Date();
    const lines = [
      `NOC Monitor — Site Status Report`,
      `Generated: ${now.toISOString()}`,
      `Time Range: ${label}`,
      ``,
      `── Summary ───────────────────────────────────`,
      `Total Sites:       ${total}`,
      `Up:                ${upCount}`,
      `Down:              ${downCount}`,
      `Degraded:          ${degradedCount}`,
      `Slow:              ${slowCount}`,
      `Blocked:           ${blockedCount}`,
      `Open Incidents:    ${openIncidents}`,
      `Avg Response Time: ${avgResponse}ms`,
      ``,
    ];

    if (downSites.length > 0) {
      lines.push(`── Sites Currently Down ──────────────────────`, ...downSites, ``);
    }
    if (degradedSites.length > 0) {
      lines.push(`── Sites Degraded / Slow / Blocked ──────────`, ...degradedSites, ``);
    }
    if (sslExpiring.length > 0) {
      lines.push(`── SSL Expiring Soon ─────────────────────────`, ...sslExpiring, ``);
    }
    if (worstResponseSites.length > 0) {
      lines.push(`── Worst Response Times ──────────────────────`, ...worstResponseSites, ``);
    }

    const healthScore = total > 0 ? Math.round((upCount / total) * 100) : 100;
    lines.push(`── Assessment ────────────────────────────────`);
    if (downCount === 0 && degradedCount === 0 && slowCount === 0) {
      lines.push(`All monitored sites are operating normally.`);
    } else {
      lines.push(`Health Score: ${healthScore}% (${upCount}/${total} sites up)`);
      if (downCount > 0) lines.push(`⚠ ${downCount} site(s) are unreachable — immediate attention required.`);
      if (degradedCount > 0) lines.push(`⚠ ${degradedCount} site(s) are degraded — investigation recommended.`);
      if (openIncidents > 0) lines.push(`⚠ ${openIncidents} open incident(s) require resolution.`);
    }

    setReportText(lines.join("\n"));
    setReportOpen(true);
  }

  async function handleToggleMonitoring() {
    const action = monitorStatus?.paused ? resumeMonitor : pauseMonitor;
    await action.mutateAsync(undefined as any, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMonitorStatusQueryKey() });
      },
    });
  }

  async function handleRunCheckAll() {
    if (monitorStatus?.paused) {
      toast({
        title: t("dash.runCheckAllPausedToast"),
        description: t("dash.runCheckAllPausedToastDesc"),
        variant: "destructive",
      });
      return;
    }
    try {
      const result = await runCheckAll.mutateAsync();
      toast({
        title: t("dash.runCheckAllSuccess"),
        description: fmt(t("dash.runCheckAllSuccessDesc"), { count: result.siteCount }),
      });
    } catch (err) {
      // Backend returns 409 + { error: "monitoring_stopped", message } when paused.
      const anyErr = err as { status?: number; response?: { status?: number; data?: unknown }; message?: string };
      const status = anyErr?.status ?? anyErr?.response?.status;
      const data = anyErr?.response?.data as { error?: string } | undefined;
      if (status === 409 && data?.error === "monitoring_stopped") {
        toast({
          title: t("dash.runCheckAllPausedToast"),
          description: t("dash.runCheckAllPausedToastDesc"),
          variant: "destructive",
        });
        // Make sure the UI reflects the paused state immediately.
        queryClient.invalidateQueries({ queryKey: getGetMonitorStatusQueryKey() });
        return;
      }
      toast({
        title: t("dash.runCheckAllError"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  }

  async function handleBulkDeleteConfirmed() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    try {
      const result = await bulkDelete.mutateAsync({ data: { ids } });
      toast({
        title: t("dash.bulkDeleteSuccess"),
        description: fmt(t("dash.bulkDeleteSuccessDesc"), { count: result.deleted }),
      });
      setSelected(new Set());
      invalidateSiteQueries();
    } catch (err) {
      toast({
        title: t("dash.bulkDeleteError"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setConfirmBulkDelete(false);
    }
  }

  async function handleBulkClearChecksConfirmed() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    try {
      const result = await bulkClearChecks.mutateAsync({ data: { ids } });
      toast({
        title: t("dash.clearChecksSuccess"),
        description: fmt(t("dash.clearChecksSuccessDesc"), {
          count: result.deleted ?? 0,
        }),
      });
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
    } catch (err) {
      toast({
        title: t("dash.bulkDeleteError"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setConfirmBulkClearChecks(false);
    }
  }

  async function handleSingleDeleteConfirmed() {
    if (!pendingSingleDelete) return;
    const { id } = pendingSingleDelete;
    try {
      await deleteSite.mutateAsync({ id });
      toast({ title: t("dash.rowDeleteSuccess") });
      setSelected((prev) => {
        const copy = new Set(prev);
        copy.delete(id);
        return copy;
      });
      invalidateSiteQueries();
    } catch (err) {
      toast({
        title: t("dash.rowDeleteError"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setPendingSingleDelete(null);
    }
  }

  const openIncidents = summary?.openIncidents ?? 0;

  return (
    <div className="flex-1 space-y-6 p-8 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-bold tracking-tight">{t("dash.overview")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* Monitoring status badge */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-muted/40">
            <span
              className={cn(
                "h-2 w-2 rounded-full flex-shrink-0",
                monitorStatus?.running
                  ? "bg-green-500 animate-pulse"
                  : "bg-amber-400",
              )}
            />
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              {monitorStatus?.running ? t("dash.monitorRunning") : t("dash.monitorPaused")}
            </span>
          </div>

          {/* Live target — what the engine is checking right now */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-primary/30 bg-primary/5">
            <span
              className={cn(
                "h-2 w-2 rounded-full flex-shrink-0",
                liveState?.currentSiteName
                  ? "bg-primary animate-pulse"
                  : "bg-muted-foreground/40",
              )}
            />
            <span className="text-xs font-medium whitespace-nowrap" dir="ltr">
              {liveState?.currentSiteName ? (
                <>
                  <span className="text-muted-foreground">{t("dash.liveTargetChecking")}: </span>
                  <span className="text-primary font-semibold">{liveState.currentSiteName}</span>
                  {liveState.currentStep && (
                    <span className="text-muted-foreground"> · {liveState.currentStep}</span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">
                  {t("dash.liveTargetIdle")}
                  {liveState?.lastSweepDurationMs != null && (
                    <>
                      {" · "}
                      {fmt(t("dash.lastSweepDuration"), { ms: liveState.lastSweepDurationMs })}
                      {liveState?.lastSweepSiteCount != null && (
                        <>
                          {" / "}
                          {fmt(t("dash.lastSweepSites"), { count: liveState.lastSweepSiteCount })}
                        </>
                      )}
                    </>
                  )}
                </span>
              )}
            </span>
          </div>

          {/* Pause / Resume button */}
          <Button
            size="sm"
            variant={monitorStatus?.paused ? "default" : "outline"}
            onClick={handleToggleMonitoring}
            disabled={pauseMonitor.isPending || resumeMonitor.isPending}
          >
            {monitorStatus?.paused ? (
              <><Play className="h-4 w-4 mr-2" />{resumeMonitor.isPending ? t("dash.resuming") : t("dash.resumeMonitoring")}</>
            ) : (
              <><Pause className="h-4 w-4 mr-2" />{pauseMonitor.isPending ? t("dash.pausing") : t("dash.pauseMonitoring")}</>
            )}
          </Button>

          {openIncidents > 0 && (
            <Link href="/incidents?status=open">
              <Button variant="outline" size="sm" className="border-destructive/50 text-destructive hover:bg-destructive/10" title={t("dash.openIncidentsView")}>
                <AlertTriangle className="h-4 w-4 mr-2" />
                {fmt(t("dash.openIncidentsBadge"), { count: openIncidents })}
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </Link>
          )}
        </div>
      </div>

      <SectionHeading>{t("dash.sectionOverview")}</SectionHeading>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("dash.totalSites")}</CardTitle>
            <Globe className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoadingSummary ? <Skeleton className="h-8 w-16" /> : summary?.totalSites ?? 0}</div>
            <div className="text-xs text-muted-foreground mt-1 flex gap-2">
              <span className="text-success">{summary?.upCount ?? 0} {t("dash.up")}</span>
              <span className="text-destructive">{summary?.downCount ?? 0} {t("dash.down")}</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("dash.avgUptime24h")}</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoadingSummary ? <Skeleton className="h-8 w-24" /> : `${summary?.avgUptime24h?.toFixed(2) ?? "0.00"}%`}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("dash.avgResponse")}</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoadingSummary ? <Skeleton className="h-8 w-20" /> : `${Math.round(summary?.avgResponseTimeMs ?? 0)}ms`}</div>
          </CardContent>
        </Card>
        <Link href={openIncidents > 0 ? "/incidents?status=open" : "/incidents"} className="block">
          <Card className={openIncidents > 0 ? "border-destructive/50 bg-destructive/5 hover:bg-destructive/10 cursor-pointer transition-colors" : "hover:bg-muted/30 cursor-pointer transition-colors"}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{t("dash.openIncidents")}</CardTitle>
              <AlertTriangle className={openIncidents > 0 ? "h-4 w-4 text-destructive" : "h-4 w-4 text-muted-foreground"} />
            </CardHeader>
            <CardContent>
              <div className={openIncidents > 0 ? "text-2xl font-bold text-destructive" : "text-2xl font-bold"}>
                {isLoadingSummary ? <Skeleton className="h-8 w-16" /> : openIncidents}
              </div>
              {summary?.criticalIncidents ? (
                <p className="text-xs text-destructive mt-1">{summary.criticalIncidents} {t("dash.criticalSuffix")}</p>
              ) : null}
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* SSL Health Overview — always visible as long as we have sites with SSL data */}
      {sslStats && (
        <Card className={cn(
          (sslStats.expired > 0 || sslStats.invalid > 0)
            ? "border-destructive/50 bg-destructive/5"
            : sslStats.expiring > 0
              ? "border-warning/50 bg-warning/5"
              : "border-success/30 bg-success/5",
        )}>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              {(sslStats.expired > 0 || sslStats.invalid > 0) ? (
                <ShieldX className="w-4 h-4 text-destructive" />
              ) : sslStats.expiring > 0 ? (
                <ShieldAlert className="w-4 h-4 text-warning" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-success" />
              )}
              {t("dash.sslOverview")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4 mb-3">
              {sslStats.valid > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-green-500" />
                  <span className="text-sm font-medium text-success">{sslStats.valid}</span>
                  <span className="text-xs text-muted-foreground">{t("dash.sslValid")}</span>
                </div>
              )}
              {sslStats.expiring > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-yellow-500" />
                  <span className="text-sm font-medium text-warning">{sslStats.expiring}</span>
                  <span className="text-xs text-muted-foreground">{t("dash.sslExpiringBadge")}</span>
                </div>
              )}
              {sslStats.expired > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  <span className="text-sm font-medium text-destructive">{sslStats.expired}</span>
                  <span className="text-xs text-muted-foreground">{t("dash.sslExpiredBadge")}</span>
                </div>
              )}
              {sslStats.invalid > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-orange-500" />
                  <span className="text-sm font-medium text-orange-600 dark:text-orange-400">{sslStats.invalid}</span>
                  <span className="text-xs text-muted-foreground">{t("dash.sslInvalidBadge")}</span>
                </div>
              )}
              {sslStats.valid > 0 && sslStats.expiring === 0 && sslStats.expired === 0 && sslStats.invalid === 0 && (
                <p className="text-xs text-success">{t("dash.sslAllHealthy")}</p>
              )}
            </div>

            {/* Expiring / expired details */}
            {summary?.sslExpiringSoon && summary.sslExpiringSoon.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 mt-2 pt-3 border-t border-border/50">
                {summary.sslExpiringSoon.map((ssl) => (
                  <Link key={ssl.siteId} href={`/sites/${ssl.siteId}`}>
                    <div className="flex items-center justify-between p-2 rounded border bg-background hover:bg-muted/50 cursor-pointer transition-colors">
                      <div className="truncate pr-2">
                        <div className="text-sm font-medium truncate">{ssl.name}</div>
                        <div className="text-xs text-muted-foreground truncate">{ssl.host}</div>
                      </div>
                      <Badge variant="outline" className={ssl.daysRemaining < 7 ? "text-destructive border-destructive" : "text-warning border-warning"}>
                        {ssl.daysRemaining} {t("dash.daysSuffix")}
                      </Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <SectionHeading>{t("dash.sectionSites")}</SectionHeading>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2">
          <div>
            <CardTitle>{t("dash.monitoredSites")}</CardTitle>
            <CardDescription>{t("dash.monitoredSitesDesc")}</CardDescription>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* View mode toggle */}
            <div className="flex rounded-md border border-border overflow-hidden">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 rounded-none",
                  viewMode === "list" && "bg-muted",
                )}
                onClick={() => setViewMode("list")}
                title={t("dash.viewList")}
              >
                <List className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 rounded-none border-l border-border",
                  viewMode === "grid" && "bg-muted",
                )}
                onClick={() => setViewMode("grid")}
                title={t("dash.viewGrid")}
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>
            </div>

            {selected.size > 0 && (
              <>
                <span className="text-sm text-muted-foreground">
                  {fmt(t("dash.selected"), { count: selected.size })}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmBulkClearChecks(true)}
                  disabled={bulkClearChecks.isPending}
                >
                  <Trash2 className="h-4 w-4 mr-2 text-muted-foreground" />
                  {t("dashboard.clearChecks")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleBulkAddToQueue}
                  disabled={bulkAddToQueueMutation.isPending || Boolean(monitorStatus?.paused)}
                  title={monitorStatus?.paused ? (t("queue.pausedCannotAdd") || "Monitoring paused") : undefined}
                >
                  <ListPlus className="h-4 w-4 mr-2 text-primary" />
                  {t("queue.addSelectedToQueue") || "Add to queue"}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setConfirmBulkDelete(true)}
                  disabled={bulkDelete.isPending}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {bulkDelete.isPending ? t("dash.bulkDeleting") : t("dash.bulkDelete")}
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleGenerateReport}
              disabled={!sites || sites.length === 0}
            >
              <FileText className="h-4 w-4 mr-2" />
              {t("dash.generateReport") || "Generate report"}
            </Button>
            <Button
              size="sm"
              onClick={handleRunCheckAll}
              disabled={
                runCheckAll.isPending ||
                !sites ||
                sites.length === 0 ||
                Boolean(monitorStatus?.paused)
              }
              title={monitorStatus?.paused ? t("dash.runCheckAllPaused") : undefined}
            >
              <PlayCircle className="h-4 w-4 mr-2" />
              {runCheckAll.isPending ? t("dash.runCheckAllRunning") : (t("dash.manualRunCheckAll") || "Manually run check on all sites")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoadingSites ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : sortedSites.length > 0 && viewMode === "grid" ? (
            /* ── Grid View ─────────────────────────────────── */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
              {sortedSites.map((site) => {
                const cause = getSiteCause(site, t);
                return (
                  <ContextMenu key={site.id}>
                    <ContextMenuTrigger>
                      <div
                        onClick={() => setLocation(`/sites/${site.id}`)}
                        className={cn(
                          "rounded-xl border-2 p-3 cursor-pointer transition-all duration-150",
                          "hover:scale-[1.03] hover:shadow-md active:scale-[0.98]",
                          GRID_STATUS_COLORS[site.overallStatus],
                        )}
                      >
                        <div className="flex items-center gap-1.5 mb-2">
                          <span
                            className={cn(
                              "h-2 w-2 rounded-full flex-shrink-0",
                              GRID_STATUS_DOT[site.overallStatus],
                              site.overallStatus === "up" && "animate-pulse",
                            )}
                          />
                          <StatusBadge status={site.overallStatus} />
                        </div>
                        <div className="text-sm font-semibold truncate leading-tight" title={site.name}>
                          {site.name}
                        </div>
                        <div className="text-xs text-muted-foreground truncate mt-0.5" dir="ltr" title={site.host}>
                          {site.host}
                        </div>
                        {site.responseTimeMs != null && (
                          <div className="text-xs font-mono text-muted-foreground mt-1.5" dir="ltr">
                            {site.responseTimeMs}ms
                          </div>
                        )}
                        {cause.label && (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="text-xs text-orange-600 dark:text-orange-400 truncate mt-1 cursor-default">
                                  {cause.label}
                                </div>
                              </TooltipTrigger>
                              {cause.technical && (
                                <TooltipContent side="bottom" className="font-mono text-xs">
                                  {cause.technical}
                                </TooltipContent>
                              )}
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-52">
                      <ContextMenuItem onClick={() => setLocation(`/sites/${site.id}`)}>
                        {t("ctx.site.openDetail") || "Open detail"}
                      </ContextMenuItem>
                      <ContextMenuItem onClick={() => window.open(site.url ?? `https://${site.host}`, "_blank")}>
                        {t("ctx.site.openUrl") || "Open in new tab"}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onClick={() => {
                          navigator.clipboard.writeText(site.url ?? `https://${site.host}`);
                          toast({ title: t("ctx.site.urlCopied") || "URL copied" });
                        }}
                      >
                        {t("ctx.site.copyUrl") || "Copy URL"}
                      </ContextMenuItem>
                      <ContextMenuItem
                        onClick={() => {
                          navigator.clipboard.writeText(site.host);
                          toast({ title: t("ctx.site.domainCopied") || "Domain copied" });
                        }}
                      >
                        {t("ctx.site.copyDomain") || "Copy domain"}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onClick={() =>
                          runSiteCheckFromCtx.mutate(
                            { id: site.id },
                            { onSuccess: () => toast({ title: t("ctx.site.checkQueued") || "Check queued" }) },
                          )
                        }
                      >
                        {t("ctx.site.runCheck") || "Run check now"}
                      </ContextMenuItem>
                      <ContextMenuItem
                        onClick={() => handleAddToQueue(site.id, site.name)}
                        disabled={Boolean(monitorStatus?.paused)}
                      >
                        <ListPlus className="h-4 w-4 mr-2 text-primary" />
                        {t("ctx.site.addToQueue") || "Add to monitoring queue"}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      {(site as any).monitoringPaused ? (
                        <ContextMenuItem onClick={() => handleSiteResume(site.id)}>
                          <Play className="h-4 w-4 mr-2 text-green-500" />
                          {t("ctx.site.resumeMonitoring")}
                        </ContextMenuItem>
                      ) : (
                        <ContextMenuItem onClick={() => handleSitePause(site.id)}>
                          <Pause className="h-4 w-4 mr-2 text-amber-500" />
                          {t("ctx.site.pauseMonitoring")}
                        </ContextMenuItem>
                      )}
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setPendingSingleDelete({ id: site.id, name: site.name })}
                      >
                        {t("dash.rowDelete") || "Delete site"}
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </div>
          ) : sortedSites.length > 0 ? (
            /* ── List / Table View ─────────────────────────── */
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allSelected ? true : someSelected ? "indeterminate" : false}
                      onCheckedChange={(v) => toggleAll(v === true)}
                      aria-label={t("dash.selectAll")}
                    />
                  </TableHead>
                  <TableHead>{t("table.site")}</TableHead>
                  <TableHead>{t("table.status")}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t("table.cause") || "Cause"}</TableHead>
                  <TableHead className="hidden md:table-cell">{t("table.host")}</TableHead>
                  <TableHead className="hidden xl:table-cell font-mono text-xs">{t("table.resolvedIp")}</TableHead>
                  <TableHead className="hidden xl:table-cell text-xs">{t("table.dnsTime")}</TableHead>
                  <TableHead className="text-right">{t("table.response")}</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">{t("table.uptime24h")}</TableHead>
                  <TableHead className="text-right hidden lg:table-cell">{t("table.lastChecked")}</TableHead>
                  <TableHead className="w-10 text-right">
                    <span className="sr-only">{t("dash.rowActions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedSites.map((site) => {
                  const cause = getSiteCause(site, t);
                  return (
                    <ContextMenu key={site.id}>
                      <ContextMenuTrigger asChild>
                        <TableRow
                          className="cursor-pointer hover:bg-muted/50 transition-colors"
                          onClick={() => setLocation(`/sites/${site.id}`)}
                        >
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={selected.has(site.id)}
                              onCheckedChange={(v) => toggleOne(site.id, v === true)}
                              aria-label={`Select ${site.name}`}
                            />
                          </TableCell>
                          <TableCell className="font-medium">{site.name}</TableCell>
                          <TableCell><StatusBadge status={site.overallStatus} /></TableCell>
                          <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">
                            {cause.label ? (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="text-orange-600 dark:text-orange-400 cursor-default">
                                      {cause.label}
                                    </span>
                                  </TooltipTrigger>
                                  {cause.technical && (
                                    <TooltipContent className="font-mono text-xs">
                                      {cause.technical}
                                    </TooltipContent>
                                  )}
                                </Tooltip>
                              </TooltipProvider>
                            ) : "—"}
                          </TableCell>
                          <TableCell className="text-muted-foreground hidden md:table-cell">{site.host}</TableCell>
                          <TableCell className="hidden xl:table-cell font-mono text-xs text-muted-foreground" dir="ltr">
                            {site.resolvedIp ? site.resolvedIp.split(",")[0] : "—"}
                          </TableCell>
                          <TableCell className="hidden xl:table-cell text-xs text-muted-foreground" dir="ltr">
                            {site.dnsResolveMs != null ? `${site.dnsResolveMs}ms` : "—"}
                          </TableCell>
                          <TableCell className="text-right" dir="ltr">{site.responseTimeMs ? `${site.responseTimeMs}ms` : "—"}</TableCell>
                          <TableCell className="text-right hidden sm:table-cell" dir="ltr">{site.uptime24h.toFixed(2)}%</TableCell>
                          <TableCell className="text-right text-muted-foreground hidden lg:table-cell">
                            {site.lastCheckedAt ? formatDistanceToNow(new Date(site.lastCheckedAt), { addSuffix: true }) : t("common.never")}
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8">
                                  <MoreHorizontal className="h-4 w-4" />
                                  <span className="sr-only">{t("dash.rowActions")}</span>
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {(site as any).monitoringPaused ? (
                                  <DropdownMenuItem
                                    onSelect={() => handleSiteResume(site.id)}
                                    disabled={sitePauseLoading[site.id]}
                                  >
                                    <Play className="h-4 w-4 mr-2 text-green-500" />
                                    {t("dash.siteResume")}
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    onSelect={() => handleSitePause(site.id)}
                                    disabled={sitePauseLoading[site.id]}
                                  >
                                    <Pause className="h-4 w-4 mr-2 text-amber-500" />
                                    {t("dash.sitePause")}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onSelect={() => setPendingSingleDelete({ id: site.id, name: site.name })}
                                >
                                  <Trash2 className="h-4 w-4 mr-2" />
                                  {t("dash.rowDelete")}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-52">
                        <ContextMenuItem onClick={() => setLocation(`/sites/${site.id}`)}>
                          {t("ctx.site.openDetail") || "Open detail"}
                        </ContextMenuItem>
                        <ContextMenuItem onClick={() => window.open(site.url ?? `https://${site.host}`, "_blank")}>
                          {t("ctx.site.openUrl") || "Open in new tab"}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          onClick={() => {
                            navigator.clipboard.writeText(site.url ?? `https://${site.host}`);
                            toast({ title: t("ctx.site.urlCopied") || "URL copied" });
                          }}
                        >
                          {t("ctx.site.copyUrl") || "Copy URL"}
                        </ContextMenuItem>
                        <ContextMenuItem
                          onClick={() => {
                            navigator.clipboard.writeText(site.host);
                            toast({ title: t("ctx.site.domainCopied") || "Domain copied" });
                          }}
                        >
                          {t("ctx.site.copyDomain") || "Copy domain"}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          onClick={() =>
                            runSiteCheckFromCtx.mutate(
                              { id: site.id },
                              { onSuccess: () => toast({ title: t("ctx.site.checkQueued") || "Check queued" }) },
                            )
                          }
                        >
                          {t("ctx.site.runCheck") || "Run check now"}
                        </ContextMenuItem>
                        <ContextMenuItem
                          onClick={() => handleAddToQueue(site.id, site.name)}
                          disabled={Boolean(monitorStatus?.paused)}
                        >
                          <ListPlus className="h-4 w-4 mr-2 text-primary" />
                          {t("ctx.site.addToQueue") || "Add to monitoring queue"}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        {(site as any).monitoringPaused ? (
                          <ContextMenuItem onClick={() => handleSiteResume(site.id)}>
                            <Play className="h-4 w-4 mr-2 text-green-500" />
                            {t("ctx.site.resumeMonitoring")}
                          </ContextMenuItem>
                        ) : (
                          <ContextMenuItem onClick={() => handleSitePause(site.id)}>
                            <Pause className="h-4 w-4 mr-2 text-amber-500" />
                            {t("ctx.site.pauseMonitoring")}
                          </ContextMenuItem>
                        )}
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setPendingSingleDelete({ id: site.id, name: site.name })}
                        >
                          {t("dash.rowDelete") || "Delete site"}
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-12">
              <Globe className="mx-auto h-12 w-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-semibold">{t("dash.noSites")}</h3>
              <p className="text-muted-foreground mb-4">{t("dash.noSitesHint")}</p>
              <Link href="/add-site">
                <Button>{t("nav.addSite")}</Button>
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Monitoring Queue ────────── */}
      <SectionHeading>{t("queue.title")}</SectionHeading>

      <MonitoringQueue />

      <AlertDialog open={confirmBulkClearChecks} onOpenChange={setConfirmBulkClearChecks}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("dashboard.clearChecksConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("dashboard.clearChecksConfirmDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkClearChecksConfirmed}>
              {t("dashboard.clearChecks")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{fmt(t("dash.bulkDeleteConfirmTitle"), { count: selected.size })}</AlertDialogTitle>
            <AlertDialogDescription>{t("dash.bulkDeleteConfirmDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDeleteConfirmed}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingSingleDelete !== null} onOpenChange={(open) => !open && setPendingSingleDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("site.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingSingleDelete?.name ? `${pendingSingleDelete.name} — ` : null}
              {t("site.deleteConfirmDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleSingleDeleteConfirmed}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Text Report Modal */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Site Status Report
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground whitespace-nowrap">
              {t("dash.reportRangeLabel") || "Time range:"}
            </span>
            <Select value={reportRange} onValueChange={(v) => { setReportRange(v); setReportText(""); }}>
              <SelectTrigger className="h-8 w-[160px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">{t("dash.last1h") || "Last 1 hour"}</SelectItem>
                <SelectItem value="6">{t("dash.last6h") || "Last 6 hours"}</SelectItem>
                <SelectItem value="12">{t("dash.last12h") || "Last 12 hours"}</SelectItem>
                <SelectItem value="24">{t("dash.last24h") || "Last 24 hours"}</SelectItem>
                <SelectItem value="168">{t("dash.last7d") || "Last 7 days"}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" onClick={handleGenerateReport}>
              {t("dash.generateReport") || "Generate report"}
            </Button>
          </div>
          <Textarea
            value={reportText}
            readOnly
            className="font-mono text-xs h-[340px] resize-none bg-muted/30"
          />
          <DialogFooter className="gap-2 flex-row flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(reportText);
                toast({ title: "Copied to clipboard" });
              }}
            >
              <ClipboardCopy className="h-4 w-4 mr-2" />
              Copy
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const blob = new Blob([reportText], { type: "text/plain" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `noc-report-${new Date().toISOString().slice(0, 10)}.txt`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <Download className="h-4 w-4 mr-2" />
              Download .txt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
