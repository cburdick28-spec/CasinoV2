"use client";

import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarConfig } from "@/lib/avatar";
import { Aura, BackItem, Glasses, Hair, Hat, M, Neckwear, Shoe, TORSO_PROFILE, TopDetails, bottomSpec, headTop, topStyle } from "./AvatarParts";
import { SEAT_TOP } from "./Chair";

/** Torso profile (radius, height above the hips), turned into a smooth waist-chest-shoulder shape. */
function useTorsoGeometry() {
  return useMemo(() => new THREE.LatheGeometry(TORSO_PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), 32), []);
}

/* Body frame: origin at the soles, facing +z. The legs hang from the hip joint; everything above the hips
   (torso, arms, head and every item) is modelled in an "upper body" frame that sits UP metres higher. */
const HIP_Y = 0.9; // hip joint height, standing
const THIGH = 0.4; // hip to knee
const SHIN = 0.5; // knee to sole
const UP = 0.02;
const FLOOR_GAP = 0.004; // keeps the soles just above the floor so they never z-fight with it
/** Hip joint height when sitting: the thighs rest on the cushion (SEAT_TOP) and the shins hang to the floor. */
const SEAT_HIP = SEAT_TOP + 0.09;
const SEAT_DROP = SEAT_HIP - HIP_Y;
/** The thighs slope a few degrees down to the knees so the feet still reach the floor. */
const SIT_TILT = Math.asin((SEAT_HIP - SHIN) / THIGH);
const SIT_HIP = -(Math.PI / 2 - SIT_TILT);

/** World height (relative to the floor the avatar stands on) of the highest point of the head, hair and hat: name tags and chat bubbles float above it. */
export function avatarHeadTop(config: AvatarConfig, seated: boolean): number {
  return (seated ? SEAT_DROP : FLOOR_GAP) + UP + 1.62 + headTop(config);
}

type Bot = ReturnType<typeof bottomSpec>;

/** One leg in its hip frame: a thigh, then a knee joint that carries the shin and the shoe. */
function Leg({ s, bot, skin, shoe, accent, kneeRef }: { s: number; bot: Bot; skin: string; shoe: string; accent: string; kneeRef: RefObject<THREE.Group | null> }) {
  const rad = bot.rad;
  const taper = bot.crease ? 0 : 0.006; // suit trousers are cut straight so the crease sits flush
  const shinLen = SHIN - 0.075; // trouser hem stops just above the sole
  const skinProps = { c: skin, r: 0.6 } as const;
  return (
    <>
      {/* skin shows under shorts and the pant legs are always filled so a knee never looks hollow */}
      <mesh position={[0, -THIGH / 2, 0]}>
        <cylinderGeometry args={[0.068, 0.056, THIGH, 14]} />
        <M {...skinProps} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.068, 14, 12]} />
        <M {...skinProps} />
      </mesh>
      {bot.shorts ? (
        <>
          <mesh position={[0, -0.15, 0]}>
            <cylinderGeometry args={[rad + 0.006, rad + 0.016, 0.3, 18]} />
            <M c={bot.color} r={0.85} />
          </mesh>
          <mesh>
            <sphereGeometry args={[rad + 0.006, 16, 12]} />
            <M c={bot.color} r={0.85} />
          </mesh>
        </>
      ) : (
        <>
          <mesh>
            <sphereGeometry args={[rad + taper, 16, 12]} />
            <M c={bot.color} r={0.85} />
          </mesh>
          <mesh position={[0, -THIGH / 2, 0]}>
            <cylinderGeometry args={[rad + taper, rad, THIGH, 18]} />
            <M c={bot.color} r={0.85} />
          </mesh>
          {bot.pockets && (
            <mesh position={[s * (rad + 0.003), -0.2, 0.012]}>
              <boxGeometry args={[0.016, 0.12, 0.095]} />
              <M c={bot.color} r={0.9} />
            </mesh>
          )}
          {bot.crease && (
            <mesh position={[0, -THIGH / 2 + 0.01, rad + 0.0015]}>
              <boxGeometry args={[0.01, THIGH - 0.04, 0.004]} />
              <M c="#14161f" />
            </mesh>
          )}
        </>
      )}
      <group ref={kneeRef} position={[0, -THIGH, 0]}>
        <mesh position={[0, -(SHIN - 0.08) / 2, 0]}>
          <cylinderGeometry args={[0.056, 0.044, SHIN - 0.08, 14]} />
          <M {...skinProps} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.056, 14, 12]} />
          <M {...skinProps} />
        </mesh>
        {!bot.shorts && (
          <>
            <mesh>
              <sphereGeometry args={[rad, 16, 12]} />
              <M c={bot.color} r={0.85} />
            </mesh>
            <mesh position={[0, -shinLen / 2, 0]}>
              <cylinderGeometry args={[rad, rad - 0.008 * (bot.crease ? 0 : 1), shinLen, 18]} />
              <M c={bot.color} r={0.85} />
            </mesh>
            {bot.cuff && (
              <mesh position={[0, -shinLen + 0.012, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[rad - 0.003, 0.02, 8, 18]} />
                <M c="#e9e9ef" r={0.9} />
              </mesh>
            )}
            {bot.crease && (
              <mesh position={[0, -shinLen / 2, rad + 0.0015]}>
                <boxGeometry args={[0.01, shinLen - 0.01, 0.004]} />
                <M c="#14161f" />
              </mesh>
            )}
          </>
        )}
        <group position={[0, -SHIN, 0]}>
          <Shoe id={shoe} accent={accent} />
        </group>
      </group>
    </>
  );
}

