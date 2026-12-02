"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { IotEngine } from "./engine";
import type { IotState } from "./state";

const Ctx = createContext<IotEngine | null>(null);

/** Starts the platform engine after mount so server and client markup match. */
export function IotProvider({ children }: { children: React.ReactNode }) {
  const [engine, setEngine] = useState<IotEngine | null>(null);
  useEffect(() => {
    const e = new IotEngine();
    e.start();
    // External system (timers + localStorage) becomes available only after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEngine(e);
    return () => e.stop();
  }, []);
  return <Ctx.Provider value={engine}>{children}</Ctx.Provider>;
}

const noSub = () => () => {};
const nullSnap = () => null;

/** Platform state (null until the engine has started) and the engine for actions. */
export function useIot(): { s: IotState | null; engine: IotEngine | null } {
  const engine = useContext(Ctx);
  const s = useSyncExternalStore(engine ? engine.subscribe : noSub, engine ? engine.getSnapshot : nullSnap, nullSnap);
  return { s, engine };
}

/** Like useIot, but for components rendered only once the engine is ready. */
export function useIotReady(): { s: IotState; engine: IotEngine } {
  const { s, engine } = useIot();
  if (!s || !engine) throw new Error("useIotReady used before the engine started; wrap in <IotGate>.");
  return { s, engine };
}
