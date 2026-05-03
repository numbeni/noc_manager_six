import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";

export type NotifSeverity = "critical" | "warning" | "info";

export interface NotifPrefs {
  enabled: boolean;
  severity: NotifSeverity[];
  sound: boolean;
}

export interface IncidentNotification {
  id: number;
  siteId: number;
  siteName: string;
  incidentType: string;
  severity: string;
  status: string;
  title: string;
  startedAt: string;
  updatedAt: string;
}

interface NotificationsState {
  prefs: NotifPrefs;
  setPrefs: (prefs: NotifPrefs) => void;
  permission: NotificationPermission | "unsupported";
  requestPermission: () => Promise<void>;
  unreadCount: number;
  recentNotifications: IncidentNotification[];
  markAllRead: () => void;
  lastSeenAt: string | null;
}

const PREFS_KEY = "noc.notif.prefs";
const LAST_SEEN_KEY = "noc.notif.lastSeen";
const POLL_INTERVAL_MS = 30_000;

function readPrefs(): NotifPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<NotifPrefs>;
      return {
        enabled: p.enabled ?? false,
        severity: Array.isArray(p.severity) ? p.severity : ["critical", "warning"],
        sound: p.sound ?? false,
      };
    }
  } catch {}
  return { enabled: false, severity: ["critical", "warning"], sound: false };
}

function writePrefs(prefs: NotifPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

function readLastSeen(): string | null {
  try {
    return localStorage.getItem(LAST_SEEN_KEY);
  } catch {
    return null;
  }
}

function writeLastSeen(ts: string): void {
  try {
    localStorage.setItem(LAST_SEEN_KEY, ts);
  } catch {}
}

const NotificationsContext = createContext<NotificationsState | null>(null);

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefsState] = useState<NotifPrefs>(readPrefs);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() => {
    if (typeof Notification === "undefined") return "unsupported";
    return Notification.permission;
  });
  const [recentNotifications, setRecentNotifications] = useState<IncidentNotification[]>([]);
  const [lastSeenAt, setLastSeenAtState] = useState<string | null>(readLastSeen);
  const [unreadCount, setUnreadCount] = useState(0);
  const shownIds = useRef<Set<number>>(new Set());

  const setPrefs = useCallback((p: NotifPrefs) => {
    setPrefsState(p);
    writePrefs(p);
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    const result = await Notification.requestPermission();
    setPermission(result);
  }, []);

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    setLastSeenAtState(now);
    writeLastSeen(now);
    setUnreadCount(0);
  }, []);

  const fetchRecent = useCallback(async () => {
    try {
      const resp = await fetch("/api/notifications/recent", { credentials: "include" });
      if (!resp.ok) return;
      const data: IncidentNotification[] = await resp.json();

      setRecentNotifications(data);

      const lastSeen = readLastSeen();
      const lastSeenDate = lastSeen ? new Date(lastSeen) : null;

      let newCount = 0;
      for (const notif of data) {
        const notifDate = new Date(notif.startedAt);
        if (lastSeenDate && notifDate <= lastSeenDate) continue;
        newCount++;

        if (
          prefs.enabled &&
          permission === "granted" &&
          !shownIds.current.has(notif.id) &&
          (prefs.severity as string[]).includes(notif.severity)
        ) {
          shownIds.current.add(notif.id);
          try {
            const n = new Notification(`${notif.severity.toUpperCase()}: ${notif.siteName}`, {
              body: notif.title,
              icon: "/favicon.ico",
              tag: `incident-${notif.id}`,
            });
            n.onclick = () => {
              window.focus();
              window.location.href = `/incidents/${notif.id}`;
            };
          } catch {}
        }
      }

      setUnreadCount(newCount);
    } catch {}
  }, [prefs, permission]);

  useEffect(() => {
    fetchRecent();
    const timer = setInterval(fetchRecent, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [fetchRecent]);

  return (
    <NotificationsContext.Provider
      value={{
        prefs,
        setPrefs,
        permission,
        requestPermission,
        unreadCount,
        recentNotifications,
        markAllRead,
        lastSeenAt,
      }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsState {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
}
