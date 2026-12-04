import React, { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { ChevronRight, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;
import { CATEGORIES, CATEGORY_MAP, TOOLS } from '@shared/catalog';
import type { CategoryDefinition, CategoryId } from '@shared/types';
import { useUniverseStore } from '../store/useUniverseStore';
import { CategoryIcon } from '../utils/icons';
import { CategorySquircle, isAiTool, ToolIcon } from '../utils/toolIcons';
import { PLANET_CONFIGS, type PlanetVisualConfig } from './solar/solarConfig';
import {
  createAtmosphereMaterial,
  createEarthSurfaceMaterial,
  createGalaxySkyMaterial,
  createSaturnRingsMaterial,
  createStarfieldMaterial,
  createSunCoronaMaterial,
  createSunSurfaceMaterial,
} from './solar/solarShaders';

import earthTexUrl from '../assets/textures/earth.jpg';
import jupiterTexUrl from '../assets/textures/jupiter.jpg';
import marsTexUrl from '../assets/textures/mars.jpg';
import mercuryTexUrl from '../assets/textures/mercury.jpg';
import neptuneTexUrl from '../assets/textures/neptune.jpg';
import saturnTexUrl from '../assets/textures/saturn.jpg';
import sunTexUrl from '../assets/textures/sun.jpg';
import venusTexUrl from '../assets/textures/venus.jpg';

const PLANET_TEXTURE_URLS: Record<CategoryId, string> = {
  documents: mercuryTexUrl,
  pdf: venusTexUrl,
  images: earthTexUrl,
  downloads: marsTexUrl,
  media: jupiterTexUrl,
  utilities: saturnTexUrl,
  extras: neptuneTexUrl,
};

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 7.2, 15.6);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, -0.2, 0);

function configurePlanetTexture(tex: THREE.Texture, maxAnisotropy: number): void {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
}

function GalaxyBackdrop({ isDark, reducedMotion }: { isDark: boolean; reducedMotion: boolean }) {
  const mat = useMemo(() => createGalaxySkyMaterial(isDark), []);

  useEffect(() => {
    mat.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
  }, [isDark, mat]);

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((state) => {
    if (!reducedMotion) {
      mat.uniforms.uTime!.value = state.clock.elapsedTime;
    }
  });

  return (
    <mesh material={mat}>
      <sphereGeometry args={[68, 48, 32]} />
    </mesh>
  );
}

