"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BlendFunction, Effect } from "postprocessing";
import { Uniform } from "three";
import { getDrunkFx } from "./drunk";

/**
 * The part of being drunk that has to happen inside the picture: the whole frame wobbles like it's underwater, bows
 * in and out, and splits into a colour-fringed double image that drifts apart as you get wasted. It sits first in the
 * post chain so bloom and the vignette act on the already-smeared image.
 */
const FRAG = /* glsl */ `
uniform float uLevel;
uniform float uHeavy;
uniform float uTime;
uniform float uMotion;

void mainUv(inout vec2 uv) {
  float k = uLevel;
  if (k < 0.001) return;
  float amp = (0.005 * k + 0.016 * uHeavy) * uMotion;
  uv.x += sin(uv.y * 10.0 + uTime * 1.8) * amp;
  uv.y += sin(uv.x * 8.0 + uTime * 1.35) * amp * 0.7;
  vec2 c = uv - 0.5;
  float breathe = 0.6 + 0.4 * sin(uTime * 0.9);
  uv = 0.5 + c * (1.0 - dot(c, c) * (0.12 * k + 0.5 * uHeavy) * breathe * mix(1.0, uMotion, 0.5));
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float k = uLevel;
  if (k < 0.001) {
    outputColor = inputColor;
    return;
  }
  float spread = 0.007 * k + 0.05 * uHeavy;
  float swing = mix(1.0, 0.55 + 0.45 * sin(uTime * 0.8), uMotion);
  vec2 off = vec2(cos(uTime * 0.37), sin(uTime * 0.53) * 0.45) * spread * swing;
  vec3 p = texture(inputBuffer, clamp(uv + off, 0.0, 1.0)).rgb;
  vec3 q = texture(inputBuffer, clamp(uv - off * 0.7, 0.0, 1.0)).rgb;
  vec3 ghost = vec3(p.r, 0.5 * (p.g + q.g), q.b);
  float amount = 0.2 * k + 0.42 * uHeavy;
  outputColor = vec4(mix(inputColor.rgb, ghost, amount), inputColor.a);
}
`;

class DrunkEffect extends Effect {
  constructor() {
    super("DrunkEffect", FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ["uLevel", new Uniform(0)],
        ["uHeavy", new Uniform(0)],
        ["uTime", new Uniform(0)],
        ["uMotion", new Uniform(1)],
      ]),
    });
  }

  setFx(level: number, heavy: number, time: number, motion: number) {
    const u = this.uniforms;
    (u.get("uLevel") as Uniform<number>).value = level;
    (u.get("uHeavy") as Uniform<number>).value = heavy;
    (u.get("uTime") as Uniform<number>).value = time;
    (u.get("uMotion") as Uniform<number>).value = motion;
  }
}

/** Mount inside the EffectComposer, before Bloom and Vignette. Costs one cheap early-out branch while sober. */
export default function DrunkFx() {
  const effect = useMemo(() => new DrunkEffect(), []);
  const ref = useRef<DrunkEffect>(null);
  useFrame(({ clock }) => {
    const f = getDrunkFx();
    ref.current?.setFx(f.e, f.heavy, clock.elapsedTime % 3600, f.motion);
  });
  return <primitive ref={ref} object={effect} dispose={null} />;
}
