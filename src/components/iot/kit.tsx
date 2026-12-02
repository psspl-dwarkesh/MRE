"use client";

// Shared building blocks for the platform screens.

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import type { AlertStatus, Health, Severity } from "@/lib/iot/types";
import { useIot } from "@/lib/iot/IotProvider";
import { Icon } from "@/components/ui";

/* ---------------- readiness ---------------- */

/** Renders a skeleton until the client engine has started, then the children. */
export function IotGate({ children }: { children: React.ReactNode }) {
  const { s } = useIot();
  if (!s) return <ScreenSkeleton />;
  return <>{children}</>;
}

export function ScreenSkeleton() {
  return (
    <div className="stack-4" aria-busy="true" aria-label="Loading platform data">
      <div className="skel" style={{ height: 56, width: "48%" }} />
      <div className="grid-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skel" style={{ height: 104 }} />
        ))}
      </div>
      <div className="skel" style={{ height: 360 }} />
    </div>
  );
}

/* ---------------- badges ---------------- */

const HEALTH: Record<Health, { label: string; cls: string }> = {
  healthy: { label: "Healthy", cls: "badge-ok" },
  warning: { label: "Warning", cls: "badge-warning" },
  critical: { label: "Critical", cls: "badge-critical" },
  offline: { label: "Offline", cls: "badge-offline" },
};

export function HealthBadge({ health }: { health: Health }) {
  const h = HEALTH[health];
  return (
    <span className={`badge ${h.cls}`}>
      <span className="dot" />
      {h.label}
    </span>
  );
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  critical: { label: "Critical", cls: "badge-critical" },
  warning: { label: "Warning", cls: "badge-warning" },
  info: { label: "Info", cls: "badge-info" },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEV[severity];
  return (
    <span className={`badge ${s.cls}`}>
      <span className="dot" />
      {s.label}
    </span>
  );
}

const AST: Record<AlertStatus, { label: string; cls: string }> = {
  active: { label: "Active", cls: "badge-critical" },
  acknowledged: { label: "Acknowledged", cls: "badge-action" },
  resolved: { label: "Resolved", cls: "badge-neutral" },
};

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  const a = AST[status];
  return <span className={`badge ${a.cls}`}>{a.label}</span>;
}

export function Conn({ online, label }: { online: boolean; label?: string }) {
  return (
    <span className="conn" data-on={online}>
      <i aria-hidden />
      {label ?? (online ? "Online" : "Offline")}
    </span>
  );
}

export function LiveTag({ label = "Live" }: { label?: string }) {
  return (
    <span className="live-tag">
      <i aria-hidden />
      {label}
    </span>
  );
}

export function IdChip({ children }: { children: React.ReactNode }) {
  return <span className="idchip">{children}</span>;
}

/* ---------------- stat tile ---------------- */

