"use client";

// Client store. Seeds deterministically (matches SSR), then applies the
// viewer's local overlay from this browser. All writes are local-only —
// there is no shared mutation endpoint in the sample preview.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CaseStatus } from "@/lib/domain/types";
import {
  applyOverlay,
  DemoState,
  initState,
  Overlay,
  toOverlay,
  importSource as doImport,
  approveMapping as doApprove,
  removeMapping as doRemove,
  setOwner as doSetOwner,
  setStatus as doSetStatus,
  setTariff as doSetTariff,
  statusChangeError,
} from "@/lib/domain/store";
import { toSiteIso } from "@/lib/domain/time";

const STORAGE_KEY = "ap-demo-overlay-v1";
const ACTOR = "You";

interface StoreApi {
  state: DemoState;
  mounted: boolean;
  importSource: (sourceId: string) => void;
  approveMapping: (sourceId: string, key: string, assetId: string) => void;
  removeMapping: (sourceId: string, key: string) => void;
  setOwner: (invId: string, owner: string | null) => void;
  setStatus: (invId: string, status: CaseStatus, opts?: { reason?: string; reviewer?: string }) => string | undefined;
  setTariff: (rate: number) => void;
  resetLocal: () => void;
}

const Ctx = createContext<StoreApi | null>(null);

function loadOverlay(): Overlay | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Overlay) : null;
  } catch {
    return null;
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const base = useMemo(() => initState(), []);
  const [state, setState] = useState<DemoState>(base);
  const [mounted, setMounted] = useState(false);
  const skipPersist = useRef(true);

  // Apply the local overlay after mount so the first render matches SSR and the
  // viewer's browser-stored edits only appear once hydrated. Syncing from this
  // external store is exactly what an effect is for.
  useEffect(() => {
    const next = applyOverlay(initState(), loadOverlay());
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(next);
    setMounted(true);
  }, []);

  // Persist the overlay on change (but not the initial seed).
  useEffect(() => {
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    if (!state.touched) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toOverlay(state)));
    } catch {
      /* storage unavailable — keep working in memory */
    }
  }, [state]);

  const now = () => toSiteIso(Date.now());

  const api: StoreApi = {
    state,
    mounted,
    importSource: useCallback((sourceId) => setState((s) => doImport(s, sourceId, now())), []),
    approveMapping: useCallback((sourceId, key, assetId) => setState((s) => doApprove(s, sourceId, key, assetId, ACTOR, now())), []),
    removeMapping: useCallback((sourceId, key) => setState((s) => doRemove(s, sourceId, key)), []),
    setOwner: useCallback((invId, owner) => setState((s) => doSetOwner(s, invId, owner, ACTOR, now())), []),
    setStatus: useCallback((invId, status, opts) => {
      // Validate synchronously: React may defer the updater below to the next
      // render, so its result cannot be read back here.
      const error = statusChangeError(status, opts);
      if (error) return error;
      setState((s) => doSetStatus(s, invId, status, ACTOR, now(), opts).state);
      return undefined;
    }, []),
    setTariff: useCallback((rate) => setState((s) => doSetTariff(s, rate)), []),
    resetLocal: useCallback(() => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
      setState(initState());
    }, []),
  };

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}
