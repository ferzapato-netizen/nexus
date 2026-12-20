import * as THREE from 'three';

export interface DisposeOptions {
  disposeTextures?: boolean;
}

const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
] as const;

/**
 * Safely disposes all unique BufferGeometries and Materials in an Object3D subtree.
 * Set disposeTextures=true ONLY for imported external GLB subtrees whose textures
 * are not shared across ProceduralTexturePack.
 */
export function disposeObjectSubtree(
  root: THREE.Object3D,
  options: DisposeOptions = {}
): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }

    const matProp = mesh.material;
    if (!matProp) return;

    const mats = Array.isArray(matProp) ? matProp : [matProp];
    for (const mat of mats) {
      if (!mat || seenMats.has(mat)) continue;
      seenMats.add(mat);

      if (options.disposeTextures) {
        const matRecord = mat as unknown as Record<string, unknown>;
        for (const key of TEXTURE_KEYS) {
          const tex = matRecord[key];
          if (tex && tex instanceof THREE.Texture && !seenTex.has(tex)) {
            seenTex.add(tex);
            tex.dispose();
          }
        }
      }

      mat.dispose();
    }
  });
}
