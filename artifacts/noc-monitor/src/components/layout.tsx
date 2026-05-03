import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Globe,
  LayoutDashboard,
  Plus,
  ScrollText,
  TerminalSquare,
  Settings,
  Moon,
  Sun,
  Maximize,
  Minimize,
  HelpCircle,
  User,
  Users,
  LogOut,
  ChevronDown,
  ShieldCheck,
} from "lucide-react";
import { NotificationButton } from "@/components/notification-button";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/LanguageProvider";
import { LanguageToggle } from "@/components/language-toggle";
import { useTheme } from "@/theme/ThemeProvider";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { HelpModal, useAutoShowHelp } from "@/components/help-modal";
import { useAuth } from "@/contexts/auth";

interface LayoutProps {
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = "noc.sidebar.collapsed";

function readCollapsedFromStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const { t, dir } = useT();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedFromStorage);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const { showHelp, setShowHelp } = useAutoShowHelp();

  const isHelpOpen = helpOpen || showHelp;
  const handleHelpClose = () => { setHelpOpen(false); setShowHelp(false); };

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      /* ignore quota errors */
    }
  }, [collapsed]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  const handleFullscreenToggle = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  useKeyboardShortcuts([
    { key: "f", handler: handleFullscreenToggle },
    { key: "?", shift: true, handler: () => setHelpOpen(true) },
    { key: "Escape", handler: () => { setHelpOpen(false); setShowHelp(false); } },
  ]);

  const navItems = [
    { href: "/", label: t("nav.dashboard"), icon: LayoutDashboard },
    { href: "/charts-status", label: t("nav.chartsStatus"), icon: BarChart3 },
    { href: "/incidents", label: t("nav.incidents"), icon: AlertTriangle },
    { href: "/logs", label: t("nav.logs"), icon: ScrollText },
    { href: "/console", label: t("nav.console"), icon: TerminalSquare },
    { href: "/dns-performance", label: t("nav.dnsPerformance"), icon: Globe },
    { href: "/settings", label: t("nav.settings"), icon: Settings },
  ];

  if (user?.role === "admin" || user?.role === "founder") {
    navItems.push({ href: "/users", label: t("nav.users"), icon: Users });
  }
  if (user?.role === "admin" || user?.role === "founder" || user?.role === "operator") {
    navItems.push({ href: "/audit-log", label: t("nav.auditLog"), icon: ShieldCheck });
  }

  const collapseLabel = collapsed ? t("sidebar.expand") : t("sidebar.collapse");
  const ToggleIcon = (() => {
    if (dir === "rtl") return collapsed ? ChevronLeft : ChevronRight;
    return collapsed ? ChevronRight : ChevronLeft;
  })();

  const displayName = user
    ? (user.displayName || `${user.firstName} ${user.lastName}`)
    : "";

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background" dir={dir}>
      <aside
        className={cn(
          "bg-sidebar flex flex-col transition-[width] duration-200 ease-out",
          collapsed ? "w-16" : "w-64",
          dir === "rtl" ? "border-l border-border" : "border-r border-border",
        )}
      >
        {/* Logo + collapse toggle */}
        <div
          className={cn(
            "p-3 border-b border-border flex items-center gap-2 h-14",
            collapsed ? "justify-center" : "justify-between",
          )}
        >
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setCollapsed(false)}
                  aria-label={collapseLabel}
                  className="flex items-center justify-center h-8 w-8 rounded-md hover:bg-sidebar-accent/60 text-primary"
                >
                  <Activity className="h-5 w-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side={dir === "rtl" ? "left" : "right"}>
                {t("brand.title")}
              </TooltipContent>
            </Tooltip>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="h-6 w-6 text-primary flex-shrink-0" />
                <span className="font-bold tracking-tight text-sidebar-foreground truncate">
                  {t("brand.title")}
                </span>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setCollapsed(true)}
                    aria-label={collapseLabel}
                    className="flex items-center justify-center h-7 w-7 rounded-md hover:bg-sidebar-accent/60 text-muted-foreground hover:text-sidebar-foreground"
                  >
                    <ToggleIcon className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side={dir === "rtl" ? "left" : "right"}>
                  {collapseLabel}
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>

        {/* Nav */}
        <div className="flex-1 overflow-y-auto py-4">
          <nav className={cn("space-y-1", collapsed ? "px-2" : "px-2")}>
            {navItems.map((item) => {
              const isActive =
                location === item.href ||
                (item.href !== "/" && location.startsWith(item.href));
              const itemBody = (
                <div
                  className={cn(
                    "flex items-center rounded-md transition-colors cursor-pointer text-sm font-medium",
                    collapsed ? "justify-center h-9 w-9 mx-auto" : "gap-3 px-3 py-2",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                  )}
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </div>
              );

              return (
                <Link key={item.href} href={item.href}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{itemBody}</TooltipTrigger>
                      <TooltipContent side={dir === "rtl" ? "left" : "right"}>
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    itemBody
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Footer */}
        <div
          className={cn(
            "border-t border-border space-y-2",
            collapsed ? "p-2" : "p-4",
          )}
        >
          <Link href="/add-site">
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="w-full"
                    aria-label={t("nav.addSite")}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side={dir === "rtl" ? "left" : "right"}>
                  {t("nav.addSite")}
                </TooltipContent>
              </Tooltip>
            ) : (
              <Button className="w-full justify-start gap-2" variant="outline">
                <Plus className="h-4 w-4" />
                {t("nav.addSite")}
              </Button>
            )}
          </Link>
          <LanguageToggle compact={collapsed} />
        </div>
      </aside>

      <main className="flex-1 overflow-hidden bg-background flex flex-col">
        <HelpModal open={isHelpOpen} onClose={handleHelpClose} />

        {/* Top bar */}
        <div className="h-10 flex-shrink-0 border-b border-border/50 bg-background/80 backdrop-blur-sm flex items-center justify-end gap-1 px-3">
          <NotificationButton />

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label={t("help.open")}
                className="flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("help.open")} (?)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? t("layout.switchLight") : t("layout.switchDark")}
                className="flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {theme === "dark" ? t("layout.switchLight") : t("layout.switchDark")}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleFullscreenToggle}
                aria-label={isFullscreen ? t("layout.exitFullscreen") : t("layout.enterFullscreen")}
                className="flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {isFullscreen ? t("layout.exitFullscreen") : t("layout.enterFullscreen")}
            </TooltipContent>
          </Tooltip>

          {/* User menu */}
          {user && (
            <>
              <div className="w-px h-4 bg-border/60 mx-1" />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-1.5 h-7 px-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors text-xs font-medium max-w-[160px]"
                  >
                    <User className="h-3.5 w-3.5 flex-shrink-0" />
                    <span className="truncate">{displayName}</span>
                    <ChevronDown className="h-3 w-3 flex-shrink-0 opacity-60" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align={dir === "rtl" ? "start" : "end"} className="w-48">
                  <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
                    {user.email}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <Link href="/profile">
                      <DropdownMenuItem className="cursor-pointer">
                        <User className="h-4 w-4 me-2" />
                        {t("nav.profile")}
                      </DropdownMenuItem>
                    </Link>
                    {(user.role === "admin" || user.role === "founder") && (
                      <Link href="/users">
                        <DropdownMenuItem className="cursor-pointer">
                          <Users className="h-4 w-4 me-2" />
                          {t("nav.users")}
                        </DropdownMenuItem>
                      </Link>
                    )}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive cursor-pointer"
                    onClick={() => logout()}
                  >
                    <LogOut className="h-4 w-4 me-2" />
                    {t("auth.logout")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto">
          <div className="min-h-full flex flex-col">
            <div className="flex-1">{children}</div>
            <footer className="flex items-center justify-center gap-2 py-2 px-4 border-t border-border/30 bg-background/60 backdrop-blur-md">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-muted-foreground/50 flex-shrink-0"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                <path d="M2 12h20" />
              </svg>
              <span className="text-[11px] text-muted-foreground/50 select-none">
                {t("footer.poweredBy")} ©
              </span>
            </footer>
          </div>
        </div>
      </main>
    </div>
  );
}