function DeepStarfield({ isDark, reducedMotion }: { isDark: boolean; reducedMotion: boolean }) {
  const { geometry, material } = useMemo(() => {
    const count = 3400;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    // Tilted Milky Way plane basis vectors
    const galNormal = new THREE.Vector3(0.32, 0.88, -0.35).normalize();
    const galU = new THREE.Vector3(1, 0, 0).cross(galNormal).normalize();
    const galV = galNormal.clone().cross(galU).normalize();
    const pt = new THREE.Vector3();

    const palette = [
      new THREE.Color('#dce9ff'), // blue-white
      new THREE.Color('#ffffff'), // pure white
      new THREE.Color('#fff5e4'), // warm white
      new THREE.Color('#ffd9a8'), // subtle gold
      new THREE.Color('#b6d4ff'), // ice blue
    ];

    // Deterministic LCG PRNG so starfield looks crisp & consistent across frames
    let seed = 42197;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i += 1) {
      const r = 34 + rand() * 28;
      if (i < count * 0.44) {
        // Concentrated Milky Way galactic band
        const theta = rand() * Math.PI * 2;
        const spread = (rand() + rand() + rand() - 1.5) * 0.24;
        pt.copy(galU)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(galV, Math.sin(theta))
          .addScaledVector(galNormal, spread)
          .normalize()
          .multiplyScalar(r);
      } else {
        // Uniform celestial sphere
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const s = Math.sqrt(Math.max(0, 1 - u * u));
        pt.set(s * Math.cos(phi) * r, u * r, s * Math.sin(phi) * r);
      }

      positions[i * 3] = pt.x;
      positions[i * 3 + 1] = pt.y;
      positions[i * 3 + 2] = pt.z;

      const isBright = rand() > 0.94;
      sizes[i] = isBright ? 1.9 + rand() * 1.4 : 0.65 + rand() * 0.95;
      phases[i] = rand() * Math.PI * 2;

      const c = palette[Math.floor(rand() * palette.length)]!;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    return { geometry: geom, material: createStarfieldMaterial(isDark) };
  }, []);

  useEffect(() => {
    material.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
  }, [isDark, material]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((state) => {
    if (!reducedMotion) {
      material.uniforms.uTime!.value = state.clock.elapsedTime;
    }
  });

  return <points geometry={geometry} material={material} />;
}

/**
 * Subtle single-draw-call InstancedMesh asteroid belt orbiting calmly
 * between Mars (R=4.75) and Jupiter (R=5.85).
 */
function AsteroidBelt({
  isDark,
  reducedMotion,
  freezeOrbit,
}: {
  isDark: boolean;
  reducedMotion: boolean;
  freezeOrbit: boolean;
}) {
  const count = 280;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;

    const dummy = new THREE.Object3D();
    let seed = 91831;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = 5.12 + rand() * 0.34;
      const y = (rand() + rand() - 1) * 0.14;
      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      const baseScale = 0.45 + rand() * 1.15;
      dummy.scale.set(
        baseScale * (0.75 + rand() * 0.5),
        baseScale * (0.65 + rand() * 0.5),
        baseScale * (0.75 + rand() * 0.5),
      );
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame((_state, delta) => {
    if (!reducedMotion && !freezeOrbit && groupRef.current) {
      groupRef.current.rotation.y += Math.min(delta, 0.05) * 0.012;
    }
  });

  return (
    <group ref={groupRef} rotation={[0.015, 0, -0.01]}>
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
        <dodecahedronGeometry args={[0.02, 0]} />
        <meshStandardMaterial
          color={isDark ? '#8b95ab' : '#7b8394'}
          roughness={0.94}
          metalness={0.08}
          transparent
          opacity={isDark ? 0.52 : 0.42}
        />
      </instancedMesh>
    </group>
  );
}

function SolarCore({
  isDragging,
  isDark,
  reducedMotion,
  onClick,
}: {
  isDragging: boolean;
  isDark: boolean;
  reducedMotion: boolean;
  onClick: () => void;
}) {
  const { gl } = useThree();
  const sunTex = useLoader(THREE.TextureLoader, sunTexUrl);
  const meshRef = useRef<THREE.Mesh>(null);
  const coronaRef = useRef<THREE.Mesh>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const [hovered, setHovered] = useState(false);

  const surfaceMat = useMemo(() => {
    configurePlanetTexture(sunTex, gl.capabilities.getMaxAnisotropy());
    return createSunSurfaceMaterial(sunTex);
  }, [sunTex, gl]);

  const coronaMat = useMemo(() => createSunCoronaMaterial(), []);

  useEffect(() => {
    coronaMat.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
  }, [isDark, coronaMat]);

  useEffect(() => {
    return () => {
      surfaceMat.dispose();
      coronaMat.dispose();
    };
  }, [surfaceMat, coronaMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const targetBoost = isDragging ? 1.0 : hovered ? 0.35 : 0.0;

    surfaceMat.uniforms.uBoost!.value = THREE.MathUtils.lerp(
      surfaceMat.uniforms.uBoost!.value as number,
      targetBoost,
      dt * 6,
    );
    coronaMat.uniforms.uBoost!.value = surfaceMat.uniforms.uBoost!.value;

    if (!reducedMotion) {
      surfaceMat.uniforms.uTime!.value = state.clock.elapsedTime;
      coronaMat.uniforms.uTime!.value = state.clock.elapsedTime;
      if (meshRef.current) {
        meshRef.current.rotation.y += dt * 0.06;
      }
    }

    const targetScale = isDragging ? 1.12 : hovered ? 1.05 : 1.0;
    if (meshRef.current) {
      meshRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), dt * 6);
    }

    if (coronaRef.current) {
      coronaRef.current.quaternion.copy(state.camera.quaternion);
      const coronaScale = isDragging ? 5.25 : hovered ? 4.6 : 4.25;
      coronaRef.current.scale.lerp(new THREE.Vector3(coronaScale, coronaScale, 1), dt * 6);
    }

    // Subtle gravitational Omni-Drop pulse ring expanding around the Sun while dragging files
    if (pulseRingRef.current && pulseMatRef.current) {
      if (isDragging) {
        const wave = reducedMotion ? 0.5 : (state.clock.elapsedTime * 0.85) % 1;
        const s = 1.25 + wave * 1.1;
        pulseRingRef.current.scale.set(s, s, 1);
        pulseRingRef.current.visible = true;
        pulseMatRef.current.opacity = Math.sin(wave * Math.PI) * 0.65;
      } else {
        pulseRingRef.current.visible = false;
      }
    }
  });

  return (
    <group>
      {/* Primary central solar illumination */}
      <pointLight position={[0, 0, 0]} intensity={95} distance={48} decay={1.55} color="#fff3dc" />

      <mesh
        ref={meshRef}
        material={surfaceMat}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = 'default';
        }}
      >
        <sphereGeometry args={[1.15, 64, 64]} />
      </mesh>

      {/* Gravitational Omni-Drop pulse ring */}
      <mesh ref={pulseRingRef} rotation={[Math.PI / 2, 0, 0]} visible={false}>
        <torusGeometry args={[1.15, 0.022, 12, 96]} />
        <meshBasicMaterial ref={pulseMatRef} color="#ffd06b" transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Soft volumetric solar corona facing camera */}
      <mesh ref={coronaRef} material={coronaMat} scale={[4.25, 4.25, 1]}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

