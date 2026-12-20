import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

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
}

export class ModelLoader {
  private gltfLoader: GLTFLoader;
  private gltfExporter: GLTFExporter;

  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.gltfExporter = new GLTFExporter();
  }

  /**
   * Loads an external GLB/glTF vehicle model and binds wheel/chassis nodes by naming convention:
   * wheel_fl, wheel_fr, wheel_rl, wheel_rr, chassis
   */
  public async loadVehicleGLB(url: string, targetLength = 4.6): Promise<RiggedVehicleModel> {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });

    const loaded = gltf.scene;
    const box = new THREE.Box3().setFromObject(loaded);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHorizontal = Math.max(size.z, size.x, 0.001);
    const scale = targetLength / maxHorizontal;
    loaded.scale.setScalar(scale);

    // Recompute bounds after scaling and seat bottom-center at origin
    loaded.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(loaded);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    loaded.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

    loaded.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    const root = new THREE.Group();
    const chassisGroup = new THREE.Group();
    chassisGroup.name = 'chassis';
    chassisGroup.add(loaded);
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
    };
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
