import type { CategoryId } from '@shared/types';

export interface PlanetVisualConfig {
  categoryId: CategoryId;
  planetName: string;
  orbitRadius: number;
  radius: number;
  orbitSpeed: number; // radians/sec (Keplerian calm pacing)
  spinSpeed: number; // self-rotation radians/sec
  initialAngle: number;
  axialTilt: number; // radians
  orbitInclination: number; // subtle vertical tilt
  atmosphereHex: string;
  atmosphereIntensity: number;
  roughness: number;
  hasRings?: boolean;
  hasSubtleRing?: boolean;
  hasMoon?: boolean;
}

export const PLANET_CONFIGS: Record<CategoryId, PlanetVisualConfig> = {
  documents: {
    categoryId: 'documents',
    planetName: 'Mercúrio',
    orbitRadius: 2.15,
    radius: 0.28,
    orbitSpeed: 0.09,
    spinSpeed: 0.14,
    initialAngle: 0.65,
    axialTilt: 0.04,
    orbitInclination: 0.045,
    atmosphereHex: '#b8c4d4',
    atmosphereIntensity: 0.22,
    roughness: 0.92,
  },
  pdf: {
    categoryId: 'pdf',
    planetName: 'Vênus',
    orbitRadius: 2.95,
    radius: 0.36,
    orbitSpeed: 0.068,
    spinSpeed: -0.08,
    initialAngle: 2.35,
    axialTilt: 0.05,
    orbitInclination: -0.03,
    atmosphereHex: '#ffd08a',
    atmosphereIntensity: 0.58,
    roughness: 0.78,
  },
  images: {
    categoryId: 'images',
    planetName: 'Terra',
    orbitRadius: 3.85,
    radius: 0.4,
    orbitSpeed: 0.052,
    spinSpeed: 0.22,
    initialAngle: 5.58,
    axialTilt: 0.41,
    orbitInclination: 0.02,
    atmosphereHex: '#5ab4ff',
    atmosphereIntensity: 0.85,
    roughness: 0.65,
    hasMoon: true,
  },
  downloads: {
    categoryId: 'downloads',
    planetName: 'Marte',
    orbitRadius: 4.75,
    radius: 0.34,
    orbitSpeed: 0.042,
    spinSpeed: 0.2,
    initialAngle: 1.42,
    axialTilt: 0.44,
    orbitInclination: -0.04,
    atmosphereHex: '#ff8a5c',
    atmosphereIntensity: 0.48,
    roughness: 0.88,
  },
  media: {
    categoryId: 'media',
    planetName: 'Júpiter',
    orbitRadius: 5.85,
    radius: 0.62,
    orbitSpeed: 0.028,
    spinSpeed: 0.32,
    initialAngle: 3.45,
    axialTilt: 0.06,
    orbitInclination: 0.025,
    atmosphereHex: '#f4c794',
    atmosphereIntensity: 0.42,
    roughness: 0.72,
  },
  utilities: {
    categoryId: 'utilities',
    planetName: 'Saturno',
    orbitRadius: 7.05,
    radius: 0.5,
    orbitSpeed: 0.021,
    spinSpeed: 0.28,
    initialAngle: 0.14,
    axialTilt: 0.47,
    orbitInclination: -0.035,
    atmosphereHex: '#f5dfaa',
    atmosphereIntensity: 0.4,
    roughness: 0.74,
    hasRings: true,
  },
  extras: {
    categoryId: 'extras',
    planetName: 'Netuno',
    orbitRadius: 8.15,
    radius: 0.43,
    orbitSpeed: 0.015,
    spinSpeed: 0.24,
    initialAngle: 4.22,
    axialTilt: 0.49,
    orbitInclination: 0.03,
    atmosphereHex: '#4fa8ff',
    atmosphereIntensity: 0.78,
    roughness: 0.62,
    hasSubtleRing: true,
  },
};