function SolarPlanet({
  category,
  config,
  textureUrl,
  isSelected,
  isDimmed,
  isDragTarget,
  isDark,
  reducedMotion,
  freezeOrbit,
  worldPositionsRef,
  onSelect,
  onHoverChange,
}: {
  category: CategoryDefinition;
  config: PlanetVisualConfig;
  textureUrl: string;
  isSelected: boolean;
  isDimmed: boolean;
  isDragTarget: boolean;
  isDark: boolean;
  reducedMotion: boolean;
  freezeOrbit: boolean;
  worldPositionsRef: React.MutableRefObject<Record<string, THREE.Vector3>>;
  onSelect: () => void;
  onHoverChange: (hovered: boolean) => void;
}) {
  const { gl } = useThree();
  const texture = useLoader(THREE.TextureLoader, textureUrl);

  const orbitGroupRef = useRef<THREE.Group>(null);
  const planetTiltRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const moonRef = useRef<THREE.Mesh>(null);
  const angleRef = useRef<number>(config.initialAngle);
  const [hovered, setHovered] = useState(false);

  useMemo(() => {
    configurePlanetTexture(texture, gl.capabilities.getMaxAnisotropy());
  }, [texture, gl]);

  const earthSurfaceMat = useMemo(
    () => (category.id === 'images' ? createEarthSurfaceMaterial(texture, isDark) : null),
    [category.id, texture],
  );

  const atmosphereMat = useMemo(
    () => createAtmosphereMaterial(config.atmosphereHex, config.atmosphereIntensity, 3.0, isDark),
    [config.atmosphereHex, config.atmosphereIntensity],
  );

  const ringsMat = useMemo(
    () =>
      config.hasRings || config.hasSubtleRing
        ? createSaturnRingsMaterial(Boolean(config.hasSubtleRing), isDark)
        : null,
    [config.hasRings, config.hasSubtleRing],
  );

  useEffect(() => {
    atmosphereMat.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
    atmosphereMat.uniforms.uIntensity!.value = isDragTarget
      ? Math.min(1.5, config.atmosphereIntensity * 1.65)
      : config.atmosphereIntensity;
    if (ringsMat) {
      ringsMat.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
    }
    if (earthSurfaceMat) {
      earthSurfaceMat.uniforms.uIsDark!.value = isDark ? 1.0 : 0.0;
      earthSurfaceMat.uniforms.uOpacity!.value = isDimmed ? 0.45 : 1.0;
    }
  }, [isDark, isDragTarget, isDimmed, config.atmosphereIntensity, atmosphereMat, ringsMat, earthSurfaceMat]);

  useEffect(() => {
    return () => {
      atmosphereMat.dispose();
      ringsMat?.dispose();
      earthSurfaceMat?.dispose();
    };
  }, [atmosphereMat, ringsMat, earthSurfaceMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    // Calm orbital motion around the Sun; pauses smoothly on hover/selection/dragTarget/reducedMotion
    if (!reducedMotion && !freezeOrbit && !hovered && !isSelected && !isDragTarget) {
      angleRef.current += config.orbitSpeed * dt;
    }

    const a = angleRef.current;
    const x = Math.cos(a) * config.orbitRadius;
    const z = Math.sin(a) * config.orbitRadius;

    if (orbitGroupRef.current) {
      orbitGroupRef.current.position.set(x, 0, z);
      const targetScale = isSelected || isDragTarget ? 1.18 : hovered ? 1.1 : 1.0;
      orbitGroupRef.current.scale.lerp(
        new THREE.Vector3(targetScale, targetScale, targetScale),
        dt * 7,
      );

      // Record exact live 3D world position (accounting for parent orbital inclination)
      if (!worldPositionsRef.current[category.id]) {
        worldPositionsRef.current[category.id] = new THREE.Vector3();
      }
      orbitGroupRef.current.updateWorldMatrix(true, false);
      orbitGroupRef.current.getWorldPosition(worldPositionsRef.current[category.id]!);
    }

    if (!reducedMotion && meshRef.current) {
      meshRef.current.rotation.y += config.spinSpeed * dt;
    }

    if (config.hasMoon && moonRef.current && !reducedMotion) {
      const mAngle = state.clock.elapsedTime * 0.65;
      moonRef.current.position.set(
        Math.cos(mAngle) * (config.radius * 1.95),
        Math.sin(mAngle * 0.7) * 0.1,
        Math.sin(mAngle) * (config.radius * 1.95),
      );
    }
  });

  const orbitRingOpacity = isDragTarget
    ? 0.72
    : isSelected
      ? 0.55
      : hovered
        ? 0.35
        : isDark
          ? 0.13
          : 0.16;

  return (
    <group rotation={[config.orbitInclination, 0, 0]}>
      {/* Delicate hairline orbital track sharing exact inclination plane with planet */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[config.orbitRadius, isSelected || isDragTarget ? 0.015 : 0.008, 12, 180]} />
        <meshBasicMaterial
          color={isSelected || hovered || isDragTarget ? category.accentHex : isDark ? '#c7d2e8' : '#586274'}
          transparent
          opacity={orbitRingOpacity}
        />
      </mesh>

      <group ref={orbitGroupRef} position={[Math.cos(config.initialAngle) * config.orbitRadius, 0, Math.sin(config.initialAngle) * config.orbitRadius]}>
        <group ref={planetTiltRef} rotation={[0, 0, config.axialTilt]}>
          {/* Textured Planet Sphere (Earth uses dedicated ocean specular GLSL shader) */}
          <mesh
            ref={meshRef}
            material={earthSurfaceMat ?? undefined}
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHovered(true);
              onHoverChange(true);
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              setHovered(false);
              onHoverChange(false);
              document.body.style.cursor = 'default';
            }}
          >
            <sphereGeometry args={[config.radius, 64, 64]} />
            {!earthSurfaceMat && (
              <meshStandardMaterial
                map={texture}
                roughness={config.roughness}
                metalness={0.04}
                transparent={isDimmed}
                opacity={isDimmed ? 0.45 : 1}
              />
            )}
          </mesh>

          {/* Fresnel Atmospheric Rim Halo */}
          {!isDimmed && (
            <mesh material={atmosphereMat}>
              <sphereGeometry args={[config.radius * 1.065, 48, 48]} />
            </mesh>
          )}

          {/* Saturn / Neptune Multi-Band Translucent Rings */}
          {ringsMat && (
            <mesh rotation={[Math.PI / 2, 0, 0]} material={ringsMat}>
              <planeGeometry args={[config.radius * 4.7, config.radius * 4.7]} />
            </mesh>
          )}
        </group>

        {/* Earth's tiny orbiting Moon */}
        {config.hasMoon && (
          <mesh ref={moonRef} position={[config.radius * 1.95, 0, 0]}>
            <sphereGeometry args={[config.radius * 0.24, 24, 24]} />
            <meshStandardMaterial color="#c8cdd6" roughness={0.95} metalness={0.02} />
          </mesh>
        )}
      </group>
    </group>
  );
}