export function Stat({
  label,
  value,
  sub,
  tone,
  icon,
  href,
  spark,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "critical" | "warning" | "ok" | "neutral";
  icon?: string;
  href?: string;
  spark?: React.ReactNode;
}) {
  const inner = (
    <>
      <span className="stat-label">
        {icon && <Icon name={icon} size={14} />}
        {label}
      </span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
      {spark && <span className="stat-spark">{spark}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="panel stat" data-tone={tone}>
      {inner}
    </Link>
  ) : (
    <div className="panel stat" data-tone={tone}>
      {inner}
    </div>
  );
}

/* ---------------- tabs & segmented ---------------- */

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" className="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count != null && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

const SEG_WRAP: React.CSSProperties = { flexWrap: "wrap", maxWidth: "100%" };
const SEG_NOWRAP: React.CSSProperties = { flexWrap: "nowrap" };

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  small,
  wrap = true,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
  /** Let the buttons flow onto another line when the row is narrower than the control (default). */
  wrap?: boolean;
}) {
  return (
    <div className={`seg${small ? " seg-sm" : ""}`} role="group" aria-label={label} style={wrap ? SEG_WRAP : SEG_NOWRAP}>
      {options.map((o) => (
        <button key={String(o.id)} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- toggle ---------------- */

export function Toggle({ checked, onChange, label, hideLabel }: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean }) {
  return (
    <span className="toggle">
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} />
      {!hideLabel && <span onClick={() => onChange(!checked)}>{label}</span>}
    </span>
  );
}

/* ---------------- modal ---------------- */

// Open dialogs, oldest first. Dialogs can stack (an alert's detail with its Resolve
// dialog on top); only the top entry handles Escape and the Tab trap, so one key
// press never reaches the dialog underneath. `returnTo` is the control that gets
// focus back when the dialog closes.
type ModalEntry = { dialog: HTMLElement | null; returnTo: HTMLElement | null };
const modalStack: ModalEntry[] = [];

// The page behind stays still while any dialog is open. Stacked dialogs share one
// lock, and the body's own styles come back only when the last dialog closes.
let scrollLocks = 0;
let savedBody: { overflow: string; paddingRight: string } | null = null;

function lockPageScroll() {
  scrollLocks += 1;
  if (scrollLocks > 1) return;
  const body = document.body;
  savedBody = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
  // Hiding a classic scrollbar widens the page; keep its width as padding so the
  // content behind the backdrop does not jump sideways.
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  if (scrollbar > 0) {
    const padding = parseFloat(getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${padding + scrollbar}px`;
  }
  body.style.overflow = "hidden";
}

function unlockPageScroll() {
  if (scrollLocks === 0) return;
  scrollLocks -= 1;
  if (scrollLocks > 0 || !savedBody) return;
  document.body.style.overflow = savedBody.overflow;
  document.body.style.paddingRight = savedBody.paddingRight;
  savedBody = null;
}

// Dialogs render inside page stacks (`.stack-6 > * + *` adds a top margin), which
// would push the fixed backdrop down and leave the sticky header undimmed.
const BACKDROP_STYLE: React.CSSProperties = { margin: 0 };

// A 32px square close target (comfortable on touch), centred on the title's first line.
const CLOSE_BTN: React.CSSProperties = { width: 32, height: 32, padding: 0, justifyContent: "center", flex: "none", margin: "-4px -6px 0 0" };

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FIRST_FIELD = ".modal-body input:not([disabled]), .modal-body select:not([disabled]), .modal-body textarea:not([disabled])";

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass inline handlers and the live engine re-renders four times a
  // second; keep the latest onClose in a ref so focus is set once per opening.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    const entry: ModalEntry = { dialog, returnTo: prev };
    modalStack.push(entry);
    lockPageScroll();
    const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.offsetParent !== null);
    (dialog?.querySelector<HTMLElement>(FIRST_FIELD) ?? dialog)?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A dialog stacked above this one owns the keyboard.
      if (modalStack[modalStack.length - 1] !== entry) return;
      if (e.key === "Escape") {
        // Leave Escape to a control inside the dialog that already handled it, or to an IME.
        if (e.defaultPrevented || e.isComposing) return;
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const els = focusables();
      if (els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialog?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const i = modalStack.lastIndexOf(entry);
      const onTop = i !== -1 && i === modalStack.length - 1;
      if (i !== -1) modalStack.splice(i, 1);
      unlockPageScroll();
      if (i !== -1 && !onTop) {
        // Closed underneath a dialog that stays open: leave focus where the user has
        // it up there. That dialog was opened from inside this one, so once it closes
        // its focus goes where this dialog's would have gone.
        const above = modalStack[i];
        if (!above.returnTo || !above.returnTo.isConnected || dialog?.contains(above.returnTo)) above.returnTo = entry.returnTo;
        return;
      }
      // Return focus to the control that opened this dialog. If that control has
      // gone (a deleted row, say), keep focus inside the dialog still open underneath,
      // or failing that on the main region rather than dropping it on <body>.
      const back = entry.returnTo;
      if (back?.isConnected) back.focus();
      const below = modalStack[modalStack.length - 1]?.dialog;
      if (below) {
        if (!below.contains(document.activeElement)) below.focus();
      } else if (document.activeElement === document.body || !document.activeElement) {
        document.getElementById("main")?.focus({ preventScroll: true });
      }
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" style={BACKDROP_STYLE} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} style={width ? ({ "--modal-w": `${width}px` } as React.CSSProperties) : undefined}>
        <div className="modal-head">
          <div className="col" style={{ gap: 2 }}>
            <h2 id={id} className="t-panel">
              {title}
            </h2>
            {subtitle && <p className="t-meta">{subtitle}</p>}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close" style={CLOSE_BTN}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------------- misc ---------------- */

export function EmptyState({ icon = "info", title, body, action }: { icon?: string; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-ic">
        <Icon name={icon} size={20} />
      </span>
      <strong>{title}</strong>
      {body && <p style={{ maxWidth: "46ch" }}>{body}</p>}
      {action}
    </div>
  );
}

export function Field({ label, hint, children, full }: { label: string; hint?: string; children: React.ReactNode; full?: boolean }) {
  return (
    <label className={`field${full ? " full" : ""}`} style={{ display: "flex" }}>
      <span style={{ fontSize: 12, lineHeight: "16px", color: "var(--muted)", fontWeight: 500 }}>{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

// The base badge is a one-line pill; honesty labels carry a sentence, so on narrow
// screens they wrap inside the badge instead of pushing the page sideways.
const HONEST_STYLE: React.CSSProperties = {
  fontWeight: 500,
  whiteSpace: "normal",
  alignItems: "flex-start",
  height: "auto",
  minHeight: 22,
  paddingBlock: 2,
  borderRadius: 11,
  maxWidth: "100%",
};
const HONEST_ICON: React.CSSProperties = { display: "inline-flex", flex: "none", marginTop: 2 };

/** Small "Measured in this browser" / "Preview" honesty label. */
export function Honest({ children }: { children: React.ReactNode }) {
  return (
    <span className="badge badge-neutral" style={HONEST_STYLE}>
      <span aria-hidden style={HONEST_ICON}>
        <Icon name="info" size={12} />
      </span>
      <span>{children}</span>
    </span>
  );
}
