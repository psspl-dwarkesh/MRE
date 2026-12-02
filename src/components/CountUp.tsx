"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts from 0 up to `to` once the number scrolls into view (ease-out).
 * Reduced-motion users get the final value immediately; screen readers always
 * read the final value, never the intermediate frames.
 */
export function CountUp({ to, duration = 1400 }: { to: number; duration?: number }) {
  const [value, setValue] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const total = reduced ? 0 : duration;
    let raf = 0;
    let start = 0;
    const tick = (t: number) => {
      if (!start) start = t;
      const p = total ? Math.min(1, (t - start) / total) : 1;
      setValue(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          io.disconnect();
          raf = requestAnimationFrame(tick);
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, duration]);

  return (
    <b>
      <span ref={ref} aria-hidden>
        {value}
      </span>
      <span className="visually-hidden">{to}</span>
    </b>
  );
}
