"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useUser } from "@/lib/UserContext";
import {
  CLOTHING,
  CATALOG,
  DEFAULT_AVATAR,
  type Deal,
  HAIR_COLORS,
  ITEM_BY_ID,
  RARITY_COLOR,
  SKIN_TONES,
  SLOTS,
  itemsFor,
  rarityOf,
  sanitizeAvatar,
  unownedEquipped,
  type AvatarConfig,
  type ShopItem,
  type Slot,
} from "@/lib/avatar";
import Avatar3D from "./Avatar3D";
import { AVATAR_SAVED_EVENT } from "./LocalAvatar";

const GOLD = "#f2c14e";
/** Turntable state shared between the drag handlers (DOM) and the preview's frame loop (a separate React tree). */
const spin = { yaw: 0.45, dragging: false };
type Tab = Slot | "body" | "deals";
const TABS: { id: Tab; label: string }[] = [{ id: "body", label: "Body" }, { id: "deals", label: "Daily deals" }, ...SLOTS.map((s) => ({ id: s.slot as Tab, label: s.label }))];
const HEAD_TABS: Tab[] = ["hairStyle", "hat", "glasses", "neck"];
const money = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n.toLocaleString());

/** Turntable preview: drag to spin, it eases toward the head when you browse head items. */
function Preview3D({ config, closeUp }: { config: AvatarConfig; closeUp: boolean }) {
  return (
    <Canvas camera={{ fov: 32, position: [0, 1.05, 4.5] }} dpr={[1, 1.75]} gl={{ antialias: true }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#1b1226"]} />
      <hemisphereLight args={["#ffe9c9", "#2a1a3a", 1.1]} />
      <directionalLight position={[2.5, 4, 3]} intensity={2.2} />
      <directionalLight position={[-3, 2, -2]} intensity={1.1} color="#8fb4ff" />
      <pointLight position={[0, 0.5, 1.6]} intensity={2} color="#ffd27a" distance={5} />
      <Rig closeUp={closeUp}>
        <Avatar3D config={config} />
      </Rig>
      <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[0.9, 48]} />
        <meshStandardMaterial color="#2d1d3f" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.88, 0.93, 64]} />
        <meshBasicMaterial color={GOLD} />
      </mesh>
    </Canvas>
  );
}

function Rig({ closeUp, children }: { closeUp: boolean; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const look = useRef(new THREE.Vector3(0, 0.98, 0));
  useFrame(({ camera }, dt) => {
    if (!spin.dragging) spin.yaw += dt * 0.5;
    if (g.current) g.current.rotation.y = spin.yaw;
    const k = 1 - Math.exp(-dt * 5);
    const tx = closeUp ? 1.62 : 0.98;
    const tz = closeUp ? 2.3 : 4.5;
    const ty = closeUp ? 1.68 : 1.05;
    camera.position.y += (ty - camera.position.y) * k;
    camera.position.z += (tz - camera.position.z) * k;
    look.current.y += (tx - look.current.y) * k;
    camera.lookAt(look.current);
  });
  return <group ref={g}>{children}</group>;
}

function Swatches({ colors, value, onPick, label }: { colors: string[]; value: string; onPick: (c: string) => void; label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
      <span style={{ width: 56, fontSize: 12, opacity: 0.75 }}>{label}</span>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(c)}
          aria-label={`${label} ${c}`}
          style={{
            width: 24,
            height: 24,
            borderRadius: "50%",
            background: c,
            padding: 0,
            cursor: "pointer",
            border: value === c ? `2.5px solid ${GOLD}` : "2px solid rgba(255,255,255,0.25)",
          }}
        />
      ))}
    </div>
  );
}