/**
 * Projects all 7 moving planet positions to crisp Apple 2D pills at 60fps.
 */
function LabelProjector({
  labelRefs,
  worldPositionsRef,
}: {
  labelRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  worldPositionsRef: React.MutableRefObject<Record<string, THREE.Vector3>>;
}) {
  const { camera, size } = useThree();
  const centerNdc = useMemo(() => new THREE.Vector3(), []);
  const edgeNdc = useMemo(() => new THREE.Vector3(), []);
  const camDown = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    camDown.set(0, -1, 0).applyQuaternion(camera.quaternion).normalize();

    for (const cat of CATEGORIES) {
      const el = labelRefs.current[cat.id];
      const worldPos = worldPositionsRef.current[cat.id];
      if (!el || !worldPos) continue;

      const cfg = PLANET_CONFIGS[cat.id];
      centerNdc.copy(worldPos).project(camera);
      edgeNdc
        .copy(worldPos)
        .addScaledVector(camDown, cfg.radius * (cfg.hasRings ? 1.35 : 1.0))
        .project(camera);

      const inFront = centerNdc.z < 1 && centerNdc.z > -1;
      const sx = (centerNdc.x * 0.5 + 0.5) * size.width;
      const edgeSy = (-edgeNdc.y * 0.5 + 0.5) * size.height;
      const sy = edgeSy + 20;

      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.visibility = inFront ? 'visible' : 'hidden';
    }
  });

  return null;
}

