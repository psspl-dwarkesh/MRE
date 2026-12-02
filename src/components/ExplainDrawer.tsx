"use client";

import { useEffect, useRef, useState } from "react";
import type { DemoState } from "@/lib/domain/store";
import { buildExplanation, type Citation } from "@/lib/domain/explain";
import { Icon } from "./ui";

interface Props {
  state: DemoState;
  invId: string;
  onClose: () => void;
  onCitation: (c: Citation) => void;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Citation chips are at least 24px tall, and comfortable to tap on phones. */
const DRAWER_CSS = `.drawer .cite { height: 24px; margin: 1px 2px; }
@media (max-width: 720px), (pointer: coarse) {
  .drawer .cite { height: 32px; padding: 0 10px; margin: 2px; }
}`;

export function ExplainDrawer({ state, invId, onClose, onCitation }: Props) {
  const asideRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useRef<HTMLPreElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "selected">("idle");
  const explanation = buildExplanation(state, invId);

  // The parent re-creates onClose on every render; keep the latest in a ref so
  // the drawer sets focus and locks scroll once per opening, not per render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    headingRef.current?.focus();

    // Keep the page behind the drawer still; preserve the scrollbar's width so
    // the content does not shift sideways.
    const body = document.body;
    const saved = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbar > 0) {
      const padding = parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${padding + scrollbar}px`;
    }
    body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.defaultPrevented || e.isComposing) return;
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      // Focus trap: Tab and Shift+Tab cycle within the dialog.
      const aside = asideRef.current;
      if (!aside) return;
      const els = Array.from(aside.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
      if (els.length === 0) {
        e.preventDefault();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && aside.contains(active);
      if (e.shiftKey && (!inside || active === first || active === headingRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      body.style.overflow = saved.overflow;
      body.style.paddingRight = saved.paddingRight;
    };
  }, []);

  if (!explanation) return null;
  const citeById = (id: string) => explanation.citations.find((c) => c.id === id);

  const copyHandoff = async () => {
    try {
      await navigator.clipboard.writeText(explanation.handoff);
      setCopy("copied");
    } catch {
      // Clipboard unavailable (permissions, insecure context): select the text
      // so the reviewer can copy it by hand.
      const pre = handoffRef.current;
      const sel = window.getSelection();
      if (pre && sel) {
        sel.selectAllChildren(pre);
        setCopy("selected");
      }
    }
    setTimeout(() => setCopy("idle"), 2000);
  };

  const renderLine = (line: { text: string; cites?: string[] }, i: number) => (
    <p key={i} className="t-body" style={{ marginBottom: 8 }}>
      {line.text}{" "}
      {line.cites?.map((cid) => {
        const c = citeById(cid);
        if (!c) return null;
        return (
          <button key={cid} type="button" className="cite" onClick={() => onCitation(c)} title="Open the source interval or record">
            <Icon name="finding" size={12} />
            {c.label}
          </button>
        );
      })}
    </p>
  );

  return (
    <div className="drawer-backdrop" style={{ margin: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside ref={asideRef} className="drawer" role="dialog" aria-modal="true" aria-labelledby="explain-h">
        <div className="drawer-head">
          <div className="col" style={{ gap: 4 }}>
            <span className="badge badge-action" style={{ alignSelf: "flex-start" }}>{explanation.mode}</span>
            <h2 id="explain-h" ref={headingRef} tabIndex={-1} className="t-panel" style={{ outline: "none" }}>
              Explain finding
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            aria-label="Close"
            style={{ width: 36, height: 36, padding: 0, justifyContent: "center", flex: "none" }}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="drawer-body stack-4">
          <p className="t-meta" style={{ fontStyle: "italic" }}>“{explanation.question}”</p>

          {explanation.sections.map((sec) => (
            <section key={sec.heading}>
              <h3 className="t-body" style={{ fontWeight: 600, marginBottom: 6 }}>{sec.heading}</h3>
              {sec.lines.map(renderLine)}
            </section>
          ))}

          <section>
            <div className="spread" style={{ marginBottom: 6 }}>
              <h3 className="t-body" style={{ fontWeight: 600 }}>Draft handoff</h3>
              <button type="button" className="btn" onClick={copyHandoff}>
                <Icon name={copy === "copied" ? "check" : "report"} />
                {copy === "copied" ? "Copied" : copy === "selected" ? "Text selected" : "Copy"}
              </button>
            </div>
            <pre
              ref={handoffRef}
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                background: "var(--canvas)",
                border: "1px solid var(--border)",
                borderRadius: "var(--r2)",
                padding: "var(--s3)",
                fontSize: 12,
                lineHeight: "18px",
                fontFamily: "inherit",
                color: "var(--muted)",
              }}
            >
              {explanation.handoff}
            </pre>
            <p className="t-meta" style={{ marginTop: 8 }}>
              Deterministic Evidence summary. A reviewer chooses where to send the handoff. No client data leaves this preview.
            </p>
            <span className="visually-hidden" role="status" aria-live="polite">
              {copy === "copied" ? "Handoff copied to the clipboard." : copy === "selected" ? "Handoff text selected." : ""}
            </span>
          </section>
        </div>
      </aside>
      <style>{DRAWER_CSS}</style>
    </div>
  );
}