export default function AvatarEditor({ onClose }: { onClose: () => void }) {
  const { refresh } = useUser();
  const [a, setA] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [balance, setBalance] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("body");
  const [status, setStatus] = useState<"loading" | "idle" | "saving">("loading");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const drag = useRef<{ x: number } | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/shop", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!live) return;
        if (d) {
          setOwned(new Set<string>(d.owned));
          setBalance(d.money);
          setA(sanitizeAvatar(d.avatar));
          setDeals(d.deals ?? []);
          setEndsAt(d.dealsEndAt ?? 0);
        } else setNotice({ text: "Log in to customize your avatar.", bad: true });
        setStatus("idle");
      })
      .catch(() => live && setStatus("idle"));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    // Debug hook (same spirit as window.__casino on /floor?debug=1) so screenshots can freeze the turntable.
    if (new URLSearchParams(window.location.search).has("debug")) (window as unknown as { __avatarSpin?: typeof spin }).__avatarSpin = spin;
    if (document.pointerLockElement) document.exitPointerLock();
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") onClose();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const set = useCallback(<K extends keyof AvatarConfig>(k: K, v: AvatarConfig[K]) => setA((p) => ({ ...p, [k]: v })), []);
  const isOwned = (it: ShopItem) => it.price === 0 || owned.has(it.id);
  const dealById = useMemo(() => new Map(deals.map((d) => [d.id, d])), [deals]);
  const priceOf = (it: ShopItem) => dealById.get(it.id)?.price ?? it.price;
  const missing = useMemo(() => unownedEquipped(a, owned), [a, owned]);
  const total = missing.reduce((n, it) => n + priceOf(it), 0);
  const left = Math.max(0, endsAt - now);
  const resetsIn = `${Math.floor(left / 3_600_000)}h ${Math.floor((left % 3_600_000) / 60_000)}m`;

  const buy = async (it: ShopItem) => {
    setBuying(it.id);
    setNotice(null);
    try {
      const r = await fetch("/api/shop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: it.id, price: priceOf(it) }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        if (d?.deals) {
          setDeals(d.deals);
          setEndsAt(d.dealsEndAt ?? 0);
        }
        throw new Error(d?.error || "Purchase failed");
      }
      setOwned(new Set<string>(d.owned));
      setBalance(d.money);
      set(it.slot, it.id);
      setNotice({ text: `Bought ${it.name}!` });
      void refresh();
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : "Purchase failed", bad: true });
    } finally {
      setBuying(null);
    }
  };

  const save = async () => {
    setStatus("saving");
    try {
      const r = await fetch("/api/avatar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ avatar: a }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || "Could not save");
      window.dispatchEvent(new CustomEvent(AVATAR_SAVED_EVENT, { detail: d.avatar }));
      onClose();
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : "Could not save", bad: true });
      setStatus("idle");
    }
  };

  const items: ShopItem[] = tab === "body" ? [] : tab === "deals" ? deals.map((d) => CATALOG.find((c) => c.id === d.id)!).filter(Boolean) : itemsFor(tab);
  const gridTab = tab !== "body";

  return (
    <div data-avatar-editor className="absolute inset-0 z-40 flex items-center justify-center" style={{ background: "rgba(10,6,14,0.72)", pointerEvents: "auto" }} onPointerDown={(e) => e.stopPropagation()}>
      <div
        style={{
          background: "rgba(28,18,34,0.97)",
          border: `1px solid ${GOLD}`,
          borderRadius: 16,
          padding: 14,
          display: "flex",
          gap: 16,
          color: "#f5ecd8",
          width: "min(920px, 96%)",
          height: "min(580px, 94%)",
          overflow: "hidden",
        }}
        className="avatar-shop"
      >
        {/* preview */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "0 0 270px", minWidth: 0 }} className="avatar-shop-preview">
          <div
            style={{ flex: 1, minHeight: 200, borderRadius: 12, overflow: "hidden", cursor: "grab", border: "1px solid rgba(255,255,255,0.12)" }}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX };
              spin.dragging = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              spin.yaw += (e.clientX - drag.current.x) * 0.012;
              drag.current.x = e.clientX;
            }}
            onPointerUp={() => {
              drag.current = null;
              spin.dragging = false;
            }}
          >
            <Preview3D config={a} closeUp={HEAD_TABS.includes(tab)} />
          </div>
          <div style={{ fontSize: 11, opacity: 0.6, textAlign: "center" }}>Drag to rotate</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
            <span style={{ opacity: 0.75 }}>Your balance</span>
            <b style={{ color: GOLD }}>{balance === null ? "…" : `$${money(balance)}`}</b>
          </div>
        </div>

        {/* shop */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontWeight: 800, fontSize: 17, color: GOLD }}>Avatar shop</div>
            <button type="button" onClick={() => setA(DEFAULT_AVATAR)} style={{ fontSize: 12, opacity: 0.7, background: "none", border: "none", color: "inherit", cursor: "pointer" }}>
              Reset outfit
            </button>
          </div>

          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  padding: "5px 12px",
                  borderRadius: 14,
                  fontSize: 12,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: tab === t.id ? GOLD : "rgba(255,255,255,0.08)",
                  color: tab === t.id ? "#1a1230" : "#f5ecd8",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div style={{ overflowY: "auto", minHeight: 0, flex: 1, display: "flex", flexDirection: "column", gap: 10, paddingRight: 2 }}>
            {tab === "body" && <Swatches label="Skin" colors={SKIN_TONES} value={a.skin} onPick={(c) => set("skin", c)} />}
            {tab === "hairStyle" && <Swatches label="Colour" colors={HAIR_COLORS} value={a.hair} onPick={(c) => set("hair", c)} />}
            {(tab === "top" || tab === "hat") && <Swatches label={tab === "hat" ? "Cap colour" : "Colour"} colors={CLOTHING} value={a.shirt} onPick={(c) => set("shirt", c)} />}
            {tab === "bottom" && <Swatches label="Colour" colors={CLOTHING} value={a.pants} onPick={(c) => set("pants", c)} />}
            {tab === "body" && <div style={{ fontSize: 12, opacity: 0.65 }}>Pick a skin tone, then browse the tabs for clothes and accessories. Free starter items are unlocked; everything else is bought with your winnings.</div>}

            {tab === "deals" && <div style={{ fontSize: 12, color: "#ffd88a" }}>Four items are discounted every day. New deals in {resetsIn}.</div>}
            {gridTab && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))", gap: 8 }}>
                {items.map((it) => {
                  const equipped = a[it.slot] === it.id;
                  const have = isOwned(it);
                  const col = RARITY_COLOR[rarityOf(it.price)];
                  const price = priceOf(it);
                  const deal = dealById.get(it.id);
                  const afford = balance !== null && balance >= price;
                  return (
                    <div
                      key={it.id}
                      onClick={() => set(it.slot, it.id)}
                      style={{
                        borderRadius: 10,
                        padding: "8px 8px 8px",
                        cursor: "pointer",
                        background: equipped ? "rgba(242,193,78,0.14)" : "rgba(255,255,255,0.06)",
                        border: equipped ? `2px solid ${GOLD}` : `1px solid ${col}55`,
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 13, lineHeight: 1.15 }}>{it.name}</div>
                      <div style={{ fontSize: 11, color: col, fontWeight: 700, textTransform: "capitalize", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        {rarityOf(it.price)}
                        {deal && !have && (
                          <span style={{ background: "#e0243a", color: "#fff", borderRadius: 6, padding: "0 5px", fontSize: 10 }}>-{Math.round(deal.off * 100)}%</span>
                        )}
                      </div>
                      {have ? (
                        <div style={{ fontSize: 12, opacity: 0.8 }}>{equipped ? "Wearing" : it.price === 0 ? "Free" : "Owned"}</div>
                      ) : (
                        <button
                          type="button"
                          disabled={!afford || buying === it.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void buy(it);
                          }}
                          style={{
                            padding: "4px 6px",
                            borderRadius: 8,
                            border: "none",
                            fontWeight: 800,
                            fontSize: 12,
                            cursor: afford ? "pointer" : "not-allowed",
                            background: afford ? GOLD : "rgba(255,255,255,0.12)",
                            color: afford ? "#1a1230" : "#f5ecd899",
                          }}
                        >
                          {buying === it.id ? "Buying…" : (
                            <>
                              {deal && <s style={{ opacity: 0.55, marginRight: 5, fontWeight: 600 }}>${money(it.price)}</s>}
                              Buy ${money(price)}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {notice && <div style={{ fontSize: 12, color: notice.bad ? "#ff8a8a" : "#7be0a1" }}>{notice.text}</div>}
          {missing.length > 0 && (
            <div style={{ fontSize: 12, color: "#ffd88a" }}>
              Trying on {missing.map((m) => ITEM_BY_ID[m.id].name).join(", ")}. Buy {missing.length > 1 ? "them" : "it"} (${money(total)}) to keep it.
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={save}
              disabled={status !== "idle" || missing.length > 0}
              style={{ flex: 1, padding: "9px 14px", borderRadius: 18, fontWeight: 800, border: "none", cursor: missing.length ? "not-allowed" : "pointer", background: GOLD, color: "#1a1230", opacity: status !== "idle" || missing.length > 0 ? 0.5 : 1 }}
            >
              {status === "saving" ? "Saving…" : "Save outfit"}
            </button>
            <button type="button" onClick={onClose} style={{ padding: "9px 14px", borderRadius: 18, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "inherit" }}>
              Close
            </button>
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 720px), (max-height: 520px) { .avatar-shop { flex-direction: row !important; padding: 8px !important; gap: 8px !important; } .avatar-shop-preview { flex: 0 0 34% !important; } }`}</style>
    </div>
  );
}