/**
 * Interruptible Apple-style Camera Controller paired with OrbitControls.
 * ONLY glides during programmatic focus changes; immediately yields 100% control
 * when the user drags or zooms so dragging never fights or snaps back!
 */
function SolarCameraController({
  controlsRef,
  selectedCategoryId,
  worldPositionsRef,
  reducedMotion,
  resetNonce,
  onCameraMovedChange,
}: {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  selectedCategoryId: CategoryId | null;
  worldPositionsRef: React.MutableRefObject<Record<string, THREE.Vector3>>;
  reducedMotion: boolean;
  resetNonce: number;
  onCameraMovedChange: (moved: boolean) => void;
}) {
  const { camera, gl } = useThree();
  const desiredPos = useRef(DEFAULT_CAMERA_POS.clone());
  const desiredTarget = useRef(DEFAULT_CAMERA_TARGET.clone());
  const transitioning = useRef(false);

  // Immediately yield control whenever user grabs/scrolls the canvas,
  // and detect when camera has moved away from default view for the Recenter pill.
  useEffect(() => {
    const controls = controlsRef.current;
    const dom = gl.domElement;
    if (!controls) return;

    const interruptGlide = () => {
      if (transitioning.current) {
        transitioning.current = false;
        controls.enabled = true;
      }
    };
    const onStart = () => {
      transitioning.current = false;
    };
    const onEnd = () => {
      if (transitioning.current) return;
      const moved =
        camera.position.distanceTo(DEFAULT_CAMERA_POS) > 0.65 ||
        controls.target.distanceTo(DEFAULT_CAMERA_TARGET) > 0.25;
      onCameraMovedChange(moved);
    };

    dom.addEventListener('pointerdown', interruptGlide, { passive: true });
    dom.addEventListener('wheel', interruptGlide, { passive: true });
    controls.addEventListener('start', onStart);
    controls.addEventListener('end', onEnd);
    return () => {
      dom.removeEventListener('pointerdown', interruptGlide);
      dom.removeEventListener('wheel', interruptGlide);
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
    };
  }, [controlsRef, camera, gl, onCameraMovedChange]);

  // Trigger smooth one-shot transition when category selection or explicit reset changes
  useEffect(() => {
    const controls = controlsRef.current;
    if (controls) {
      // Suspend OrbitControls inertia while gliding so leftover flick momentum never fights the camera
      controls.enabled = false;
    }

    if (!selectedCategoryId) {
      desiredPos.current.copy(DEFAULT_CAMERA_POS);
      desiredTarget.current.copy(DEFAULT_CAMERA_TARGET);
      transitioning.current = true;
      onCameraMovedChange(false);
      return;
    }

    const pos = worldPositionsRef.current[selectedCategoryId];
    const cfg = PLANET_CONFIGS[selectedCategoryId];
    const fallbackX = Math.cos(cfg.initialAngle) * cfg.orbitRadius;
    const fallbackZ = Math.sin(cfg.initialAngle) * cfg.orbitRadius;
    const planetPos = pos ? pos.clone() : new THREE.Vector3(fallbackX, 0, fallbackZ);

    const outward = new THREE.Vector3(planetPos.x, 0, planetPos.z);
    if (outward.lengthSq() < 0.001) outward.set(0, 0, 1);
    outward.normalize();

    const dist = Math.max(3.6, cfg.radius * 7.2);
    desiredPos.current.set(
      planetPos.x + outward.x * dist,
      planetPos.y + dist * 0.42,
      planetPos.z + outward.z * dist,
    );
    // Offset target slightly downward so the planet floats cleanly ABOVE the bottom Category Shelf
    desiredTarget.current.set(planetPos.x, planetPos.y - 0.85, planetPos.z);
    transitioning.current = true;
  }, [selectedCategoryId, resetNonce, worldPositionsRef, controlsRef, onCameraMovedChange]);

  useFrame((_state, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (transitioning.current) {
      const dt = Math.min(delta, 0.05);
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-dt * 7.5);

      camera.position.lerp(desiredPos.current, alpha);
      controls.target.lerp(desiredTarget.current, alpha);
      camera.lookAt(controls.target);

      if (
        camera.position.distanceToSquared(desiredPos.current) < 0.002 &&
        controls.target.distanceToSquared(desiredTarget.current) < 0.002
      ) {
        camera.position.copy(desiredPos.current);
        controls.target.copy(desiredTarget.current);
        camera.lookAt(controls.target);
        controls.enabled = true;
        controls.update();
        transitioning.current = false;
      }
    }
  });

  return null;
}

