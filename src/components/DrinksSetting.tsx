"use client";

import { useEffect, useState } from "react";
import { DRINKS_WARNING } from "@/lib/drinks";

const GOLD = "#ffd54a";

/** Tells the server what the player chose. Returns the saved value, or null if it failed. */
export async function saveDrinksSetting(on: boolean): Promise<boolean | null> {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(on ? { drinksEnabled: true, acknowledged: true } : { drinksEnabled: false }),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { drinksEnabled: boolean };
    return d.drinksEnabled;
  } catch {
    return null;
  }
}

/**
 * The popup shown before drinks can be turned on. Cancel is the default; turning them on needs the box ticked.
 * Used by the Settings tab and by the bar in the 3D casino, so both say exactly the same thing.
 */
export function DrinksWarningModal({ onCancel, onConfirm, busy = false }: { onCancel: () => void; onConfirm: () => void; busy?: boolean }) {
  const [ok, setOk] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={DRINKS_WARNING.title}
      className="absolute inset-0 flex items-center justify-center p-4"
      style={{ background: "rgba(8,4,12,0.78)", zIndex: 60, position: "fixed" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        style={{
          width: "min(520px, 100%)",
          maxHeight: "92vh",
          overflowY: "auto",
          background: "rgba(28,14,34,0.98)",
          border: `1px solid ${GOLD}`,
          borderRadius: 16,
          boxShadow: "0 18px 60px rgba(0,0,0,0.7)",
          padding: "22px 24px",
          color: "#fbefd5",
        }}
      >
        <div className="flex items-center gap-2" style={{ fontSize: 20, fontWeight: 800, color: GOLD }}>
          <span aria-hidden>{"\u26A0\uFE0F"}</span> {DRINKS_WARNING.title}
        </div>
        <ul style={{ marginTop: 12, display: "grid", gap: 10, fontSize: 14, lineHeight: 1.45, paddingLeft: 18, listStyle: "disc" }}>
          {DRINKS_WARNING.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 16, fontSize: 14, cursor: "pointer" }}>
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16 }} />
          <span>I have read this and I want to turn drinks on.</span>
        </label>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18, flexWrap: "wrap" }}>
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            style={{ padding: "9px 18px", borderRadius: 10, fontWeight: 700, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.08)", color: "#fbefd5" }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!ok || busy}
            onClick={onConfirm}
            style={{
              padding: "9px 18px",
              borderRadius: 10,
              fontWeight: 800,
              color: "#2a1630",
              background: "linear-gradient(#fff3cf,#ffd54a 55%,#ffb300)",
              opacity: !ok || busy ? 0.45 : 1,
              cursor: !ok || busy ? "not-allowed" : "pointer",
            }}
          >
            {DRINKS_WARNING.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The on/off row for the Settings tab. Off until the player turns it on, and turning it on shows the warning first. */
export default function DrinksSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setOn(!!d?.drinksEnabled))
      .catch(() => alive && setOn(false));
    return () => {
      alive = false;
    };
  }, []);

  const change = async (next: boolean) => {
    setBusy(true);
    setError("");
    const saved = await saveDrinksSetting(next);
    setBusy(false);
    setAsking(false);
    if (saved === null) setError("Could not save that, try again.");
    else setOn(saved);
  };

  return (
    <div className="panel p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-bold">{"\u{1F378}"} Drinks at the Gold Bar</h3>
          <p className="text-sm text-muted mt-1" style={{ maxWidth: 520 }}>
            Adds a bar to the 3D casino lobby. Cartoon drinks wobble your screen, and if you have too many you black out and wake up with a random result. Off by default.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!on}
          aria-label="Drinks at the Gold Bar"
          disabled={on === null || busy}
          onClick={() => (on ? void change(false) : setAsking(true))}
          style={{
            flexShrink: 0,
            width: 54,
            height: 30,
            borderRadius: 999,
            position: "relative",
            background: on ? "#3fa66b" : "rgba(255,255,255,0.18)",
            border: "1px solid rgba(255,255,255,0.25)",
            transition: "background .2s",
            opacity: on === null ? 0.5 : 1,
          }}
        >
          <span style={{ position: "absolute", top: 3, left: on ? 27 : 3, width: 22, height: 22, borderRadius: 999, background: "#fff", transition: "left .2s" }} />
        </button>
      </div>
      <p className="text-xs mt-3" style={{ color: on ? "#7df9a8" : "var(--muted, #b9a98a)" }}>
        {on === null ? "Loading..." : on ? "On. Turning it off puts you back to sober right away." : "Off."}
      </p>
      {error && <p className="text-xs mt-2" style={{ color: "#ff8a8a" }}>{error}</p>}
      {asking && <DrinksWarningModal busy={busy} onCancel={() => setAsking(false)} onConfirm={() => void change(true)} />}
    </div>
  );
}
