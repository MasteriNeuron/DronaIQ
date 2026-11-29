"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Menu,
  RefreshCw,
  X,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/portal/format";
import type { PortalNotificationItem } from "@/lib/portal/types";

export interface PortalNavItem {
  label: string;
  href: string;
  icon: ReactNode;
}

export interface PortalNavGroup {
  group: string;
  items: readonly PortalNavItem[];
}

export interface PortalShellProps {
  roleLabel: string;
  workspaceTitle: string;
  schoolName?: string | null;
  userLabel?: string | null;
  navGroups: readonly PortalNavGroup[];
  unreadCount?: number;
  notifications?: readonly PortalNotificationItem[];
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllRead?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  /** Where the logo links to: the caller's own workspace, never another role's. */
  homeHref?: string;
  /** Compact workspace switcher shown in the header from tablet width up. */
  headerSlot?: ReactNode;
  /** Workspace switcher shown inside the mobile navigation drawer. */
  drawerSlot?: ReactNode;
  /** Floating assistant, rendered once outside the page flow. */
  companion?: ReactNode;
  children: ReactNode;
}

export function PortalShell({
  roleLabel,
  workspaceTitle,
  schoolName,
  userLabel,
  navGroups,
  unreadCount = 0,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllRead,
  onRefresh,
  isRefreshing = false,
  homeHref = "/portal/principal",
  headerSlot,
  drawerSlot,
  companion,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const closeDrawerRef = useRef<HTMLButtonElement>(null);
  const openDrawerRef = useRef<HTMLButtonElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  // Prevent background scrolling when mobile drawer is open and support Escape close
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeDrawerRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    const opener = openDrawerRef.current;
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      // hand focus back to the button that opened the drawer
      opener?.focus();
    };
  }, [mobileOpen]);

  // Close notification popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [notifOpen]);

  const showNotificationControl =
    notifications.length > 0 ||
    typeof onMarkAllRead === "function" ||
    unreadCount > 0;

  const renderNavContent = (collapsed: boolean, onNavigate?: () => void) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Portal navigation">
      {navGroups.map((group) => (
        <div key={group.group}>
          {!collapsed ? (
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-slate-400">
              {group.group}
            </p>
          ) : null}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const isHashLink = item.href.includes("#");
              const isActive = !isHashLink && pathname === item.href;

              return (
                <li key={`${group.group}:${item.href}:${item.label}`}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                      isActive
                        ? "bg-[#167C80] text-white shadow-xs"
                        : "text-slate-200 hover:bg-white/10 hover:text-white"
                    } ${collapsed ? "justify-center" : ""}`}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <span className="shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                    {!collapsed ? <span className="truncate">{item.label}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-[#F5F7F8] text-[#14283F] lg:flex">
      <a href="#portal-main" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden shrink-0 flex-col bg-[#14283F] text-white transition-[width] duration-150 lg:sticky lg:top-0 lg:flex lg:h-dvh ${
          sidebarCollapsed ? "w-[4.5rem]" : "w-64"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          {!sidebarCollapsed ? (
            <Link href={homeHref} className="min-w-0">
              <div className="font-sans text-lg font-bold tracking-tight text-white">
                Drona<span className="text-[#5EEAD4]">IQ</span>
              </div>
              {schoolName ? (
                <p className="truncate text-[11px] text-slate-300">{schoolName}</p>
              ) : null}
            </Link>
          ) : (
            <Link
              href={homeHref}
              aria-label="DronaIQ"
              className="mx-auto font-sans text-base font-bold text-[#5EEAD4]"
            >
              DQ
            </Link>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            className="rounded-md p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {renderNavContent(sidebarCollapsed)}

        {!sidebarCollapsed ? (
          <div className="border-t border-white/10 px-4 py-3 text-xs text-slate-300">
            <span className="inline-flex items-center rounded-md bg-white/10 px-2 py-0.5 font-medium text-white">
              {roleLabel}
            </span>
          </div>
        ) : null}
      </aside>

      {/* Mobile slide-in navigation drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Portal navigation drawer"
        >
          <button
            type="button"
            className="fixed inset-0 bg-[#14283F]/50 backdrop-blur-[1px]"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-[#14283F] text-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <div className="min-w-0">
                <div className="font-sans text-lg font-bold tracking-tight">
                  Drona<span className="text-[#5EEAD4]">IQ</span>
                </div>
                {schoolName ? (
                  <p className="truncate text-[11px] text-slate-300">{schoolName}</p>
                ) : null}
              </div>
              <button
                ref={closeDrawerRef}
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-md p-2 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {drawerSlot ? <div className="border-b border-white/10 p-3">{drawerSlot}</div> : null}
            {renderNavContent(false, () => setMobileOpen(false))}
            <div className="border-t border-white/10 px-4 py-3 text-xs text-slate-300">
              <span>{roleLabel}</span>
              {userLabel ? <p className="mt-0.5 truncate text-slate-400">{userLabel}</p> : null}
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main application column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-xs">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                ref={openDrawerRef}
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                className="inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] p-2 text-[#14283F] hover:bg-[#F5F7F8] lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-sans text-sm font-semibold text-[#14283F] sm:text-base">
                    {workspaceTitle}
                  </span>
                  <span className="inline-flex items-center rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-[#167C80]">
                    {roleLabel}
                  </span>
                </div>
                {schoolName ? (
                  <p className="truncate text-xs text-[#64748B]">{schoolName}</p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {headerSlot ? <div className="hidden sm:block">{headerSlot}</div> : null}
              {showNotificationControl ? (
                <div className="relative" ref={notifContainerRef}>
                  <button
                    type="button"
                    onClick={() => setNotifOpen((o) => !o)}
                    aria-label={`Notifications (${unreadCount} unread)`}
                    aria-expanded={notifOpen}
                    className="relative inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-white p-2 text-[#14283F] transition hover:border-[#167C80] hover:text-[#167C80]"
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    {unreadCount > 0 ? (
                      <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-[#D89A36] px-1 text-[10px] font-bold leading-4 text-white tabular-nums">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    ) : null}
                  </button>

                  {notifOpen ? (
                    <div
                      role="region"
                      aria-label="Unread notifications"
                      className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E2E8F0] bg-white shadow-lg"
                    >
                      <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-2.5">
                        <span className="text-xs font-semibold text-[#14283F]">
                          Notifications ({unreadCount} unread)
                        </span>
                        {onMarkAllRead && notifications.length > 0 ? (
                          <button
                            type="button"
                            onClick={onMarkAllRead}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#167C80] hover:underline"
                          >
                            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Mark all read</span>
                          </button>
                        ) : null}
                      </div>
                      <div className="max-h-72 divide-y divide-[#E2E8F0] overflow-y-auto">
                        {notifications.length === 0 ? (
                          <p className="px-4 py-6 text-center text-xs text-[#64748B]">
                            No unread notifications.
                          </p>
                        ) : (
                          notifications.map((n) => (
                            <div key={n.id} className="px-4 py-3">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-semibold text-[#14283F]">{n.title}</p>
                                {onMarkNotificationRead && !n.is_read ? (
                                  <button
                                    type="button"
                                    onClick={() => onMarkNotificationRead(n.id)}
                                    className="shrink-0 text-[11px] font-medium text-[#167C80] hover:underline"
                                  >
                                    Mark read
                                  </button>
                                ) : null}
                              </div>
                              {n.body ? (
                                <p className="mt-0.5 text-xs text-[#64748B]">{n.body}</p>
                              ) : null}
                              <p className="mt-1 text-[11px] text-slate-400">
                                {formatIstDateTime(n.created_at)}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {onRefresh ? (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#14283F] transition hover:border-[#167C80] hover:text-[#167C80] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {isRefreshing ? "Refreshing" : "Refresh"}
                  </span>
                </button>
              ) : null}

              {userLabel ? (
                <span className="hidden max-w-[12rem] truncate rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] px-2.5 py-1.5 text-xs text-[#64748B] md:inline-block">
                  {userLabel}
                </span>
              ) : null}
            </div>
          </div>
        </header>

        <main
          id="portal-main"
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
      {companion}
    </div>
  );
}
