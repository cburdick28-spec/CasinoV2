"use client";

import { useEffect, type RefObject } from "react";
import { useUser } from "@/lib/UserContext";
import { dismissBlackout, getDrunkLevel, setBuzz, useBlackout } from "./drunk";

const GOLD = "#ffd54a";

/**
 * Everything you see when buzzed or blacked out, drawn as page effects over the 3D view (the 3D camera sway lives in
 * PlayerController). `targetRef` is the wrapper around the canvas: it gets a soft blur, a colour drift and a slow tilt
 * that grow with your buzz. It also picks up your buzz from the server when you arrive.
 */
export default function DrinkEffects({ targetRef }: { targetRef: RefObject<HTMLDivElement | null> }) {
  const b = useBlackout();
  const { user } = useUser();
  const uid = user?.id;

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    fetch("/api/drinks", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.enabled) setBuzz(d.buzz);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [uid]);

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let on = false;
    const frame = (t: number) => {
      const L = getDrunkLevel();
      if (L > 0.02) {
        on = true;
        const s = t / 1000;
        const blur = (0.4 + L * 2.6).toFixed(2);
        const hue = reduced ? 0 : Math.sin(s * 0.8) * L * 14;
        el.style.filter = `blur(${blur}px) saturate(${(1 + L * 0.5).toFixed(2)}) hue-rotate(${hue.toFixed(1)}deg)`;
        el.style.transform = reduced ? "none" : `scale(${(1.03 + L * 0.03).toFixed(3)}) rotate(${(Math.sin(s * 0.7) * L * 1.4).toFixed(2)}deg)`;
      } else if (on) {
        on = false;
        el.style.filter = "";
        el.style.transform = "";
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      el.style.filter = "";
      el.style.transform = "";
    };
  }, [targetRef]);

  if (!b) return null;
  const dark = b.phase !== "wake";
  const gain = b.outcome === "win";
  const loss = b.outcome === "lose";
  return (
    <>
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{
          zIndex: 45,
          background: "#000",
          opacity: dark ? 1 : 0,
          transition: b.phase === "fade" ? "opacity 1.5s ease-in" : "opacity 1.6s ease-out",
          pointerEvents: dark ? "auto" : "none",
        }}
      >
        <div style={{ color: "#e9dcc2", fontSize: 26, fontWeight: 800, letterSpacing: "0.08em", opacity: dark ? 1 : 0, transition: "opacity 1s" }}>You blacked out...</div>
      </div>
      {b.phase === "wake" && (
        <div className="absolute left-1/2 flex justify-center" style={{ top: "18%", transform: "translateX(-50%)", zIndex: 46, width: "min(92%, 460px)" }}>
          <button
            type="button"
            onClick={dismissBlackout}
            style={{
              textAlign: "center",
              padding: "16px 20px",
              borderRadius: 16,
              background: "rgba(24,12,30,0.92)",
              border: `1px solid ${gain ? "#7df9a8" : loss ? "#ff8a8a" : GOLD}`,
              boxShadow: "0 12px 40px rgba(0,0,0,0.6)",
              color: "#fbefd5",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 13, letterSpacing: "0.12em", color: GOLD, fontWeight: 800 }}>YOU WOKE UP ON THE LOBBY BENCH</div>
            <div style={{ fontSize: 17, fontWeight: 700, margin: "8px 0 4px" }}>{b.text}</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Click to dismiss</div>
          </button>
        </div>
      )}
    </>
  );
}
