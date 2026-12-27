"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Halo } from "../walk/stations/common";
import { C, KitMeshes, kitCache } from "../walk/stations/kit";

/** Distance between tile centres and the size of the dark socket each tile sits in. */
const SPACING = 0.86;
const SOCKET = 0.78;
/** The cover block is 0.3 tall and rests on its socket (top at y = 0.005). */
const COVER_Y = 0.155;

/** The spiky mine: a dark ball with six glowing red spikes. Built once, shared by every tile. */
const mineKit = () =>
  kitCache("mines-mine", (k) => {
    k.sph(0.17, "#2a2f45", [0, 0, 0], { seg: 16 });
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const rot: [number, number, number] = [dz * Math.PI / 2, 0, -dx * Math.PI / 2 + (dy < 0 ? Math.PI : 0)];
      k.cone(0.06, 0.15, "#ff5470", [dx * 0.22, dy * 0.22, dz * 0.22], { rot, seg: 8, layer: "glow", i: 1.4 });
    }
    k.sph(0.05, "#ff9aa8", [0.06, 0.1, 0.12], { seg: 8, layer: "glow", i: 1.6 });
  });

interface MinesTileProps {
  index: number;
  position: [number, number];
  isRevealed: boolean;
  isMine: boolean;
  isDimmed: boolean;
  justRevealed: boolean;
  disabled: boolean;
  onReveal: (tile: number) => void;
}

/**
 * A single 3D mines tile. Renders a solid "cover" block while hidden, and
 * sinks/flips it away to expose either a glowing gem (safe) or a spiky mine
 * when the real server state says this tile has been revealed.
 */
function MinesTile({ index, position, isRevealed, isMine, isDimmed, justRevealed, disabled, onReveal }: MinesTileProps) {
  const coverRef = useRef<THREE.Group>(null);
  const contentRef = useRef<THREE.Group>(null);
  const gemMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const flashHaloRef = useRef<THREE.Sprite>(null);
  const progress = useRef(0);
  const flashRef = useRef(0);

  const open = isRevealed || isMine;

  useFrame((_, delta) => {
    const target = open ? 1 : 0;
    progress.current += (target - progress.current) * Math.min(1, delta * 7);

    if (coverRef.current) {
      coverRef.current.position.y = COVER_Y - progress.current * 0.5;
      coverRef.current.rotation.x = progress.current * (Math.PI / 2.1);
      // flips and shrinks away, so no flipped slab is left standing in the socket
      coverRef.current.scale.setScalar(Math.max(0.0001, 1 - progress.current));
    }

    if (contentRef.current) {
      const s = progress.current;
      contentRef.current.scale.setScalar(s);
      contentRef.current.position.y = 0.26 + Math.sin(progress.current * Math.PI) * 0.08;
      if (isMine) contentRef.current.rotation.y += delta * 1.6;
      else contentRef.current.rotation.y += delta * 0.8;
    }

    flashRef.current = justRevealed ? Math.min(1, flashRef.current + delta * 10) : Math.max(0, flashRef.current - delta * 4);

    if (gemMatRef.current) gemMatRef.current.emissiveIntensity = 0.7 + flashRef.current * 0.8;
    // a fresh reveal pops a halo (a sprite, not a real light: a light per tile would recompile every shader)
    if (flashHaloRef.current) flashHaloRef.current.scale.setScalar(0.9 + flashRef.current * 1.1);
  });

  const [x, z] = position;

  return (
    <group
      position={[x, 0, z]}
      onPointerOver={(e) => {
        if (disabled || isRevealed || isMine) return;
        e.stopPropagation();
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        document.body.style.cursor = "auto";
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled && !isRevealed && !isMine) onReveal(index);
      }}
    >
      {/* socket the tile sits in */}
      <mesh position={[0, -0.02, 0]} receiveShadow>
        <boxGeometry args={[SOCKET, 0.05, SOCKET]} />
        <meshStandardMaterial color="#05060f" />
      </mesh>

      {/* cover block — solid while hidden, sinks/flips away on reveal */}
      <group ref={coverRef} position={[0, COVER_Y, 0]}>
        {/* lighter cap on the top face */}
        <mesh position={[0, 0.158, 0]}>
          <boxGeometry args={[0.5, 0.016, 0.5]} />
          <meshStandardMaterial
            color={isDimmed ? "#1b2038" : "#4a62a8"}
            emissive={isDimmed ? "#000000" : "#26357a"}
            emissiveIntensity={0.5}
            transparent={isDimmed}
            opacity={isDimmed ? 0.32 : 1}
            roughness={0.45}
            metalness={0.2}
          />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[0.72, 0.3, 0.72]} />
          <meshStandardMaterial
            color={isDimmed ? "#161a2e" : "#2a3a6a"}
            emissive={isDimmed ? "#000000" : "#16214d"}
            emissiveIntensity={0.45}
            transparent
            opacity={isDimmed ? 0.32 : 1}
            roughness={0.5}
            metalness={0.2}
          />
        </mesh>
      </group>

      {/* revealed content: gem (safe) or mine */}
      <group ref={contentRef} position={[0, 0.26, 0]} scale={0}>
        {isMine ? (
          <group>
            <KitMeshes built={mineKit()} />
            <Halo spriteRef={flashHaloRef} position={[0, 0.05, 0]} size={1} color="#ff5470" opacity={0.5} />
          </group>
        ) : (
          <mesh castShadow>
            <octahedronGeometry args={[0.2, 0]} />
            <meshStandardMaterial ref={gemMatRef} color="#34d399" emissive="#0d7a53" emissiveIntensity={0.7} roughness={0.2} metalness={0.3} />
          </mesh>
        )}
      </group>
    </group>
  );
}

