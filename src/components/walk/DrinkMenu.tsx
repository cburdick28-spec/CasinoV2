"use client";

import { useCallback, useEffect, useState } from "react";
import { BLACKOUT_AT, type Drink } from "@/lib/drinks";
import { DrinksWarningModal, saveDrinksSetting } from "@/components/DrinksSetting";
import { useUser } from "@/lib/UserContext";
import { getBuzz, setBuzz, startBlackout } from "./drunk";

const GOLD = "#ffd54a";

interface Menu {
  enabled: boolean;
  buzz: number;
  money: number;
  menu: Drink[];
}

function meterColor(p: number) {
  return p < 0.5 ? "#3fa66b" : p < 0.8 ? "#f0b429" : "#e0553a";
}

/** The Gold Bar's menu. Off until switched on in Settings; the server prices everything and decides any blackout. */
export default function DrinkMenu({ onClose }: { onClose: () => void }) {
  const { refresh } = useUser();
  const [data, setData] = useState<Menu | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [buzz, setLocalBuzz] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/drinks", { cache: "no-store" });
      const d = (await res.json()) as Menu & { error?: string };
      if (!res.ok) throw new Error(d.error || "Could not reach the bar");
      setData(d);
      if (d.enabled) setBuzz(d.buzz);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the bar");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // the meter drifts down on the same schedule the server uses
  useEffect(() => {
    const id = setInterval(() => setLocalBuzz(getBuzz()), 400);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !asking) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, asking]);

  const order = async (drink: Drink) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/drinks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ drinkId: drink.id }) });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "The bartender shrugs");
        if (res.status === 403) void load();
        return;
      }
      if (d.blackout) {
        onClose();
        startBlackout(d.blackout, () => void refresh());
        return;
      }
      setBuzz(d.buzz);
      setLocalBuzz(d.buzz);
      setData((m) => (m ? { ...m, money: d.money, buzz: d.buzz } : m));
      setNote(drink.buzz < 0 ? `${drink.name}. Feeling clearer.` : d.buzz >= BLACKOUT_AT * 0.75 ? `${drink.name}. The room is getting wobbly...` : `${drink.name}. Cheers!`);
      void refresh();
    } catch {
      setError("Could not reach the bar");
    } finally {
      setBusy(false);
    }
  };

  const turnOn = async () => {
    setBusy(true);
    const saved = await saveDrinksSetting(true);
    setBusy(false);
    setAsking(false);
    if (saved) void load();
    else setError("Could not turn drinks on, try again");
  };

  const p = Math.min(1, buzz / BLACKOUT_AT);

  return (
    <div
      className="absolute inset-0 flex items-center justify-center p-3"
      style={{ background: "rgba(10,5,14,0.7)", zIndex: 40 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label="The Gold Bar"
        style={{
          width: "min(640px, 100%)",
          maxHeight: "94%",
          overflowY: "auto",
          background: "rgba(28,14,34,0.97)",
          border: `1px solid ${GOLD}`,
          borderRadius: 16,
          boxShadow: "0 18px 60px rgba(0,0,0,0.7)",
          padding: "18px 20px",
          color: "#fbefd5",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div style={{ fontSize: 22, fontWeight: 900, color: GOLD, letterSpacing: "0.04em" }}>{"\u{1F378}"} THE GOLD BAR</div>
            <div style={{ fontSize: 12, opacity: 0.75 }}>Cartoon drinks, play money. Push your luck at your own risk.</div>
          </div>
          <button type="button" onClick={onClose} style={{ padding: "6px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.08)", fontWeight: 700 }}>
            Close (Esc)
          </button>
        </div>

        {!data && !error && <div style={{ padding: 24, textAlign: "center", opacity: 0.7 }}>The bartender is polishing a glass...</div>}
        {error && !data && <div style={{ padding: 16, color: "#ff8a8a" }}>{error}</div>}

        {data && !data.enabled && (
          <div style={{ marginTop: 16, padding: 16, borderRadius: 12, background: "rgba(255,255,255,0.06)", textAlign: "center" }}>
            <div style={{ fontWeight: 800, fontSize: 16 }}>Drinks are turned off</div>
            <p style={{ fontSize: 13, opacity: 0.85, margin: "8px 0 14px" }}>
              This is an optional feature. You can switch it on here or in Profile, Settings. You will see a short warning first.
            </p>
            <button
              type="button"
              onClick={() => setAsking(true)}
              style={{ padding: "10px 22px", borderRadius: 12, fontWeight: 800, color: "#2a1630", background: "linear-gradient(#fff3cf,#ffd54a 55%,#ffb300)" }}
            >
              Turn on drinks...
            </button>
          </div>
        )}

        {data?.enabled && (
          <>
            <div style={{ marginTop: 14 }}>
              <div className="flex justify-between" style={{ fontSize: 12, marginBottom: 4 }}>
                <span>Buzz</span>
                <span style={{ opacity: 0.8 }}>{p >= 0.75 ? "One more strong one could black you out" : p >= 0.4 ? "Feeling it" : "Sober-ish"}</span>
              </div>
              <div style={{ height: 12, borderRadius: 999, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
                <div style={{ width: `${Math.round(p * 100)}%`, height: "100%", background: meterColor(p), transition: "width .4s, background .4s" }} />
              </div>
              <div style={{ fontSize: 11, opacity: 0.65, marginTop: 6 }}>
                Reach 100 and you black out and wake up on the lobby bench. A random result: you might find chips, lose some, or nothing. The odds are against you, and more drinks in one go means a bigger swing. Water clears your head.
              </div>
            </div>

            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10, marginTop: 14 }}>
              {data.menu.map((d) => {
                const poor = data.money < d.price;
                return (
                  <button
                    key={d.id}
                    type="button"
                    disabled={busy || poor}
                    onClick={() => void order(d)}
                    style={{
                      textAlign: "left",
                      padding: 12,
                      borderRadius: 12,
                      background: "rgba(255,255,255,0.06)",
                      border: `1px solid ${d.buzz < 0 ? "rgba(125,249,255,0.5)" : "rgba(255,213,74,0.35)"}`,
                      color: "#fbefd5",
                      opacity: poor ? 0.45 : 1,
                      cursor: busy || poor ? "not-allowed" : "pointer",
                    }}
                  >
                    <div style={{ fontSize: 26 }}>{d.emoji}</div>
                    <div style={{ fontWeight: 800 }}>{d.name}</div>
                    <div style={{ fontSize: 12, opacity: 0.75, minHeight: 32 }}>{d.blurb}</div>
                    <div className="flex justify-between" style={{ marginTop: 6, fontSize: 13 }}>
                      <b style={{ color: GOLD }}>${d.price.toLocaleString()}</b>
                      <span style={{ color: d.buzz < 0 ? "#7df9ff" : "#ffb08a" }}>{d.buzz < 0 ? `${d.buzz} buzz` : `+${d.buzz} buzz`}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 10, fontSize: 13, minHeight: 18 }}>
              {note && !error && <span style={{ color: "#b8ffd2" }}>{note}</span>}
              {error && <span style={{ color: "#ff8a8a" }}>{error}</span>}
              <span style={{ float: "right", opacity: 0.8 }}>Chips: ${Math.floor(data.money).toLocaleString()}</span>
            </div>
          </>
        )}
      </div>
      {asking && <DrinksWarningModal busy={busy} onCancel={() => setAsking(false)} onConfirm={() => void turnOn()} />}
    </div>
  );
}
