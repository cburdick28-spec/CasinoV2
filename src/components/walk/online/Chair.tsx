"use client";

/** A padded casino chair under a seated avatar. Same frame as Avatar3D: origin at the feet, facing +z. */
export default function Chair() {
  const wood = "#c9a24a";
  const cushion = "#7a1f2b";
  return (
    <group>
      {/* seat */}
      <mesh position={[0, 0.405, -0.02]} castShadow>
        <boxGeometry args={[0.5, 0.06, 0.46]} />
        <meshStandardMaterial color={cushion} roughness={0.75} />
      </mesh>
      {/* backrest, leaning back a touch */}
      <mesh position={[0, 0.72, -0.25]} rotation={[-0.12, 0, 0]} castShadow>
        <boxGeometry args={[0.48, 0.5, 0.07]} />
        <meshStandardMaterial color={cushion} roughness={0.75} />
      </mesh>
      <mesh position={[0, 0.98, -0.27]} rotation={[-0.12, 0, 0]}>
        <boxGeometry args={[0.5, 0.04, 0.08]} />
        <meshStandardMaterial color={wood} metalness={0.4} roughness={0.35} emissive={wood} emissiveIntensity={0.25} />
      </mesh>
      {/* legs */}
      {[
        [-0.21, 0.17],
        [0.21, 0.17],
        [-0.21, -0.2],
        [0.21, -0.2],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.19, z]}>
          <cylinderGeometry args={[0.022, 0.018, 0.38, 8]} />
          <meshStandardMaterial color={wood} metalness={0.4} roughness={0.35} emissive={wood} emissiveIntensity={0.25} />
        </mesh>
      ))}
    </group>
  );
}
