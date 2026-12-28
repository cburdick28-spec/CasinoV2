"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useUser } from "@/lib/UserContext";
import { dismissBlackout, getDrunkFx, setBuzz, useBlackout } from "./drunk";

const GOLD = "#ffd54a";

/**
 * Everything you see when buzzed or blacked out, drawn as page effects over the 3D view (the camera sway lives in
 * PlayerController, the warp and double vision in DrunkFx). `targetRef` is the wrapper around the canvas: it gets a
 * blur, colour drift, tilt, zoom and drift that grow with your buzz. On top of that sit a heartbeat vignette, a slow
 * colour wash and, once you're wasted, heavy eyelids that blink shut longer and longer. It also picks up your buzz from
 * the server when you arrive.
 */
export default function DrinkEffects({ targetRef }: { targetRef: RefObject<HTMLDivElement | null> }) {
  const b = useBlackout();
  const { user } = useUser();
  const uid = user?.id;
  const vignette = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const lidTop = useRef<HTMLDivElement>(null);
  const lidBottom = useRef<HTMLDivElement>(null);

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
    let raf = 0;
    let on = false;
    const overlays = () => [vignette.current, wash.current, lidTop.current, lidBottom.current];
    const frame = (t: number) => {
      const f = getDrunkFx();
      const E = f.e;
      if (E > 0.03) {
        on = true;
        const s = t / 1000;
        const m = f.motion;
        const H = f.heavy;
        const blur = 0.6 + E * 2.6 + H * 2.4;
        const hue = (Math.sin(s * 0.8) * E * 35 + Math.sin(s * 1.9) * H * 30) * m;
        el.style.filter = `blur(${blur.toFixed(2)}px) saturate(${(1 + E * 0.9 + H * 0.4).toFixed(2)}) contrast(${(1 + E * 0.15).toFixed(2)}) hue-rotate(${hue.toFixed(1)}deg)`;
        const rot = (Math.sin(s * 0.7) * E * 3.2 + Math.sin(s * 1.9) * H * 2) * m;
        const tx = Math.sin(s * 0.6) * E * 12 * m;
        const ty = Math.sin(s * 0.9 + 1) * E * 7 * m;
        el.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${(1.05 + E * 0.1).toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;

        // Heartbeat vignette: a double thump that speeds up as you get wasted.
        const bpm = 62 + H * 55;
        const ph = (s * bpm) / 60;
        const beat = Math.pow(Math.max(0, Math.sin((ph % 1) * Math.PI * 2 * 1.0)), 6) * 0.6 + Math.pow(Math.max(0, Math.sin(((ph + 0.28) % 1) * Math.PI * 2)), 8) * 0.4;
        const v = vignette.current;
        if (v) {
          v.style.display = "block";
          v.style.opacity = Math.min(1, E * 0.75 + H * 0.25 + beat * (0.12 + H * 0.25)).toFixed(3);
          v.style.transform = `scale(${(1 + beat * 0.03 * m).toFixed(3)})`;
        }
        const wsh = wash.current;
        if (wsh) {
          wsh.style.display = "block";
          wsh.style.opacity = (E * 0.22 + H * 0.12).toFixed(3);
          wsh.style.filter = `hue-rotate(${((s * 40) % 360).toFixed(0)}deg)`;
        }

        // Eyelids: they sag when you're wasted and blink slowly and deeply, more and more often.
        const lt = lidTop.current;
        const lb = lidBottom.current;
        if (lt && lb) {
          if (H > 0.02) {
            const period = 9 - 5.5 * H;
            const x = (s % period) / 1.4;
            const blink = x < 1 ? Math.sin(x * Math.PI) * (0.25 + 0.6 * H) : 0;
            const lid = Math.min(0.92, 0.12 * H + blink);
            lt.style.display = lb.style.display = "block";
            lt.style.transform = lb.style.transform = `scaleY(${lid.toFixed(3)})`;
          } else {
            lt.style.display = lb.style.display = "none";
          }
        }
      } else if (on) {
        on = false;
        el.style.filter = "";
        el.style.transform = "";
        overlays().forEach((o) => {
          if (o) o.style.display = "none";
        });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const els = overlays();
    return () => {
      cancelAnimationFrame(raf);
      el.style.filter = "";
      el.style.transform = "";
      els.forEach((o) => {
        if (o) o.style.display = "none";
      });
    };
  }, [targetRef]);

  const dark = b ? b.phase !== "wake" : false;
  const gain = b?.outcome === "win";
  const loss = b?.outcome === "lose";
  return (
    <>
      {/* Drunk screen layers. Under the HUD (z 10) so the buttons stay readable; driven straight from the frame loop above. */}
      <div ref={vignette} className="pointer-events-none absolute inset-0" style={{ display: "none", zIndex: 6, background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 38%, rgba(28,0,44,0.55) 72%, rgba(8,0,16,0.95) 100%)", willChange: "opacity, transform" }} />
      <div ref={wash} className="pointer-events-none absolute inset-0" style={{ display: "none", zIndex: 6, mixBlendMode: "screen", background: "radial-gradient(circle at 25% 30%, #ff3d9a 0%, transparent 45%), radial-gradient(circle at 78% 70%, #3dd6ff 0%, transparent 50%), radial-gradient(circle at 60% 20%, #ffd54a 0%, transparent 40%)" }} />
      <div ref={lidTop} className="pointer-events-none absolute left-0 right-0 top-0" style={{ display: "none", zIndex: 9, height: "52%", transformOrigin: "50% 0%", background: "linear-gradient(to bottom, #000 78%, rgba(0,0,0,0))" }} />
      <div ref={lidBottom} className="pointer-events-none absolute bottom-0 left-0 right-0" style={{ display: "none", zIndex: 9, height: "52%", transformOrigin: "50% 100%", background: "linear-gradient(to top, #000 78%, rgba(0,0,0,0))" }} />
      {b && (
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
      )}
    </>
  );
}
