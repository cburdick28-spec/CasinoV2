"use client";

import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ACESFilmicToneMapping } from "three";
import { GAMES } from "@/lib/gameList";
import HUD from "./HUD";
import PlayerController from "./PlayerController";
import Rooms from "./Rooms";
import Stations from "./Stations";
import Wardrobes from "./Wardrobes";
import { SPAWN, EYE_HEIGHT, WARDROBE_SLUG, DRINK_BAR_SLUG } from "./world";
import { isFullscreen, requestFs, takeFloorFullscreen } from "@/lib/floorFullscreen";
import { enterFocus, getFocus } from "./inworld";
import { dispatchKey } from "./games/bridge";
import { isInWorldGame } from "./games";
import { ActiveController, ActiveStage } from "./games/ActiveGame";
import RemotePlayers from "./online/RemotePlayers";
import LocalAvatar from "./online/LocalAvatar";
import AvatarEditor from "./online/AvatarEditor";
import DrinkMenu from "./DrinkMenu";
import DrinkEffects from "./DrinkEffects";
import DrunkFx from "./DrunkFx";
import ChatBox from "./online/ChatBox";
import { usePresenceSync } from "./online/presence";
import { useUser } from "@/lib/UserContext";

const BG = "#1a0f1c";

const SHORT_QUERY = "(max-height: 620px)";
const subscribeShort = (cb: () => void) => {
  const mq = window.matchMedia(SHORT_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export default function CasinoWalk() {
  // Phones in landscape: the site header would leave only a sliver of the casino visible, so fill the whole screen.
  const compact = useSyncExternalStore(subscribeShort, () => window.matchMedia(SHORT_QUERY).matches, () => false);
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [bar, setBar] = useState(false);
  const canvasWrap = useRef<HTMLDivElement>(null);
  const { user } = useUser();
  usePresenceSync(!!user);

  // Arrived by clicking "3D Floor": the click already took the page fullscreen, so move that onto this view.
  // If the browser refuses (no recent gesture), the first click inside the view does it instead.
  const wantFs = useRef(false);
  useEffect(() => {
    if (!takeFloorFullscreen()) return;
    const el = wrapRef.current;
    if (!el) return;
    void requestFs(el).then((ok) => {
      if (ok) return;
      wantFs.current = true;
      if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {});
    });
  }, []);
  const onInteract = useCallback(
    (slug: string) => {
      if (slug === WARDROBE_SLUG) {
        if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
        setEditing(true);
        return;
      }
      if (slug === DRINK_BAR_SLUG) {
        if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
        setBar(true);
        return;
      }
      // Games are played right here in the 3D world: the first E sits you down, then the game takes the keys.
      if (isInWorldGame(slug)) {
        if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
        if (getFocus() !== slug) enterFocus(slug);
        else dispatchKey("KeyE");
        return;
      }
      if (busy.current) return;
      busy.current = true;
      const game = GAMES.find((g) => g.slug === slug);
      setLeaving(game ? `${game.emoji} ${game.name}` : slug);
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => router.push(`/games/${slug}`), 450);
    },
    [router]
  );

  return (
    <div
      ref={wrapRef}
      onPointerDownCapture={() => {
        if (wantFs.current && !isFullscreen() && wrapRef.current) {
          wantFs.current = false;
          void requestFs(wrapRef.current);
        }
      }}
      className="relative w-full overflow-hidden"
      style={
        compact
          ? { position: "fixed", inset: 0, zIndex: 60, height: "100dvh", background: BG, touchAction: "none" }
          : {
              height: "calc(100vh - 140px)",
              minHeight: 520,
              borderRadius: 18,
              background: BG,
              border: "1px solid var(--border)",
              touchAction: "none",
            }
      }
    >
      <div ref={canvasWrap} className="absolute inset-0" style={{ transformOrigin: "50% 50%" }}>
      <Canvas
        dpr={[1, 1.5]}
        shadows={false}
        gl={{ antialias: true, toneMapping: ACESFilmicToneMapping }}
        camera={{ fov: 70, near: 0.1, far: 200, position: [SPAWN.x, EYE_HEIGHT, SPAWN.z] }}
      >
        <color attach="background" args={[BG]} />
        <fog attach="fog" args={[BG, 18, 60]} />
        <ambientLight intensity={0.22} color="#cfd8ff" />
        <hemisphereLight args={["#ffd9b0", "#2a1822", 0.3]} />
        <Suspense fallback={null}>
          <Rooms />
          <Stations />
          <Wardrobes />
          <ActiveStage />
          <RemotePlayers />
          <LocalAvatar />
        </Suspense>
        <PlayerController onInteract={onInteract} />
        <EffectComposer multisampling={0}>
          <DrunkFx />
          <Bloom intensity={0.28} luminanceThreshold={1.05} luminanceSmoothing={0.2} mipmapBlur />
          <Vignette eskil={false} offset={0.3} darkness={0.65} />
        </EffectComposer>
      </Canvas>
      </div>

      {compact && (
        <button
          type="button"
          onClick={() => router.push("/")}
          className="absolute z-30"
          style={{ left: 12, top: 54, padding: "5px 11px", borderRadius: 16, fontSize: 12, fontWeight: 700, color: "#f5ecd8", background: "rgba(20,12,26,0.8)", border: "1px solid rgba(255,255,255,0.25)" }}
        >
          Exit casino
        </button>
      )}
      <ActiveController />
      {user && <DrinkEffects targetRef={canvasWrap} />}
      <HUD containerRef={wrapRef} onInteract={onInteract} onAvatar={() => setEditing(true)} />
      {user && <ChatBox compact={compact} />}
      {editing && <AvatarEditor onClose={() => setEditing(false)} />}
      {bar && user && <DrinkMenu onClose={() => setBar(false)} />}

      <div
        className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center"
        style={{
          background: BG,
          opacity: leaving ? 1 : 0,
          transition: "opacity .4s ease",
        }}
      >
        {leaving && (
          <div className="text-center">
            <div className="font-extrabold" style={{ fontSize: 28, color: "#ffd54a" }}>
              Walking to {leaving}...
            </div>
            <div className="mt-2 text-sm" style={{ color: "#c9b79a" }}>
              Hold on to your chips
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
