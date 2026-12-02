"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "./ui";
import styles from "./OverviewVideo.module.css";

/**
 * Floating "Overview" walkthrough video, docked bottom-right on every portal page.
 * Open on a first visit; the viewer's open/collapsed choice is remembered ("1" / "0")
 * and shared across pages and tabs. It lives in the portal layout, so a playing video
 * keeps playing while the viewer moves between screens.
 */
const STORAGE_KEY = "ap_overview_open";
const SERVER_SNAPSHOT = "ssr";

// A tiny external store over localStorage: hydration-safe through useSyncExternalStore,
// and still works (in memory) when storage is blocked or unavailable.
const listeners = new Set<() => void>();
let memoryValue: string | null = null;

function readStored(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return memoryValue;
  }
}

function writeStored(value: "0" | "1") {
  memoryValue = value;
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* storage blocked: the in-memory value still drives this tab */
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

export function OverviewVideo() {
  const stored = useSyncExternalStore(subscribe, readStored, () => SERVER_SNAPSHOT);
  const hydrated = stored !== SERVER_SNAPSHOT;
  const open = hydrated && stored !== "0" && stored !== "false";

  const [minutes, setMinutes] = useState<number | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<"launcher" | "card" | null>(null);

  // Duration for the subtitle, from the metadata written next to the video.
  useEffect(() => {
    let active = true;
    fetch("/overview.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { minutes?: number } | null) => {
        if (active && data?.minutes && data.minutes > 0) setMinutes(data.minutes);
      })
      .catch(() => {
        /* keep the generic subtitle */
      });
    return () => {
      active = false;
    };
  }, []);

  // Publish the dock's height so the alert toasts (same corner) stack above it.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty("--overview-offset", `${Math.ceil(dock.getBoundingClientRect().height) + 8}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--overview-offset");
    };
  }, [hydrated]);

  // Keep keyboard focus with the widget when it switches between card and launcher.
  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === "launcher") launcherRef.current?.focus();
    else if (target === "card") closeRef.current?.focus();
  }, [open]);

  const collapse = () => {
    videoRef.current?.pause();
    pendingFocus.current = "launcher";
    writeStored("0");
  };

  const expand = () => {
    pendingFocus.current = "card";
    writeStored("1");
  };

  // Server render and hydration show nothing; the client snapshot decides after.
  if (!hydrated) return null;

  const subtitle = minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "Guided walkthrough";

  return (
    <div ref={dockRef} className={styles.dock}>
      {open ? (
        <section
          className={styles.card}
          aria-label="Overview video"
          onKeyDown={(e) => {
            if (e.key === "Escape") collapse();
          }}
        >
          <div className={styles.head}>
            <span className={styles.headIcon} aria-hidden="true">
              <Icon name="play" />
            </span>
            <div className={styles.headText}>
              <span className={styles.title}>Overview</span>
              <span className={styles.subtitle}>{subtitle}</span>
            </div>
            <div className={styles.headActions}>
              <button type="button" className={styles.iconBtn} onClick={collapse} aria-label="Minimize overview video" title="Minimize">
                <Icon name="chevron" className={styles.chevronDown} />
              </button>
              <button ref={closeRef} type="button" className={styles.iconBtn} onClick={collapse} aria-label="Close overview video" title="Close">
                <Icon name="close" />
              </button>
            </div>
          </div>
          <div className={styles.body}>
            <video ref={videoRef} className={styles.video} controls preload="metadata" playsInline poster="/overview-poster.jpg">
              <source src="/overview.mp4" type="video/mp4" />
              <track kind="captions" src="/overview.vtt" srcLang="en" label="English" />
            </video>
            <p className={styles.caption}>A narrated tour of every screen, from a live reading to a priced decision.</p>
          </div>
        </section>
      ) : (
        <button ref={launcherRef} type="button" className={styles.launcher} onClick={expand}>
          <Icon name="play" />
          Watch overview
        </button>
      )}
    </div>
  );
}