class WebGLErrorBoundary extends Component<
  { onError: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export function SpatialStage({
  visible,
  isDragging,
  dragTargetCategoryId,
  isDark,
  onPickAnyFile,
}: {
  visible: boolean;
  isDragging: boolean;
  dragTargetCategoryId: CategoryId | null;
  isDark: boolean;
  onPickAnyFile: () => void;
}) {
  const selectedCategoryId = useUniverseStore((s) => s.selectedCategoryId);
  const selectCategory = useUniverseStore((s) => s.selectCategory);
  const activeToolId = useUniverseStore((s) => s.activeToolId);
  const paletteOpen = useUniverseStore((s) => s.paletteOpen);
  const settingsOpen = useUniverseStore((s) => s.settingsOpen);
  const recentsOpen = useUniverseStore((s) => s.recentsOpen);
  const omniDroppedCount = useUniverseStore((s) => s.omniDroppedArtifacts.length);
  const openTool = useUniverseStore((s) => s.openTool);
  const setWebglAvailable = useUniverseStore((s) => s.setWebglAvailable);
  const reducedMotionOverride = useUniverseStore((s) => s.preferences.reducedMotionOverride);

  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const worldPositionsRef = useRef<Record<string, THREE.Vector3>>({});
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const lastMeshClickTimeRef = useRef(0);
  const [anyHovered, setAnyHovered] = useState(false);
  const [isCameraMoved, setIsCameraMoved] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSystemReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const reducedMotion = reducedMotionOverride || systemReducedMotion;
  const overlayOpen =
    Boolean(activeToolId) || paletteOpen || settingsOpen || recentsOpen || omniDroppedCount > 0;
  const showLabels = visible && !overlayOpen;
  const freezeOrbit = anyHovered || Boolean(selectedCategoryId) || overlayOpen || isDragging;

  const handleRecenter = useCallback(() => {
    selectCategory(null);
    setResetNonce((n) => n + 1);
    setIsCameraMoved(false);
  }, [selectCategory]);

  // Press 'R' anywhere on the 3D stage to smoothly recenter the Solar System
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!visible || overlayOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() !== 'r') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      handleRecenter();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, overlayOpen, handleRecenter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of CATEGORIES) {
      counts[cat.id] = TOOLS.filter((t) => t.categoryId === cat.id && t.available).length;
    }
    return counts;
  }, []);

  const selectedCategory = selectedCategoryId ? CATEGORY_MAP[selectedCategoryId] : null;
  const selectedTools = useMemo(
    () => (selectedCategoryId ? TOOLS.filter((t) => t.categoryId === selectedCategoryId) : []),
    [selectedCategoryId],
  );

  return (
    <motion.div
      className="spatial-stage-root"
      initial={false}
      animate={{
        opacity: visible ? 1 : 0,
        scale: visible ? 1 : 1.05,
      }}
      transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: visible ? 'auto' : 'none',
      }}
      aria-hidden={!visible}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement | null)?.tagName !== 'CANVAS') return;
        if (performance.now() - lastMeshClickTimeRef.current < 350) return;
        handleRecenter();
      }}
    >
      <WebGLErrorBoundary onError={() => setWebglAvailable(false)}>
        <Canvas
          dpr={[1, 2]}
          frameloop={visible ? 'always' : 'demand'}
          camera={{ position: [0, 7.2, 15.6], fov: 40, near: 0.1, far: 160 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: isDark ? 1.1 : 1.0,
          }}
          onPointerMissed={() => {
            if (selectedCategoryId) {
              handleRecenter();
            }
          }}
        >
          {/* Soft cosmic fill lighting so planet night sides remain refined and readable */}
          <ambientLight intensity={isDark ? 0.42 : 0.72} color={isDark ? '#9bb8eb' : '#f4f7fc'} />
          <hemisphereLight
            args={[isDark ? '#a8c7ff' : '#ffffff', isDark ? '#182138' : '#cfd8e8', isDark ? 0.46 : 0.45]}
          />

          <GalaxyBackdrop isDark={isDark} reducedMotion={reducedMotion} />
          <DeepStarfield isDark={isDark} reducedMotion={reducedMotion} />
          <AsteroidBelt isDark={isDark} reducedMotion={reducedMotion} freezeOrbit={freezeOrbit} />

          <Suspense fallback={null}>
            <SolarCore
              isDragging={isDragging}
              isDark={isDark}
              reducedMotion={reducedMotion}
              onClick={() => {
                lastMeshClickTimeRef.current = performance.now();
                onPickAnyFile();
              }}
            />

            {CATEGORIES.map((category) => (
              <SolarPlanet
                key={category.id}
                category={category}
                config={PLANET_CONFIGS[category.id]}
                textureUrl={PLANET_TEXTURE_URLS[category.id]}
                isSelected={selectedCategoryId === category.id}
                isDimmed={
                  (selectedCategoryId !== null && selectedCategoryId !== category.id) ||
                  (dragTargetCategoryId !== null && dragTargetCategoryId !== category.id)
                }
                isDragTarget={dragTargetCategoryId === category.id}
                isDark={isDark}
                reducedMotion={reducedMotion}
                freezeOrbit={freezeOrbit}
                worldPositionsRef={worldPositionsRef}
                onSelect={() => {
                  lastMeshClickTimeRef.current = performance.now();
                  selectCategory(selectedCategoryId === category.id ? null : category.id);
                }}
                onHoverChange={setAnyHovered}
              />
            ))}

            <LabelProjector labelRefs={labelRefs} worldPositionsRef={worldPositionsRef} />
          </Suspense>

          <OrbitControls
            ref={controlsRef}
            makeDefault
            enablePan={false}
            enableZoom={true}
            enableDamping={true}
            dampingFactor={0.07}
            rotateSpeed={0.68}
            zoomSpeed={0.85}
            minDistance={3.2}
            maxDistance={25}
            minPolarAngle={0.18}
            maxPolarAngle={Math.PI - 0.25}
          />

          <SolarCameraController
            controlsRef={controlsRef}
            selectedCategoryId={selectedCategoryId}
            worldPositionsRef={worldPositionsRef}
            reducedMotion={reducedMotion}
            resetNonce={resetNonce}
            onCameraMovedChange={setIsCameraMoved}
          />
        </Canvas>
      </WebGLErrorBoundary>

      {/* Native React 2D Projected Labels Layer (all 7 planets guaranteed at 60fps!) */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 25,
          opacity: showLabels ? 1 : 0,
          transition: 'opacity 140ms var(--ease-out)',
        }}
        aria-hidden={!showLabels}
      >
        {CATEGORIES.map((category) => {
          const isSelected = selectedCategoryId === category.id;
          const isDragTarget = dragTargetCategoryId === category.id;
          const isDimmed =
            (selectedCategoryId !== null && !isSelected) ||
            (dragTargetCategoryId !== null && !isDragTarget);
          const planet = PLANET_CONFIGS[category.id];
          return (
            <button
              key={category.id}
              ref={(node) => {
                labelRefs.current[category.id] = node;
              }}
              type="button"
              className="spatial-node-pill"
              title={`${planet.planetName} — ${category.name}`}
              data-selected={isSelected ? 'true' : 'false'}
              data-drag-target={isDragTarget ? 'true' : 'false'}
              tabIndex={showLabels ? 0 : -1}
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                visibility: 'hidden',
                pointerEvents: showLabels ? 'auto' : 'none',
                opacity: isDimmed ? 0.42 : 1,
              }}
              onMouseEnter={() => setAnyHovered(true)}
              onMouseLeave={() => setAnyHovered(false)}
              onClick={() =>
                selectCategory(selectedCategoryId === category.id ? null : category.id)
              }
            >
              <CategoryIcon name={category.icon} size={13} color={category.accentHex} />
              <span>{category.shortName}</span>
              <span className="spatial-node-count">{categoryCounts[category.id] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {/* Subtle Apple Liquid Glass Recenter pill (visible only when user orbits/zooms away) */}
      <AnimatePresence>
        {visible && isCameraMoved && !selectedCategory && !overlayOpen && !isDragging && (
          <motion.button
            key="recenter-pill"
            type="button"
            className="spatial-recenter-btn"
            title="Recentralizar Sistema Solar (tecla R ou duplo clique no espaço)"
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.95 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            onClick={handleRecenter}
          >
            <RotateCcw size={13} />
            <span>Recentralizar</span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {visible && selectedCategory && !overlayOpen ? (
          <motion.section
            key={`shelf-${selectedCategory.id}`}
            className="category-shelf glass-sheet"
            aria-label={selectedCategory.name}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          >
            <div className="shelf-header">
              <div className="shelf-title">
                <CategorySquircle categoryId={selectedCategory.id} size={26} />
                <span>{selectedCategory.name}</span>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 500,
                    color: 'var(--label-secondary)',
                    marginLeft: 2,
                  }}
                >
                  · {PLANET_CONFIGS[selectedCategory.id].planetName}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Fechar categoria"
                onClick={handleRecenter}
              >
                <X size={16} />
              </button>
            </div>
            <div className="shelf-grid">
              {selectedTools.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  className="bento-tool-card bento-tool-card-compact"
                  data-available={tool.available ? 'true' : 'false'}
                  disabled={!tool.available}
                  onClick={() => openTool(tool.id)}
                >
                  <ToolIcon toolId={tool.id} size="sm" />
                  <div className="bento-tool-body">
                    <div className="bento-tool-head">
                      <span className="bento-tool-name">{tool.shortName}</span>
                      {isAiTool(tool.id) && <span className="ai-pill">IA</span>}
                    </div>
                    <span className="bento-tool-desc">{tool.description}</span>
                  </div>
                  <ChevronRight size={14} className="bento-tool-chevron" aria-hidden="true" />
                </button>
              ))}
            </div>
          </motion.section>
        ) : visible && !overlayOpen && !isDragging ? (
          <motion.div
            key="spatial-hint"
            className="spatial-hint glass-pill"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          >
            <span>Arraste um arquivo no Sol, cole um link ou gire o sistema solar</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