type G = RefObject<THREE.Group | null>;

/** One arm in its shoulder frame: upper arm, then an elbow joint that carries the forearm, sleeve and hand. */
function Arm({ longSleeves, sleeve, metal, cuff, skin, elbowRef }: { longSleeves: boolean; sleeve: string; metal?: boolean; cuff?: string; skin: string; elbowRef: G }) {
  const skinProps = { c: skin, r: 0.6 } as const;
  const sleeveM = metal ? <M c={sleeve} m={1} r={0.12} /> : <M c={sleeve} r={0.8} />;
  return (
    <>
      <mesh position={[0, -0.13, 0]} castShadow>
        <capsuleGeometry args={[0.046, 0.166, 6, 12]} />
        <M {...skinProps} />
      </mesh>
      {/* short sleeves cover the upper arm only; long ones carry on over the elbow to the wrist */}
      {longSleeves ? (
        <mesh position={[0, -0.1275, 0]} castShadow>
          <capsuleGeometry args={[0.06, 0.165, 6, 12]} />
          {sleeveM}
        </mesh>
      ) : (
        <mesh position={[0, -0.11, 0]} castShadow>
          <capsuleGeometry args={[0.06, 0.13, 6, 12]} />
          {sleeveM}
        </mesh>
      )}
      <group ref={elbowRef} position={[0, -0.26, 0]}>
        <mesh>
          <sphereGeometry args={[longSleeves ? 0.06 : 0.046, 14, 12]} />
          {longSleeves ? sleeveM : <M {...skinProps} />}
        </mesh>
        <mesh position={[0, -0.125, 0]} castShadow>
          <capsuleGeometry args={[0.046, 0.19, 6, 12]} />
          <M {...skinProps} />
        </mesh>
        {longSleeves && (
          <mesh position={[0, -0.1, 0]}>
            <cylinderGeometry args={[0.06, 0.052, 0.2, 14]} />
            {sleeveM}
          </mesh>
        )}
        {longSleeves && cuff && (
          <mesh position={[0, -0.2, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.053, 0.013, 8, 16]} />
            <M c={cuff} r={0.7} />
          </mesh>
        )}
        <mesh position={[0, -0.275, 0]}>
          <sphereGeometry args={[0.056, 14, 12]} />
          <M {...skinProps} />
        </mesh>
      </group>
    </>
  );
}

/**
 * A ~1.8m tall player model, origin at the soles, facing +z. `walk` (0..1) swings the limbs. `seated` puts it on a chair
 * (see Chair.tsx): thighs resting on the cushion, shins down, hands resting on the thighs.
 */
