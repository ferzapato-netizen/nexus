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
    bloomScale: 0.5,
    aoEnabled: true,
    speedBlurEnabled: true,
    particleDensity: 1.0,
  },
};

export function detectDefaultQuality(isSoftwareGl: boolean): GraphicsQuality {
  if (isSoftwareGl) return 'low';
  try {
    const saved = localStorage.getItem('nexus_graphics_quality_v1');
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      // Default integrated Intel/AMD/Apple mobile-class GPUs to balanced Medium; discrete GPUs to High
      if (/NVIDIA|Radeon RX|GeForce|RTX|GTX/i.test(gpu)) {
        return 'high';
      }
    }
  } catch {
    // Fallback to medium
  }
  return 'medium';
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
 * - Medium: HalfFloat HDR buffer + selective half-res UnrealBloom + cinematic vignette/contrast + OutputPass
 * - High: Adds lightweight GTAO ambient occlusion (stronger in Menu showcase) + high-speed radial peripheral blur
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

  public setQuality(nextQuality: GraphicsQuality): void {
    this.quality = this.isSoftwareGl ? 'low' : nextQuality;
    const profile = QUALITY_PROFILES[this.quality];

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio));
    this.renderer.setSize(this.width, this.height);

    this.disposeComposer();

    if (!profile.postProcessingEnabled) {
      return;
    }

    const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio));
    this.composer.setSize(this.width, this.height);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    if (profile.aoEnabled) {
      // Lightweight GTAO at half-resolution for grounded crevices without halving iGPU FPS
      const aoW = Math.max(1, Math.floor(this.width * 0.5));
      const aoH = Math.max(1, Math.floor(this.height * 0.5));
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

    // Selective HDR Bloom: threshold (1.22) keeps neon & LED optics vivid without blooming tarmac or paint
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.26,
      0.25,
      1.22
    );
    this.composer.addPass(this.bloomPass);

    this.cinematicPass = new ShaderPass(NexusCinematicShader);
    this.composer.addPass(this.cinematicPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const profile = QUALITY_PROFILES[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio));
    this.renderer.setSize(this.width, this.height);

    if (this.composer) {
      this.composer.setSize(this.width, this.height);
    }
    if (this.gtaoPass) {
      this.gtaoPass.setSize(
        Math.max(1, Math.floor(this.width * 0.5)),
        Math.max(1, Math.floor(this.height * 0.5))
      );
    }
  }

  public getDiagnosticsInfo(): {
    effectiveDpr: number;
    bloomActive: boolean;
    gtaoActive: boolean;
    cinematicActive: boolean;
    shadowMapSize: number;
  } {
    const profile = QUALITY_PROFILES[this.quality];
    return {
      effectiveDpr: this.renderer.getPixelRatio(),
      bloomActive: Boolean(this.bloomPass && this.composer && profile.postProcessingEnabled),
      gtaoActive: Boolean(this.gtaoPass && this.composer && profile.aoEnabled),
      cinematicActive: Boolean(this.cinematicPass && this.composer && profile.postProcessingEnabled),
      shadowMapSize: profile.shadowMapSize,
    };
  }

  public render(phase: GamePhase, speedNormalized: number, realityBlend: number): void {
    const profile = QUALITY_PROFILES[this.quality];
    if (!this.composer || !profile.postProcessingEnabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const isShowcase = phase === 'menu' || phase === 'prep' || phase === 'results';

    if (this.gtaoPass) {
      // Enable AO in cinematic showcase and High mode driving without crushing dark crevices black
      this.gtaoPass.enabled = true;
      this.gtaoPass.blendIntensity = isShowcase ? 0.52 : 0.36;
    }

    if (this.bloomPass) {
      this.bloomPass.strength = isShowcase ? 0.26 : THREE.MathUtils.lerp(0.22, 0.32, realityBlend);
      this.bloomPass.radius = isShowcase ? 0.26 : 0.24;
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

    this.composer.render();
  }

  private disposeComposer(): void {
    if (this.gtaoPass) {
      const internal = this.gtaoPass as unknown as {
        gtaoMaterial?: THREE.Material;
        blendMaterial?: THREE.Material;
      };
      internal.gtaoMaterial?.dispose();
      internal.blendMaterial?.dispose();
      this.gtaoPass.dispose();
      this.gtaoPass = null;
    }
    if (this.bloomPass) {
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
