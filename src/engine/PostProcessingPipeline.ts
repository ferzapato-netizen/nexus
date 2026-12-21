import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GamePhase, GraphicsQuality } from '../types/game';

export interface QualityPresetProfile {
  quality: GraphicsQuality;
  label: string;
  maxPixelRatio: number;
  shadowMapSize: 0 | 1024 | 2048;
  shadowsEnabled: boolean;
  postProcessingEnabled: boolean;
  bloomScale: number;
  aoEnabled: boolean;
  aoScale: number;
  speedBlurEnabled: boolean;
  particleDensity: number;
}

export const QUALITY_PROFILES: Record<GraphicsQuality, QualityPresetProfile> = {
  low: {
    quality: 'low',
    label: 'Bajo (Máx. FPS)',
    maxPixelRatio: 1.0,
    shadowMapSize: 0,
    shadowsEnabled: false,
    postProcessingEnabled: false,
    bloomScale: 0,
    aoEnabled: false,
    aoScale: 0,
    speedBlurEnabled: false,
    particleDensity: 0.4,
  },
  medium: {
    quality: 'medium',
    label: 'Medio (Intel iGPU)',
    maxPixelRatio: 1.0,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    postProcessingEnabled: true,
    bloomScale: 0.5,
    aoEnabled: false,
    aoScale: 0,
    speedBlurEnabled: false,
    particleDensity: 0.65,
  },
  high: {
    quality: 'high',
    label: 'Alto (Cinematográfico)',
    maxPixelRatio: 1.25,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    postProcessingEnabled: true,
    bloomScale: 0.75,
    aoEnabled: true,
    aoScale: 0.5,
    speedBlurEnabled: true,
    particleDensity: 1.0,
  },
};

/**
 * Reads user-saved graphics quality without creating any WebGL context.
 */
