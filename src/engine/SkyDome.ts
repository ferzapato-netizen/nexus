import * as THREE from 'three';

/**
 * Lightweight procedural 3D atmospheric sky dome (zero external textures, single draw call).
 * - Stable Reality: deep indigo-obsidian zenith, overcast moving slate clouds lit from below
 *   by distant megacity bounce, crisp high-altitude stars between cloud rifts, subtle horizon haze.
 * - Corrupt Reality: shifts smoothly to abyssal emerald-teal with subtle digital grid fractures
 *   and vertical signal aurora pulses high overhead (never blinding or flat).
 */
export class SkyDome {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(radius = 860) {
    const geo = new THREE.SphereGeometry(radius, 32, 20);

    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uCorrupt: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uCorrupt;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float sum = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            sum += amp * noise2(p);
            p = rot * p * 2.05;
            amp *= 0.5;
          }
          return sum;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = clamp(dir.y, -0.25, 1.0);
          float horizonFactor = pow(1.0 - max(elev, 0.0), 3.4);

          // Base Stable vs Corrupt atmospheric gradient
          vec3 stableZenith = vec3(0.025, 0.036, 0.068);
          vec3 stableMid = vec3(0.065, 0.095, 0.148);
          vec3 stableHorizon = vec3(0.145, 0.195, 0.275);

          vec3 corruptZenith = vec3(0.012, 0.048, 0.038);
          vec3 corruptMid = vec3(0.028, 0.115, 0.088);
          vec3 corruptHorizon = vec3(0.062, 0.225, 0.165);

          vec3 zenith = mix(stableZenith, corruptZenith, uCorrupt);
          vec3 mid = mix(stableMid, corruptMid, uCorrupt);
          vec3 horizon = mix(stableHorizon, corruptHorizon, uCorrupt);

          float tMid = smoothstep(-0.04, 0.36, elev);
          vec3 sky = mix(horizon, mid, tMid);
          sky = mix(sky, zenith, smoothstep(0.28, 0.92, elev));

          // Subtle directional city-bounce glow around horizon (magenta/violet in Stable, emerald in Corrupt)
          float az = atan(dir.x, dir.z);
          float cityBand = (0.5 + 0.5 * sin(az * 2.0 + 0.9)) * horizonFactor * smoothstep(-0.18, 0.06, elev);
          vec3 cityGlowStable = vec3(0.14, 0.075, 0.22) * 0.42 + vec3(0.0, 0.11, 0.14) * 0.25;
          vec3 cityGlowCorrupt = vec3(0.0, 0.26, 0.16) * 0.45;
          sky += mix(cityGlowStable, cityGlowCorrupt, uCorrupt) * cityBand;

          // Animated overcast cloud deck projected onto upper hemisphere
          if (elev > 0.01) {
            vec2 cloudUv = dir.xz / (elev + 0.22);
            vec2 drift = vec2(uTime * 0.012, -uTime * 0.008);
            float c1 = fbm(cloudUv * 1.15 + drift);
            float c2 = fbm(cloudUv * 2.35 - drift * 0.65);
            float cloudMask = smoothstep(0.36, 0.78, c1 * 0.68 + c2 * 0.32);
            float fadeHorizon = smoothstep(0.01, 0.22, elev);

            vec3 cloudDark = mix(vec3(0.032, 0.042, 0.068), vec3(0.018, 0.075, 0.055), uCorrupt);
            vec3 cloudUnderlit = mix(vec3(0.13, 0.17, 0.24), vec3(0.05, 0.28, 0.19), uCorrupt);
            vec3 cloudCol = mix(cloudDark, cloudUnderlit, smoothstep(0.45, 0.85, c2) * (0.45 + 0.55 * horizonFactor));
            sky = mix(sky, cloudCol, cloudMask * fadeHorizon * 0.68);

            // Crisp distant stars visible in breaks between clouds (mostly Stable Reality)
            float starVis = (1.0 - cloudMask) * smoothstep(0.14, 0.55, elev) * (1.0 - uCorrupt * 0.65);
            if (starVis > 0.02) {
              vec2 starCell = floor(dir.xz / (elev + 0.18) * 48.0);
              float sRnd = hash21(starCell);
              if (sRnd > 0.992) {
                float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + sRnd * 90.0);
                sky += vec3(0.75, 0.86, 1.0) * twinkle * starVis * 0.65;
              }
            }

            // Subtle overhead digital grid fractures when simulation corrupts
            if (uCorrupt > 0.04) {
              vec2 gUv = cloudUv * 3.4;
              vec2 gFrac = abs(fract(gUv - 0.5) - 0.5) / 0.03;
              float line = 1.0 - min(min(gFrac.x, gFrac.y), 1.0);
              float pulse = 0.65 + 0.35 * sin(uTime * 2.4 + dir.x * 6.0);
              float riftMask = smoothstep(0.20, 0.72, elev) * smoothstep(0.32, 0.82, c1);
              sky += vec3(0.0, 0.55, 0.35) * line * pulse * riftMask * uCorrupt * 0.36;
            }
          }

          // Smooth dark reflection below horizon to match abyss floor
          if (elev < 0.0) {
            vec3 abyssCol = mix(vec3(0.035, 0.048, 0.072), vec3(0.015, 0.068, 0.050), uCorrupt);
            sky = mix(sky, abyssCol, smoothstep(0.0, -0.22, elev));
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'nexus_sky_dome';
    this.mesh.frustumCulled = false;
    this.mesh.userData.skipGtao = true;
    this.mesh.renderOrder = -10;
  }

  public update(cameraPos: THREE.Vector3, elapsedTime: number, realityBlend: number): void {
    // Follow camera XZ/Y so horizon never shifts relative to track elevation
    this.mesh.position.copy(cameraPos);
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uCorrupt.value = realityBlend;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
