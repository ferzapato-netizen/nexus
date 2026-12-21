import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export type ForwardAxis = '+z' | '-z' | '+x' | '-x';

export interface GlbNormalizationConfig {
  forwardAxis: ForwardAxis;
  yawOffsetDeg: number;
  scaleMultiplier: number;
  yOffset: number;
  targetLength?: number;
}

export const DEFAULT_GLB_NORMALIZATION: GlbNormalizationConfig = {
  forwardAxis: '+z',
  yawOffsetDeg: 0,
  scaleMultiplier: 1.0,
  yOffset: 0,
  targetLength: 4.65,
};

export interface RiggedVehicleModel {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  steerKnuckles: {
    fl: THREE.Group;
    fr: THREE.Group;
  };
  wheels: {
    fl: THREE.Object3D;
    fr: THREE.Object3D;
    rl: THREE.Object3D;
    rr: THREE.Object3D;
  };
  tailLightMaterials: THREE.MeshStandardMaterial[];
  thrusterMeshes: THREE.Mesh[];
  bodyPaintMaterials: THREE.MeshStandardMaterial[];
  accentEmissiveMaterials: THREE.MeshStandardMaterial[];
  corruptionShell?: THREE.Mesh;
  glbPivot?: THREE.Group;
  applyNormalization?: (cfg: GlbNormalizationConfig) => void;
}

const FORWARD_AXIS_YAW_RAD: Record<ForwardAxis, number> = {
  '+z': 0,
  '-z': Math.PI,
  '+x': -Math.PI / 2,
  '-x': Math.PI / 2,
};

/**
 * Computes a sensible initial forward-axis suggestion from horizontal bounding dimensions.
 * Models whose X extent is noticeably longer than Z typically face +X or -X instead of +Z.
 */
export function detectSuggestedForwardAxis(object: THREE.Object3D): ForwardAxis {
  const box = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.x > size.z * 1.15) {
    return '+x';
  }
  return '+z';
}

/**
 * Normalizes any imported GLB vehicle inside `pivot` so its forward nose points strictly to +Z,
 * length matches `targetLength * scaleMultiplier`, and bottom-center sits cleanly at (0, yOffset, 0).
 */
export function applyGlbNormalization(
  loaded: THREE.Object3D,
  pivot: THREE.Group,
  cfg: GlbNormalizationConfig
): void {
  const targetLength = cfg.targetLength ?? 4.65;
  const safeScaleMul = THREE.MathUtils.clamp(Number.isFinite(cfg.scaleMultiplier) ? cfg.scaleMultiplier : 1, 0.25, 3.0);
  const safeYawDeg = Number.isFinite(cfg.yawOffsetDeg) ? cfg.yawOffsetDeg : 0;
  const safeYOffset = Number.isFinite(cfg.yOffset) ? THREE.MathUtils.clamp(cfg.yOffset, -2.0, 2.0) : 0;

  // Reset local transforms before measuring native bounds
  loaded.position.set(0, 0, 0);
  loaded.rotation.set(0, 0, 0);
  loaded.scale.set(1, 1, 1);
  pivot.position.set(0, 0, 0);
  pivot.rotation.set(0, 0, 0);
  pivot.scale.set(1, 1, 1);

  if (loaded.parent !== pivot) {
    pivot.add(loaded);
  }

  pivot.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(loaded);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxHorizontal = Math.max(rawSize.z, rawSize.x, 0.001);
  const baseScale = (targetLength / maxHorizontal) * safeScaleMul;

  const axisYaw = FORWARD_AXIS_YAW_RAD[cfg.forwardAxis] ?? 0;
  const totalYaw = axisYaw + THREE.MathUtils.degToRad(safeYawDeg);

  loaded.scale.setScalar(baseScale);
  loaded.rotation.set(0, totalYaw, 0);
  loaded.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(loaded);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  // Align horizontal center to X=0, Z=0 and seat lowest vertex at yOffset
  loaded.position.set(-scaledCenter.x, -scaledBox.min.y + safeYOffset, -scaledCenter.z);
  loaded.updateMatrixWorld(true);
}