export function readSavedGraphicsQuality(): GraphicsQuality {
  try {
    const saved = localStorage.getItem('nexus_graphics_quality_v1');
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return 'medium';
}

/**
 * Picks initial quality from the already-created WebGLRenderer GPU string (zero extra probe contexts).
 */
export function detectQualityFromRenderer(gpuRenderer: string, isSoftwareGl: boolean): GraphicsQuality {
  if (isSoftwareGl) return 'low';
  try {
    const saved = localStorage.getItem('nexus_graphics_quality_v1');
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  // Default discrete desktop GPUs to High; Intel/AMD/Apple integrated GPUs to balanced Medium
  if (/NVIDIA|Radeon RX|GeForce|RTX|GTX/i.test(gpuRenderer)) {
    return 'high';
  }
  return 'medium';
}

/**
 * Computes approximate GPU VRAM footprint (MB) for offscreen post-processing render targets.
 * HalfFloat RGBA = 8 bytes/px; Depth24Stencil8 = 4 bytes/px.
 */
export function estimatePostProcessingVramMb(
  width: number,
  height: number,
  pixelRatio: number,
  quality: GraphicsQuality
): number {
  const profile = QUALITY_PROFILES[quality];
  if (!profile.postProcessingEnabled) return 0;

  const rtW = Math.max(1, Math.round(width * pixelRatio));
  const rtH = Math.max(1, Math.round(height * pixelRatio));
  const mb = (bytes: number) => bytes / (1024 * 1024);

  // EffectComposer ping-pong HalfFloat targets (rt1 + rt2) with depth/stencil
  const composerBytes = 2 * rtW * rtH * (8 + 4);

  // UnrealBloomPass: bright + 5 H/V mip pairs (each half of input bloom resolution)
  let bloomBytes = 0;
  if (profile.bloomScale > 0) {
    let bx = Math.max(1, Math.round((rtW * profile.bloomScale) / 2));
    let by = Math.max(1, Math.round((rtH * profile.bloomScale) / 2));
    bloomBytes += bx * by * 8; // renderTargetBright
    for (let i = 0; i < 5; i++) {
      bloomBytes += 2 * bx * by * 8; // H + V mip pair (no depth)
      bx = Math.max(1, Math.round(bx / 2));
      by = Math.max(1, Math.round(by / 2));
    }
  }

  // GTAOPass: normalRenderTarget (HalfFloat + Depth24Stencil8) + gtaoRenderTarget + pdRenderTarget
  let aoBytes = 0;
  if (profile.aoEnabled && profile.aoScale > 0) {
    const ax = Math.max(1, Math.floor(rtW * profile.aoScale));
    const ay = Math.max(1, Math.floor(rtH * profile.aoScale));
    aoBytes += ax * ay * (8 + 4) + 2 * ax * ay * 8;
  }

  return Math.round(mb(composerBytes + bloomBytes + aoBytes) * 10) / 10;
}

const NexusCinematicShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedBlur: { value: 0.0 },
    uVignette: { value: 0.24 },
    uContrast: { value: 1.05 },
    uCorrupt: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedBlur;
    uniform float uVignette;
    uniform float uContrast;
    uniform float uCorrupt;
    varying vec2 vUv;

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);

      vec3 col;
      if (uSpeedBlur > 0.001) {
        // Lightweight 4-tap radial peripheral speed blur (center stays sharp for driving clarity)
        float edgeMask = smoothstep(0.24, 0.78, dist) * uSpeedBlur;
        vec2 stepUv = center * edgeMask * 0.011;
        col = texture2D(tDiffuse, vUv).rgb * 0.44
            + texture2D(tDiffuse, vUv - stepUv).rgb * 0.24
            + texture2D(tDiffuse, vUv - stepUv * 2.0).rgb * 0.18
            + texture2D(tDiffuse, vUv + stepUv).rgb * 0.14;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle chromatic split only in Corrupt Reality + peripheral edges
      if (uCorrupt > 0.05) {
        float shift = dist * 0.0016 * uCorrupt;
        col.r = texture2D(tDiffuse, vUv + center * shift).r;
        col.b = texture2D(tDiffuse, vUv - center * shift).b;
      }

      // Filmic shadow-preserving contrast without crushing obsidian blacks
      col = max(vec3(0.0), (col - 0.5) * uContrast + 0.5);

      // Restrained framing vignette
      float vig = 1.0 - smoothstep(0.42, 0.96, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Adaptive WebGL2 post-processing pipeline built on Three.js EffectComposer.
 * - Low / SoftwareGL: Zero offscreen passes (direct renderer.render)
 * - Medium: HalfFloat HDR buffer + selective 0.5x UnrealBloom + cinematic vignette/contrast + OutputPass
 * - High: Adds true 0.5x GTAO ambient occlusion + 0.75x UnrealBloom + high-speed radial peripheral blur
 * All pass dimensions stay strictly scaled in physical pixels to prevent hidden DPR^2 or full-res allocations.
 */
export class PostProcessingPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private gtaoPass: GTAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private cinematicPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  private quality: GraphicsQuality = 'medium';
  private width = 1280;
  private height = 720;
  private postFallbackActive = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    isSoftwareGl: boolean,
    initialQuality: GraphicsQuality
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.isSoftwareGl = isSoftwareGl;
    this.setQuality(initialQuality);
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public getProfile(): QualityPresetProfile {
    return QUALITY_PROFILES[this.quality];
  }

  public isFallbackActive(): boolean {
    return this.postFallbackActive;
  }

  private getEffectivePixelRatio(profile: QualityPresetProfile): number {
    if (this.isSoftwareGl) return 1;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(dpr, profile.maxPixelRatio);
  }

  public setQuality(nextQuality: GraphicsQuality): void {
    this.quality = this.isSoftwareGl ? 'low' : nextQuality;
    this.postFallbackActive = false;
    this.buildPipeline();
  }

  /**
   * Fully tears down and recreates all offscreen render targets and pass shaders
   * (used on WebGL context restoration or quality transitions).
   */
  public rebuild(width?: number, height?: number, nextQuality?: GraphicsQuality): void {
    if (width !== undefined) this.width = Math.max(1, width);
    if (height !== undefined) this.height = Math.max(1, height);
    if (nextQuality !== undefined) {
      this.quality = this.isSoftwareGl ? 'low' : nextQuality;
    }
    this.postFallbackActive = false;
    this.buildPipeline();
  }

  private buildPipeline(): void {
    const profile = QUALITY_PROFILES[this.quality];
    const dpr = this.getEffectivePixelRatio(profile);
    const rtW = Math.max(1, Math.round(this.width * dpr));
    const rtH = Math.max(1, Math.round(this.height * dpr));

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height);

    this.disposeComposer();

    if (!profile.postProcessingEnabled) {
      return;
    }

    const gl = this.renderer.getContext();
    if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return;
    }

    try {
      const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: THREE.HalfFloatType,
        samples: 0,
      });

      this.composer = new EffectComposer(this.renderer, rt);
      // Keep composer strictly in physical pixel coordinates so addPass/setSize never multiply by DPR twice
      this.composer.setPixelRatio(1);
      this.composer.setSize(rtW, rtH);

      this.renderPass = new RenderPass(this.scene, this.camera);
      this.composer.addPass(this.renderPass);

      if (profile.aoEnabled && profile.aoScale > 0) {
        const aoScale = profile.aoScale;
        const aoW = Math.max(1, Math.floor(rtW * aoScale));
        const aoH = Math.max(1, Math.floor(rtH * aoScale));
        const gtaoPass = new GTAOPass(this.scene, this.camera, aoW, aoH);
        gtaoPass.output = GTAOPass.OUTPUT.Default;
        gtaoPass.updateGtaoMaterial({
          radius: 0.55,
          distanceExponent: 1.6,
          thickness: 1.2,
          scale: 1.0,
          samples: 8,
          distanceFallOff: 1.0,
        });
        gtaoPass.updatePdMaterial({
          lumaPhi: 8,
          depthPhi: 2,
          normalPhi: 3,
          radius: 3,
          rings: 2,
          samples: 6,
        });

        // Enforce scaled resolution inside EffectComposer.addPass() and resize() to prevent hidden full-res allocs
        const origSetSize = gtaoPass.setSize.bind(gtaoPass);
        gtaoPass.setSize = (w: number, h: number) => {
          origSetSize(Math.max(1, Math.floor(w * aoScale)), Math.max(1, Math.floor(h * aoScale)));
        };

        // Prevent transparent additive rain/mist/light cones/glass from poisoning GTAO depth/normals
        const hiddenForGtao: THREE.Object3D[] = [];
        const origRender = gtaoPass.render.bind(gtaoPass);
        gtaoPass.render = (rend, writeBuf, readBuf, deltaTime, maskActive) => {
          hiddenForGtao.length = 0;
          this.scene.traverse((obj) => {
            if (obj.visible && obj.userData?.skipGtao) {
              obj.visible = false;
              hiddenForGtao.push(obj);
            }
          });
          try {
            origRender(rend, writeBuf, readBuf, deltaTime, maskActive);
          } finally {
            for (let i = 0; i < hiddenForGtao.length; i++) {
              hiddenForGtao[i].visible = true;
            }
            hiddenForGtao.length = 0;
          }
        };

        this.gtaoPass = gtaoPass;
        this.composer.addPass(this.gtaoPass);
      }

      // Selective scaled HDR Bloom: 0.5x on Medium (Intel iGPU: 4x less bloom VRAM), 0.75x on High
      const bloomScale = Math.max(0.25, profile.bloomScale);
      const bloomW = Math.max(1, Math.round(rtW * bloomScale));
      const bloomH = Math.max(1, Math.round(rtH * bloomScale));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(bloomW, bloomH),
        0.15,
        0.20,
        1.45
      );
      const origBloomSetSize = bloomPass.setSize.bind(bloomPass);
      bloomPass.setSize = (w: number, h: number) => {
        origBloomSetSize(
          Math.max(1, Math.round(w * bloomScale)),
          Math.max(1, Math.round(h * bloomScale))
        );
      };
      this.bloomPass = bloomPass;
      this.composer.addPass(this.bloomPass);

      this.cinematicPass = new ShaderPass(NexusCinematicShader);
      this.composer.addPass(this.cinematicPass);

      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);
    } catch (err) {
      console.warn('NEXUS PostProcessingPipeline fallback to direct rendering:', err);
      this.disposeComposer();
      this.postFallbackActive = true;
    }
  }

  public resize(width: number, height: number): void {
    const nextW = Math.max(1, width);
    const nextH = Math.max(1, height);
    if (nextW === this.width && nextH === this.height) return;
    this.width = nextW;
    this.height = nextH;

    const profile = QUALITY_PROFILES[this.quality];
    const dpr = this.getEffectivePixelRatio(profile);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height);

    if (this.composer) {
      const rtW = Math.max(1, Math.round(this.width * dpr));
      const rtH = Math.max(1, Math.round(this.height * dpr));
      // Pass physical dimensions because composer._pixelRatio is locked to 1
      this.composer.setSize(rtW, rtH);
    }
  }

  public getDiagnosticsInfo(): {
    effectiveDpr: number;
    bloomActive: boolean;
    gtaoActive: boolean;
    cinematicActive: boolean;
    shadowMapSize: number;
    bloomScale: number;
    aoScale: number;
    estimatedPostVramMb: number;
    postFallbackActive: boolean;
  } {
    const profile = QUALITY_PROFILES[this.quality];
    const dpr = this.renderer.getPixelRatio();
    const active = Boolean(this.composer && profile.postProcessingEnabled && !this.postFallbackActive);
    return {
      effectiveDpr: dpr,
      bloomActive: Boolean(active && this.bloomPass),
      gtaoActive: Boolean(active && this.gtaoPass && profile.aoEnabled),
      cinematicActive: Boolean(active && this.cinematicPass),
      shadowMapSize: profile.shadowMapSize,
      bloomScale: active ? profile.bloomScale : 0,
      aoScale: active && profile.aoEnabled ? profile.aoScale : 0,
      estimatedPostVramMb: active ? estimatePostProcessingVramMb(this.width, this.height, dpr, this.quality) : 0,
      postFallbackActive: this.postFallbackActive,
    };
  }

  public render(phase: GamePhase, speedNormalized: number, realityBlend: number): void {
    const gl = this.renderer.getContext();
    if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return;
    }

    const profile = QUALITY_PROFILES[this.quality];
    if (!this.composer || !profile.postProcessingEnabled || this.postFallbackActive) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const isShowcase = phase === 'menu' || phase === 'prep' || phase === 'results';

    if (this.gtaoPass) {
      this.gtaoPass.enabled = true;
      this.gtaoPass.blendIntensity = isShowcase ? 0.52 : 0.36;
    }

    if (this.bloomPass) {
      this.bloomPass.strength = isShowcase ? 0.15 : THREE.MathUtils.lerp(0.14, 0.19, realityBlend);
      this.bloomPass.radius = isShowcase ? 0.20 : 0.19;
    }

    if (this.cinematicPass) {
      const speedBlur =
        profile.speedBlurEnabled && phase === 'racing'
          ? THREE.MathUtils.clamp((speedNormalized - 0.48) / 0.52, 0, 1) * 0.54
          : 0;
      this.cinematicPass.uniforms.uSpeedBlur.value = speedBlur;
      this.cinematicPass.uniforms.uVignette.value = isShowcase ? 0.20 : 0.14;
      this.cinematicPass.uniforms.uContrast.value = isShowcase ? 1.03 : 1.02;
      this.cinematicPass.uniforms.uCorrupt.value = realityBlend;
    }

    try {
      this.composer.render();
    } catch (err) {
      console.warn('NEXUS EffectComposer render failed; falling back to direct WebGL render:', err);
      this.disposeComposer();
      this.postFallbackActive = true;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  /**
   * Renders local 2-player split-screen directly in ONE WebGLRenderer using scissor viewports.
   * Avoids allocating duplicate HDR composer targets (ideal for Intel UHD + 8 GB RAM).
   */
  public renderSplitScreen(
    camA: THREE.PerspectiveCamera,
    camB: THREE.PerspectiveCamera,
    onBeforeCamera?: (cam: THREE.PerspectiveCamera, index: 0 | 1) => void
  ): void {
    const gl = this.renderer.getContext();
    if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return;
    }

    const w = this.width;
    const h = this.height;
    const halfW = Math.max(1, Math.floor(w * 0.5));
    const rightW = Math.max(1, w - halfW);

    this.renderer.setRenderTarget(null);
    this.renderer.setScissorTest(true);
    try {
      // Left viewport (Player 1)
      camA.aspect = halfW / Math.max(1, h);
      camA.updateProjectionMatrix();
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      onBeforeCamera?.(camA, 0);
      this.renderer.render(this.scene, camA);

      // Right viewport (Player 2)
      camB.aspect = rightW / Math.max(1, h);
      camB.updateProjectionMatrix();
      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      onBeforeCamera?.(camB, 1);
      this.renderer.render(this.scene, camB);
    } finally {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    }
  }

  private disposeComposer(): void {
    if (this.gtaoPass) {
      const internal = this.gtaoPass as unknown as {
        gtaoMaterial?: THREE.Material;
        blendMaterial?: THREE.Material;
        normalRenderTarget?: THREE.WebGLRenderTarget;
      };
      internal.gtaoMaterial?.dispose();
      internal.blendMaterial?.dispose();
      internal.normalRenderTarget?.depthTexture?.dispose();
      this.gtaoPass.dispose();
      this.gtaoPass = null;
    }
    if (this.bloomPass) {
      // Three.js 0.187.0 UnrealBloomPass.dispose() omits materialHighPassFilter
      const internalBloom = this.bloomPass as unknown as {
        materialHighPassFilter?: THREE.Material;
      };
      internalBloom.materialHighPassFilter?.dispose();
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose();
      this.outputPass = null;
    }
    if (this.cinematicPass) {
      this.cinematicPass.dispose();
      this.cinematicPass = null;
    }
    if (this.renderPass) {
      this.renderPass.dispose();
      this.renderPass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
  }

  public dispose(): void {
    this.disposeComposer();
  }
}
