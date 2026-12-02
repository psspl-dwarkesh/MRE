"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mark, Wordmark } from "./Brand";
import { Icon, SampleTag } from "./ui";
import { useStore } from "@/lib/store/StoreProvider";
import { useIot } from "@/lib/iot/IotProvider";
import { alertCounts } from "@/lib/iot/select";

type NavItem = {
  href: string;
  label: string;
  icon: string;
  badge?: "alerts" | "sims";
  /** Other route prefixes that belong to this section (detail pages reached from it). */
  also?: string[];
};

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Monitor",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      { href: "/devices", label: "Devices", icon: "devices", badge: "sims" },
      { href: "/alerts", label: "Alerts", icon: "alerts", badge: "alerts" },
    ],
  },
  {
    section: "Configure",
    items: [{ href: "/rules", label: "Rule engine", icon: "rules" }],
  },
  {
    section: "Intelligence",
    items: [
      { href: "/processing", label: "Processing", icon: "processing" },
      { href: "/ai", label: "AI & reports", icon: "ai" },
    ],
  },
  {
    section: "Investigations",
    items: [
      { href: "/assets", label: "Asset Performance", icon: "queue", also: ["/investigations"] },
      { href: "/sources", label: "Data Sources", icon: "source" },
      { href: "/concept/integration", label: "Integration concept", icon: "pulse" },
    ],
  },
];

const NAV_ITEMS = NAV.flatMap((g) => g.items);

const underPath = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(prefix + "/");
const isActive = (pathname: string, n: NavItem) => [n.href, ...(n.also ?? [])].some((p) => underPath(pathname, p));

/* Saved demo state. The IoT engine and the case store each persist to their own key in this browser.
   Reset demo is offered whenever either key exists, so a snapshot left by an earlier visit (or an
   earlier seed) can always be cleared, even if nothing was changed during this visit. */
const SAVED_STATE_KEYS = new Set(["ap-iot-v1", "ap-demo-overlay-v1"]);

function hasSavedDemoState(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null && SAVED_STATE_KEYS.has(key)) return true;
    }
  } catch {
    /* storage blocked: nothing can have been saved */
  }
  return false;
}

