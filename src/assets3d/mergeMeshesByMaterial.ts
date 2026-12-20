import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

interface Bucket {
  material: THREE.Material;
  geometries: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
  skipGtao: boolean;
}

/**
 * Merges static child meshes sharing the same Material inside a Group into
 * single combined BufferGeometries to slash WebGL draw-call overhead on integrated GPUs.
 * Dynamic/animated children listed in `preserveObjects` remain untouched.
 */
export interface BakeOptions {
  preserveObjects?: Set<THREE.Object3D>;
  disposeSourceGeometries?: boolean;
}

export function bakeStaticSubmeshesByMaterial(
  group: THREE.Group,
  options: BakeOptions = {}
): void {
  const preserveObjects = options.preserveObjects ?? new Set<THREE.Object3D>();
  const disposeSourceGeometries = options.disposeSourceGeometries ?? true;

  const buckets = new Map<THREE.Material, Bucket>();
  const toRemove: THREE.Mesh[] = [];

  group.updateMatrixWorld(true);
  const groupInv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  for (const child of [...group.children]) {
    if (preserveObjects.has(child)) continue;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) continue;
    if (Array.isArray(mesh.material) || !mesh.geometry || !mesh.material) continue;

    relMatrix.multiplyMatrices(groupInv, mesh.matrixWorld);
    let geom = mesh.geometry.clone();
    geom.applyMatrix4(relMatrix);

    if (geom.index) {
      const nonIdx = geom.toNonIndexed();
      geom.dispose();
      geom = nonIdx;
    }

    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals();
    }
    if (!geom.getAttribute('uv')) {
      const count = geom.getAttribute('position').count;
      geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    // Keep only standard attributes so mergeGeometries never rejects mismatched extra attributes
    for (const attrName of Object.keys(geom.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        geom.deleteAttribute(attrName);
      }
    }

    let bucket = buckets.get(mesh.material);
    if (!bucket) {
      bucket = {
        material: mesh.material,
        geometries: [],
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        skipGtao: Boolean(mesh.userData?.skipGtao),
      };
      buckets.set(mesh.material, bucket);
    } else {
      bucket.castShadow = bucket.castShadow || mesh.castShadow;
      bucket.receiveShadow = bucket.receiveShadow || mesh.receiveShadow;
      bucket.skipGtao = bucket.skipGtao && Boolean(mesh.userData?.skipGtao);
    }

    bucket.geometries.push(geom);
    toRemove.push(mesh);
  }

  if (toRemove.length === 0) return;

  const oldGeos = new Set<THREE.BufferGeometry>();
  for (const m of toRemove) {
    group.remove(m);
    if (disposeSourceGeometries && !preserveObjects.has(m)) {
      oldGeos.add(m.geometry);
    }
  }
  oldGeos.forEach((g) => g.dispose());

  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);

    if (bucket.geometries.length > 1) {
      bucket.geometries.forEach((g) => g.dispose());
    }
    if (!merged) continue;

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    if (bucket.skipGtao) {
      mergedMesh.userData.skipGtao = true;
    }
    group.add(mergedMesh);
  }
}