/**
 * Safely calibrates imported GLB PBR materials for NEXUS night lighting
 * without overwriting original colors, textures, or custom emissives.
 */
export function normalizeImportedGlbMaterial(mat: THREE.Material): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial && !(mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    return;
  }

  // Clamp reflection intensity to avoid blinding white sky blowouts on glossy imports
  const currentEnv = Number.isFinite(std.envMapIntensity) ? std.envMapIntensity : 1.0;
  std.envMapIntensity = Math.min(currentEnv, 0.75);

  // Preserve original color textures in sRGB; keep data maps strictly linear
  if (std.map && std.map.colorSpace !== THREE.SRGBColorSpace) {
    std.map.colorSpace = THREE.SRGBColorSpace;
    std.map.needsUpdate = true;
  }
  if (std.emissiveMap && std.emissiveMap.colorSpace !== THREE.SRGBColorSpace) {
    std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    std.emissiveMap.needsUpdate = true;
  }
  for (const dataMap of [std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap]) {
    if (dataMap && dataMap.colorSpace !== THREE.NoColorSpace) {
      dataMap.colorSpace = THREE.NoColorSpace;
      dataMap.needsUpdate = true;
    }
  }

  // Prevent pure-white mirror blowout when a GLB omits roughnessMap and exports roughness=0
  if (!std.roughnessMap && std.roughness < 0.18) {
    std.roughness = 0.18;
  }
  if (std.emissiveIntensity > 1.8) {
    std.emissiveIntensity = 1.8;
  }

  const phys = mat as THREE.MeshPhysicalMaterial;
  if (phys.isMeshPhysicalMaterial && phys.clearcoat > 0.75) {
    phys.clearcoat = 0.75;
    if (!phys.clearcoatRoughnessMap && phys.clearcoatRoughness < 0.12) {
      phys.clearcoatRoughness = 0.12;
    }
  }

  std.needsUpdate = true;
}