// Writes from this tab are picked up on the next render (the shell re-renders on every engine
// update); the storage event covers resets and edits made in other tabs.
function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { state, mounted, resetLocal } = useStore();
  const { s, engine } = useIot();
  const savedState = useSyncExternalStore(subscribeToStorage, hasSavedDemoState, () => false);

  // The menu sheet is open only for the route it was opened on, so any navigation closes it:
  // nav links, browser Back/Forward, toast links and in-page links alike.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // Drop the key as soon as the route moves on (adjusting state during render, not in an effect).
  // Otherwise returning to that route later, by Forward or an in-page link, would reopen the sheet.
  if (menuFor !== null && menuFor !== pathname) setMenuFor(null);
  const menuOpen = menuFor === pathname;
  const closeMenu = () => setMenuFor(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuFor(null);
      if (navRef.current?.contains(document.activeElement)) menuButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const current = NAV_ITEMS.find((n) => isActive(pathname, n));
  const touched = (mounted && state.touched) || !!s?.touched;
  const canReset = touched || savedState;
  const openAlerts = s ? alertCounts(s.alerts).open : 0;
  const running = s ? s.sims.filter((x) => x.status === "running").length : 0;
  const rate = s ? s.ingest.rate.slice(-5).reduce((a, b) => a + b, 0) / 5 : 0;

  const reset = () => {
    resetLocal();
    engine?.reset();
    // The button disappears with the saved state; keep keyboard focus on the page.
    document.getElementById("main")?.focus({ preventScroll: true });
  };

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="shell-brand">
        <Link href="/" aria-label="Asset Performance — home" style={{ display: "block" }}>
          <Wordmark compact />
        </Link>
      </div>

      <header className="shell-header">
        {/* Layout lives in platform.css: the start group shrinks first and the menu's page label gives way. */}
        <div className="row shell-header-start" style={{ gap: 8 }}>
          <button
            ref={menuButton}
            type="button"
            className="btn btn-ghost btn-sm shell-menu"
            aria-expanded={menuOpen}
            aria-controls="primary-nav"
            // Starts with the visible text so voice control still matches it.
            aria-label={menuOpen ? "Close navigation menu" : current ? `${current.label}, navigation menu` : "Menu"}
            onClick={() => setMenuFor(menuOpen ? null : pathname)}
          >
            <Icon name={menuOpen ? "close" : "menu"} />
            <span>{menuOpen ? "Close" : current?.label ?? "Menu"}</span>
          </button>
          <Link href="/" className="shell-home" aria-label="Asset Performance — home">
            <Wordmark compact />
          </Link>
          <SampleTag context="Preview" />
          {s && (
            <span className="shell-pulse" title="Measured in this browser">
              <span className="live-tag">
                <i aria-hidden />
                Live
              </span>
              <span>
                <b>{Math.round(rate)}</b> readings/s
              </span>
              <span>
                <b>{running}</b> simulations
              </span>
            </span>
          )}
        </div>
        <div className="row shell-header-end" style={{ gap: 12 }}>
          {touched && (
            <span className="pill" title="Writes in this preview are stored only in your browser.">
              <Icon name="check" size={13} />
              Changes saved in this browser
            </span>
          )}
          {canReset && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={reset}
              title="Clear the changes saved in this browser and restore the sample data"
            >
              Reset demo
            </button>
          )}
          <span className="pill" aria-hidden>
            Guest preview
          </span>
        </div>
      </header>

      <nav id="primary-nav" ref={navRef} className="shell-nav" aria-label="Primary" data-open={menuOpen}>
        {/* The sidebar brand links home on wide screens; the menu sheet needs its own way back. */}
        {menuOpen && (
          <div className="col" style={{ gap: 2, gridColumn: "1 / -1" }}>
            <Link href="/" className="nav-item" onClick={closeMenu}>
              <Mark size={16} mono decorative />
              Home
            </Link>
          </div>
        )}
        {NAV.map((g) => (
          <div key={g.section} className="col" style={{ gap: 2 }}>
            <span className="nav-section">{g.section}</span>
            {g.items.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className="nav-item"
                aria-current={isActive(pathname, n) ? "page" : undefined}
                onClick={closeMenu}
              >
                <Icon name={n.icon} />
                {n.label}
                {n.badge === "alerts" && openAlerts > 0 && (
                  <span className="nav-count" title="Open alerts (active and acknowledged)">
                    {openAlerts}
                    <span className="visually-hidden"> open</span>
                  </span>
                )}
                {n.badge === "sims" && running > 0 && (
                  <span className="nav-count" data-tone="live" title="Simulations running">
                    {running}
                    <span className="visually-hidden"> simulations running</span>
                  </span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <main id="main" className="shell-main" tabIndex={-1}>
        {children}
      </main>
      <AlertToasts onOpenAlert={closeMenu} />
    </div>
  );
}

function AlertToasts({ onOpenAlert }: { onOpenAlert: () => void }) {
  const { s, engine } = useIot();
  const notices = s?.notices;
  useEffect(() => {
    if (!engine || !notices || notices.length === 0) return;
    const timers = notices.map((n) => setTimeout(() => engine.dismissNotice(n.id), Math.max(500, 7000 - (Date.now() - n.t))));
    return () => timers.forEach(clearTimeout);
  }, [engine, notices]);
  if (!s || !notices || notices.length === 0) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {notices.slice(0, 3).map((n) => (
        <div key={n.id} className="toast" data-sev={n.severity}>
          <Icon name={n.severity === "critical" ? "warn" : "alerts"} size={18} />
          <div className="toast-body">
            <strong>
              {n.severity === "critical" ? "Critical alert" : n.severity === "warning" ? "Warning" : "Info"} · {n.alertId}
            </strong>
            {n.title}
            <div style={{ marginTop: 4 }}>
              <Link
                href={`/alerts?focus=${n.alertId}`}
                onClick={() => {
                  // Covers /alerts → /alerts?focus=…, where the pathname (and so the menu key) is unchanged.
                  onOpenAlert();
                  engine?.dismissNotice(n.id);
                }}
              >
                Open alert →
              </Link>
            </div>
          </div>
          <button className="x" onClick={() => engine?.dismissNotice(n.id)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