export default function Avatar3D({ config, walk = 0, seated = false }: { config: AvatarConfig; walk?: number; seated?: boolean }) {
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const kneeL = useRef<THREE.Group>(null);
  const kneeR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const elbowL = useRef<THREE.Group>(null);
  const elbowR = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const t = useRef(0);
  const torso = useTorsoGeometry();

  useFrame((_, dt) => {
    t.current += dt * (4 + walk * 5);
    const sw = Math.sin(t.current) * 0.7 * walk;
    const set = (g: THREE.Group | null, x: number, z = 0) => {
      if (!g) return;
      g.rotation.x = x;
      g.rotation.z = z;
    };
    if (seated) {
      set(legL.current, SIT_HIP);
      set(legR.current, SIT_HIP);
      set(kneeL.current, -SIT_HIP);
      set(kneeR.current, -SIT_HIP);
      // forearms rest on the thighs
      set(armL.current, -0.4, 0.12);
      set(armR.current, -0.4, -0.12);
      set(elbowL.current, -0.6, 0.35);
      set(elbowR.current, -0.6, -0.35);
    } else {
      set(legL.current, sw);
      set(legR.current, -sw);
      // the knee bends on the backswing
      set(kneeL.current, Math.max(0, sw) * 1.1);
      set(kneeR.current, Math.max(0, -sw) * 1.1);
      // a little idle breathing sway in the arms
      const idle = Math.sin(t.current * 0.35) * 0.04 * (1 - walk);
      const aL = -sw + idle;
      const aR = sw - idle;
      set(armL.current, aL);
      set(armR.current, aR);
      set(elbowL.current, -(0.1 + Math.max(0, -aL) * 0.8));
      set(elbowR.current, -(0.1 + Math.max(0, -aR) * 0.8));
    }
    if (bodyRef.current) bodyRef.current.position.y = seated ? SEAT_DROP : FLOOR_GAP + Math.abs(Math.sin(t.current)) * 0.025 * walk;
  });

  const { skin, hair, shirt } = config;
  const top = topStyle(config);
  const bot = bottomSpec(config);
  const sleeveColor = top.sleeveColor ?? top.color;
  const skinM = { c: skin, r: 0.6 } as const;

  return (
    <group>
      <group ref={bodyRef} position={[0, seated ? SEAT_DROP : FLOOR_GAP, 0]}>
        {/* legs */}
        {[-1, 1].map((s) => (
          <group key={s} ref={s < 0 ? legL : legR} position={[s * 0.095, HIP_Y, 0]}>
            <Leg s={s} bot={bot} skin={skin} shoe={config.shoes} accent={shirt} kneeRef={s < 0 ? kneeL : kneeR} />
          </group>
        ))}
        {/* pelvis: fills the gap between the hip joints, and is what sits on the cushion. Kept inside the shirt hem so the two never z-fight */}
        <mesh position={[0, HIP_Y, 0]} scale={[1, 0.62, 0.76]} castShadow>
          <sphereGeometry args={[0.15, 24, 16]} />
          <M c={bot.color} r={0.85} />
        </mesh>
        {config.bottom === "slacks" || config.bottom === "cargo" ? (
          <group position={[0, HIP_Y - 0.013, 0]}>
            <mesh scale={[1, 1, 0.76]}>
              <cylinderGeometry args={[0.157, 0.155, 0.028, 26]} />
              <M c="#2b1d10" r={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.1215]}>
              <boxGeometry args={[0.04, 0.022, 0.008]} />
              <M c="#f2c14e" m={1} r={0.2} />
            </mesh>
          </group>
        ) : null}

        <group position={[0, UP, 0]}>
          {/* torso */}
          <mesh geometry={torso} position={[0, 0.88, 0]} scale={[top.flare, 1, top.flare * 0.74]} castShadow>
            {top.metal ? <M c={top.color} m={1} r={0.12} /> : <M c={top.color} r={config.top === "tux" ? 0.3 : 0.7} />}
          </mesh>
          <TopDetails a={config} />

          {/* arms */}
          {[-1, 1].map((s) => (
            <group key={s} ref={s < 0 ? armL : armR} position={[s * 0.27, 1.38, 0]}>
              <Arm longSleeves={top.longSleeves} sleeve={sleeveColor} metal={top.metal} cuff={top.cuff} skin={skin} elbowRef={s < 0 ? elbowL : elbowR} />
            </group>
          ))}

          {/* neck + head */}
          <mesh position={[0, 1.46, 0]}>
            <cylinderGeometry args={[0.058, 0.068, 0.11, 14]} />
            <M {...skinM} />
          </mesh>
          <group position={[0, 1.62, 0]}>
            <mesh scale={[1, 1.1, 1.02]} castShadow>
              <sphereGeometry args={[0.15, 28, 22]} />
              <M {...skinM} />
            </mesh>
            {[-1, 1].map((s) => (
              <group key={s}>
                <mesh position={[s * 0.147, -0.005, 0]} scale={[0.5, 1, 0.8]}>
                  <sphereGeometry args={[0.032, 10, 10]} />
                  <M {...skinM} />
                </mesh>
                {/* eyes sit almost flush with the face so glasses can rest in front of them */}
                <mesh position={[s * 0.055, 0.025, 0.128]} scale={[1, 1.05, 0.45]}>
                  <sphereGeometry args={[0.03, 14, 12]} />
                  <M c="#fbfbfd" r={0.3} />
                </mesh>
                <mesh position={[s * 0.055, 0.025, 0.138]} scale={[1, 1.1, 0.4]}>
                  <sphereGeometry args={[0.017, 12, 10]} />
                  <M c="#1f2433" r={0.15} />
                </mesh>
                <mesh position={[s * 0.052, 0.032, 0.1425]} scale={[1, 1, 0.5]}>
                  <sphereGeometry args={[0.005, 6, 6]} />
                  <M c="#ffffff" e="#ffffff" />
                </mesh>
                <mesh position={[s * 0.055, 0.075, 0.138]} rotation={[0, 0, s * -0.12]}>
                  <boxGeometry args={[0.05, 0.009, 0.012]} />
                  <M c={hair} r={0.9} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, -0.01, 0.152]} scale={[0.9, 1.2, 1]}>
              <sphereGeometry args={[0.02, 10, 10]} />
              <M {...skinM} />
            </mesh>
            <mesh position={[0, -0.063, 0.128]} rotation={[0.1, 0, Math.PI]}>
              <torusGeometry args={[0.035, 0.006, 6, 14, Math.PI]} />
              <M c="#7a2f35" r={0.5} />
            </mesh>
            <Hair style={config.hairStyle} color={hair} hat={config.hat} />
            <Hat id={config.hat} shirt={shirt} hair={config.hairStyle} />
            <Glasses id={config.glasses} />
          </group>

          <Neckwear id={config.neck} flare={top.flare} />
          <BackItem id={config.back} walk={walk} seated={seated} flare={top.flare} />
        </group>
      </group>
      <Aura id={config.aura} seated={seated} />
    </group>
  );
}