function buildRiggedFromGltfScene(
  loaded: THREE.Group,
  config?: Partial<GlbNormalizationConfig>
): RiggedVehicleModel {
  const pivot = new THREE.Group();
  pivot.name = 'glb_normalized_pivot';
  pivot.add(loaded);

  const suggestedAxis = config?.forwardAxis ?? detectSuggestedForwardAxis(loaded);
  const currentNorm: GlbNormalizationConfig = {
    ...DEFAULT_GLB_NORMALIZATION,
    ...config,
    forwardAxis: suggestedAxis,
  };

  applyGlbNormalization(loaded, pivot, currentNorm);

  const bodyPaintMaterials: THREE.MeshStandardMaterial[] = [];
  const accentEmissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const seenMats = new Set<THREE.Material>();

  loaded.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || seenMats.has(mat)) continue;
      seenMats.add(mat);
      normalizeImportedGlbMaterial(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial || (std as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        if (std.emissiveIntensity > 0.65 && std.emissive && std.emissive.getHex() !== 0x000000) {
          accentEmissiveMaterials.push(std);
        } else {
          bodyPaintMaterials.push(std);
        }
      }
    }
  });

  // Lightweight pooled wireframe glitch shell matching normalized vehicle bounds
  const bounds = new THREE.Box3().setFromObject(pivot);
  const bSize = new THREE.Vector3(2.1, 1.15, 4.65);
  const bCenter = new THREE.Vector3(0, 0.62, 0);
  if (!bounds.isEmpty()) {
    bounds.getSize(bSize);
    bounds.getCenter(bCenter);
  }
  const shellGeo = new THREE.BoxGeometry(
    Math.max(1.2, bSize.x * 1.04),
    Math.max(0.7, bSize.y * 1.05),
    Math.max(2.2, bSize.z * 1.03)
  );
  const shellMat = new THREE.MeshBasicMaterial({
    color: 0x00ff9d,
    wireframe: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const corruptionShell = new THREE.Mesh(shellGeo, shellMat);
  corruptionShell.name = 'corruption_shell';
  corruptionShell.position.copy(bCenter);
  corruptionShell.visible = false;
  corruptionShell.userData.skipGtao = true;

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  chassisGroup.add(pivot);
  chassisGroup.add(corruptionShell);
  root.add(chassisGroup);

  const findNode = (names: string[]): THREE.Object3D => {
    for (const name of names) {
      const match = loaded.getObjectByName(name);
      if (match) return match;
    }
    return new THREE.Group();
  };

  const fl = findNode(['wheel_fl', 'Wheel_FL', 'FL_Wheel']);
  const fr = findNode(['wheel_fr', 'Wheel_FR', 'FR_Wheel']);
  const rl = findNode(['wheel_rl', 'Wheel_RL', 'RL_Wheel']);
  const rr = findNode(['wheel_rr', 'Wheel_RR', 'RR_Wheel']);

  const steerFl = new THREE.Group();
  const steerFr = new THREE.Group();

  if (fl.parent) {
    steerFl.position.copy(fl.position);
    fl.position.set(0, 0, 0);
    fl.parent.add(steerFl);
    steerFl.add(fl);
  }
  if (fr.parent) {
    steerFr.position.copy(fr.position);
    fr.position.set(0, 0, 0);
    fr.parent.add(steerFr);
    steerFr.add(fr);
  }

  return {
    root,
    chassisGroup,
    steerKnuckles: { fl: steerFl, fr: steerFr },
    wheels: { fl, fr, rl, rr },
    tailLightMaterials: [],
    thrusterMeshes: [],
    bodyPaintMaterials,
    accentEmissiveMaterials,
    corruptionShell,
    glbPivot: pivot,
    applyNormalization: (cfg: GlbNormalizationConfig) => {
      applyGlbNormalization(loaded, pivot, cfg);
      const nextBounds = new THREE.Box3().setFromObject(pivot);
      if (!nextBounds.isEmpty()) {
        const s = new THREE.Vector3();
        const c = new THREE.Vector3();
        nextBounds.getSize(s);
        nextBounds.getCenter(c);
        corruptionShell.position.copy(c);
        corruptionShell.scale.set(
          Math.max(1.2, s.x * 1.04) / Math.max(1.2, bSize.x * 1.04),
          Math.max(0.7, s.y * 1.05) / Math.max(0.7, bSize.y * 1.05),
          Math.max(2.2, s.z * 1.03) / Math.max(2.2, bSize.z * 1.03)
        );
      }
    },
  };
}

export class ModelLoader {
  private gltfLoader: GLTFLoader;
  private gltfExporter: GLTFExporter;

  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.gltfExporter = new GLTFExporter();
  }

  /**
   * Loads an external GLB/glTF vehicle model from a URL with orientation normalization.
   */
  public async loadVehicleGLB(
    url: string,
    targetLengthOrConfig: number | Partial<GlbNormalizationConfig> = 4.65
  ): Promise<RiggedVehicleModel> {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
    const cfg =
      typeof targetLengthOrConfig === 'number'
        ? { targetLength: targetLengthOrConfig }
        : targetLengthOrConfig;
    return buildRiggedFromGltfScene(gltf.scene, cfg);
  }

  /**
   * Loads a binary .glb/.gltf directly from an ArrayBuffer (used for IndexedDB custom vehicle library).
   */
  public async loadVehicleGLBFromBuffer(
    buffer: ArrayBuffer,
    config?: Partial<GlbNormalizationConfig>
  ): Promise<RiggedVehicleModel> {
    const copy = buffer.slice(0);
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      this.gltfLoader.parse(copy, '', resolve, reject);
    });
    return buildRiggedFromGltfScene(gltf.scene, config);
  }

  /**
   * Exports any procedural Three.js Group (e.g. a vehicle or building) to a binary .glb file.
   */
  public exportToGLB(object: THREE.Object3D, filename: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.gltfExporter.parse(
        object,
        (result: ArrayBuffer | Record<string, unknown>) => {
          if (result instanceof ArrayBuffer) {
            const blob = new Blob([result], { type: 'model/gltf-binary' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename.endsWith('.glb') ? filename : `${filename}.glb`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            resolve();
          } else {
            const json = JSON.stringify(result, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename.endsWith('.gltf') ? filename : `${filename}.gltf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            resolve();
          }
        },
        (err: unknown) => reject(err),
        { binary: true }
      );
    });
  }
}
