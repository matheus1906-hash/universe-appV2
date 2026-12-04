import * as THREE from 'three';

/**
 * Custom GLSL Fresnel atmosphere halo for planets (Apple Astronomy style).
 */
export function createAtmosphereMaterial(
  colorHex: string,
  intensity = 0.7,
  power = 3.2,
  isDark = true,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uPower: { value: power },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uIsDark: { value: isDark ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vPositionWorld = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uPower;
      uniform vec3 uSunPosition;
      uniform float uIsDark;

      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vPositionWorld);
        vec3 normal = normalize(vNormalWorld);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), uPower);

        vec3 sunDir = normalize(uSunPosition - vPositionWorld);
        float dayFactor = smoothstep(-0.35, 0.55, dot(normal, sunDir));
        float glow = fresnel * mix(0.28, 1.0, dayFactor) * uIntensity * mix(0.16, 1.0, uIsDark);

        gl_FragColor = vec4(uColor * glow, glow);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/**
 * Custom GLSL animated solar surface shader blending real photosphere texture
 * with subtle animated plasma granulation and limb brightening.
 */
export function createSunSurfaceMaterial(texture: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uBoost: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vPositionWorld = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uBoost;

      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        // Dual scrolling UV layers create gentle organic solar plasma convection
        vec2 uvA = vec2(fract(vUv.x + uTime * 0.008), vUv.y);
        vec2 uvB = vec2(fract(vUv.x - uTime * 0.005), fract(vUv.y + sin(vUv.x * 6.28318 + uTime * 0.25) * 0.006));

        vec3 colA = texture2D(uMap, uvA).rgb;
        vec3 colB = texture2D(uMap, uvB).rgb;
        vec3 plasma = mix(colA, colB, 0.35);

        vec3 viewDir = normalize(cameraPosition - vPositionWorld);
        float ndv = max(dot(normalize(vNormalWorld), viewDir), 0.0);
        float limb = pow(1.0 - ndv, 2.2);

        // Warm incandescent gold core + crisp luminous corona edge
        vec3 warmCore = vec3(1.0, 0.92, 0.72);
        vec3 amberEdge = vec3(1.0, 0.52, 0.14);
        vec3 color = plasma * (1.28 + uBoost * 0.45);
        color = mix(color, warmCore, 0.18 * ndv + uBoost * 0.2);
        color += amberEdge * limb * (0.75 + uBoost * 0.5);

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Volumetric radial solar corona sprite/plane shader.
 */
export function createSunCoronaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBoost: { value: 0 },
      uIsDark: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoost;
      uniform float uIsDark;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float angle = atan(p.y, p.x);

        // Subtle solar flare rays
        float rays = 0.5 + 0.5 * sin(angle * 7.0 + uTime * 0.35) * cos(angle * 11.0 - uTime * 0.25);
        float coreGlow = exp(-r * 2.75) * 1.02;
        float outerGlow = exp(-r * 1.5) * (0.34 + rays * 0.11);
        float fade = smoothstep(1.0, 0.22, r);

        float alpha = (coreGlow + outerGlow) * fade * (1.0 + uBoost * 0.45);
        alpha *= mix(0.45, 1.0, uIsDark);

        vec3 innerColor = vec3(1.0, 0.94, 0.76);
        vec3 outerColor = vec3(1.0, 0.54, 0.16);
        vec3 col = mix(innerColor, outerColor, smoothstep(0.16, 0.76, r));

        gl_FragColor = vec4(col * alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/**
 * Procedural multi-band Saturn rings with Cassini Division & translucent dust lanes.
 */
export function createSaturnRingsMaterial(subtle = false, isDark = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSubtle: { value: subtle ? 1.0 : 0.0 },
      uIsDark: { value: isDark ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSubtle;
      uniform float uIsDark;
      varying vec2 vUv;

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float r = length(centered);
        if (r < 0.42 || r > 1.0) discard;

        // Normalize radial coordinate t in [0, 1] across ring span
        float t = clamp((r - 0.42) / 0.58, 0.0, 1.0);

        // Multi-frequency fine ring ringlets
        float fine = 0.5 + 0.5 * sin(t * 95.0) * 0.35 + 0.5 * cos(t * 210.0) * 0.2;
        float bands = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.88, t);

        // Cassini Division gap around t = 0.64
        float cassini = 1.0 - smoothstep(0.015, 0.05, abs(t - 0.64));
        // Encke gap around t = 0.86
        float encke = 1.0 - smoothstep(0.006, 0.018, abs(t - 0.86));

        float density = bands * (0.45 + 0.55 * fine) * (1.0 - cassini * 0.88) * (1.0 - encke * 0.7);

        vec3 saturnGoldDark = mix(vec3(0.84, 0.76, 0.62), vec3(0.96, 0.90, 0.78), fine);
        vec3 saturnDustDark = vec3(0.62, 0.55, 0.46);
        vec3 saturnColDark = mix(saturnDustDark, saturnGoldDark, smoothstep(0.05, 0.55, t));

        // Richer bronze/champagne tones in Light Mode so rings stay crisp against bright observatory sky
        vec3 saturnGoldLight = mix(vec3(0.60, 0.49, 0.34), vec3(0.78, 0.67, 0.49), fine);
        vec3 saturnDustLight = vec3(0.45, 0.37, 0.28);
        vec3 saturnColLight = mix(saturnDustLight, saturnGoldLight, smoothstep(0.05, 0.55, t));

        vec3 saturnCol = mix(saturnColLight, saturnColDark, uIsDark);
        vec3 iceRingCol = mix(vec3(0.24, 0.46, 0.78), vec3(0.55, 0.76, 1.0), uIsDark);
        vec3 finalCol = mix(saturnCol, iceRingCol, uSubtle);
        float alpha = density * mix(mix(0.9, 0.84, uIsDark), 0.26, uSubtle);

        gl_FragColor = vec4(finalCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Procedural deep-space Milky Way & soft nebula sky dome.
 * Adapts cleanly between Dark Mode (deep Apple Astronomy night sky) and
 * Light Mode (luminous pearlescent Cupertino observatory dome).
 */
export function createGalaxySkyMaterial(isDark: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIsDark: { value: isDark ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIsDark;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec3(13.1, 7.7, 5.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);

        // Tilted galactic plane normal
        vec3 galNormal = normalize(vec3(0.32, 0.88, -0.35));
        float planeDist = abs(dot(d, galNormal));
        float band = exp(-planeDist * 5.2);

        float n1 = fbm(d * 3.4 + vec3(uTime * 0.002, 0.0, 0.0));
        float n2 = fbm(d * 7.2 - vec3(0.0, uTime * 0.0015, 0.0));
        float dustLane = smoothstep(0.36, 0.68, n2);

        // Dark mode: rich Apple Astronomy obsidian-indigo deep space + dramatic Milky Way band
        vec3 deepVoid = vec3(0.007, 0.010, 0.020);
        vec3 milkyIndigo = vec3(0.055, 0.095, 0.21);
        vec3 milkyTeal = vec3(0.038, 0.125, 0.195);
        vec3 galacticCore = vec3(0.24, 0.17, 0.12);

        vec3 darkSky = deepVoid;
        darkSky += mix(milkyIndigo, milkyTeal, n1) * band * (0.48 + 0.68 * n1) * (1.0 - dustLane * 0.55);
        float coreSpot = pow(max(dot(d, normalize(vec3(-0.75, 0.2, -0.62))), 0.0), 4.0);
        darkSky += galacticCore * coreSpot * band * 0.6;

        // Light mode: luminous Cupertino silver-ivory celestial observatory gradient
        vec3 lightZenith = vec3(0.89, 0.92, 0.97);
        vec3 lightHorizon = vec3(0.96, 0.965, 0.985);
        vec3 lightSky = mix(lightHorizon, lightZenith, smoothstep(-0.3, 0.8, d.y));
        lightSky -= vec3(0.04, 0.025, 0.0) * band * n1 * 0.6;

        vec3 finalColor = mix(lightSky, darkSky, uIsDark);
        gl_FragColor = vec4(finalColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * Custom GPU starfield shader with realistic color temperatures & calm organic twinkling.
 */
export function createStarfieldMaterial(isDark: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uIsDark: { value: isDark ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = aColor;
        vTwinkle = 0.72 + 0.28 * sin(uTime * 1.15 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (180.0 / max(-mvPosition.z, 1.0));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIsDark;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float dist = length(c);
        if (dist > 0.5) discard;

        float core = smoothstep(0.5, 0.05, dist);
        float alpha = core * core * vTwinkle * mix(0.32, 0.95, uIsDark);
        vec3 col = mix(vec3(0.35, 0.45, 0.65), vColor, uIsDark);

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/**
 * Custom GLSL Earth surface shader with crisp solar specular glint restricted
 * strictly to sunlit blue oceans (while continents and white clouds stay matte).
 */
export function createEarthSurfaceMaterial(
  texture: THREE.Texture,
  isDark = true,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uIsDark: { value: isDark ? 1.0 : 0.0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vPositionWorld = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uSunPosition;
      uniform float uIsDark;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vPositionWorld;

      void main() {
        vec3 albedo = texture2D(uMap, vUv).rgb;
        vec3 N = normalize(vNormalWorld);
        vec3 L = normalize(uSunPosition - vPositionWorld);
        vec3 V = normalize(cameraPosition - vPositionWorld);

        float ndl = dot(N, L);
        float diffuse = smoothstep(-0.12, 0.95, ndl);

        // Identify liquid ocean pixels (strong blue chroma, excluding bright white clouds)
        float blueExcess = albedo.b - max(albedo.r, albedo.g) * 0.88;
        float cloudSuppress = 1.0 - smoothstep(0.62, 0.84, min(albedo.r, min(albedo.g, albedo.b)));
        float oceanMask = smoothstep(0.04, 0.18, blueExcess) * cloudSuppress;

        // Blinn-Phong solar specular reflection on sunlit ocean surface
        vec3 H = normalize(L + V);
        float specCore = pow(max(dot(N, H), 0.0), 46.0);
        float specBroad = pow(max(dot(N, H), 0.0), 12.0) * 0.22;
        float sunMask = smoothstep(-0.02, 0.22, ndl);
        vec3 oceanGlint = vec3(1.0, 0.96, 0.88) * (specCore * 0.72 + specBroad) * oceanMask * sunMask;

        // Subtle atmospheric sky scatter near day/night terminator
        float terminator = smoothstep(-0.14, 0.06, ndl) * (1.0 - smoothstep(0.06, 0.30, ndl));
        vec3 twilight = vec3(0.18, 0.42, 0.82) * terminator * 0.16 * uIsDark;

        float ambientLevel = mix(0.62, 0.26, uIsDark);
        vec3 ambientTint = mix(vec3(0.95, 0.97, 1.0), vec3(0.55, 0.68, 0.92), uIsDark);
        vec3 sunLight = vec3(1.05, 1.01, 0.95) * diffuse * mix(0.68, 1.12, uIsDark);

        vec3 color = albedo * (ambientTint * ambientLevel + sunLight) + oceanGlint + twilight;

        gl_FragColor = vec4(color, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
  });
}