export default function MinesScene3D({
  gridSize,
  cols = 5,
  revealed,
  mines,
  flashTile,
  disabled,
  onReveal,
  frame = false,
}: {
  gridSize: number;
  cols?: number;
  revealed: number[];
  mines: number[] | null;
  flashTile: number | null;
  disabled: boolean;
  onReveal: (tile: number) => void;
  /** Draw a console housing sized to the grid instead of the plain 6 x 6 floor (the in-world machine uses this). */
  frame?: boolean;
}) {
  const rowCount = Math.ceil(gridSize / cols);
  const housing = kitCache(`mines-housing-${cols}-${rowCount}`, (k) => {
    const w = (cols - 1) * SPACING + SOCKET + 0.5;
    const d = (rowCount - 1) * SPACING + SOCKET + 0.5;
    k.box(w, 0.16, d, "#134a5a", [0, -0.12, 0], { r: 0.06 });
    // glowing under-edge, like the station's own console
    k.box(w + 0.08, 0.04, d + 0.08, C.cyan, [0, -0.19, 0], { r: 0.015, layer: "glow", i: 1.3 });
    // raised lip around the tile field
    const lip = "#1f6a80";
    k.box(w - 0.06, 0.04, 0.1, lip, [0, -0.045, -(d / 2) + 0.08], { r: 0.015 });
    k.box(w - 0.06, 0.04, 0.1, lip, [0, -0.045, d / 2 - 0.08], { r: 0.015 });
    k.box(0.1, 0.04, d - 0.06, lip, [-(w / 2) + 0.08, -0.045, 0], { r: 0.015 });
    k.box(0.1, 0.04, d - 0.06, lip, [w / 2 - 0.08, -0.045, 0], { r: 0.015 });
  });
  const positions = useMemo(() => {
    const spacing = SPACING;
    const rows = Math.ceil(gridSize / cols);
    const arr: [number, number][] = [];
    for (let i = 0; i < gridSize; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      arr.push([(col - (cols - 1) / 2) * spacing, (row - (rows - 1) / 2) * spacing]);
    }
    return arr;
  }, [gridSize, cols]);

  return (
    <group>
      {frame ? (
        <KitMeshes built={housing} />
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.08, 0]} receiveShadow>
          <planeGeometry args={[6, 6]} />
          <meshStandardMaterial color="#0a0d1f" />
        </mesh>
      )}
      {positions.map(([x, z], i) => {
        const isRevealed = revealed.includes(i);
        const isMine = !!mines?.includes(i);
        const isDimmed = !!mines && !isRevealed && !isMine;
        return (
          <MinesTile
            key={i}
            index={i}
            position={[x, z]}
            isRevealed={isRevealed}
            isMine={isMine}
            isDimmed={isDimmed}
            justRevealed={flashTile === i}
            disabled={disabled}
            onReveal={onReveal}
          />
        );
      })}
    </group>
  );
}
