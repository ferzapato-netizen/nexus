import * as THREE from 'three';

/**
 * Generates a realistic Cyber-Gothic Overcast Night PMREM environment.
 * Calibrated luminance prevents blown-out white glare on clearcoat bodywork,
 * smoked glass canopies, and wet asphalt puddles while preserving rich directional
 * sky reflections and restrained city accents.
 */
export function createNightCityEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0d131f);

  // Overcast slate-blue atmospheric sky dome + horizon band (restrained luminance prevents white glare on clearcoat paint)
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0x162030,
    side: THREE.BackSide,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(28, 18, 12), domeMat);
  envScene.add(dome);

  const horizonRing = new THREE.Mesh(
    new THREE.CylinderGeometry(24, 24, 7.5, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x202d42, side: THREE.BackSide })
  );
  horizonRing.position.y = 1.4;
  envScene.add(horizonRing);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(50, 50),
    new THREE.MeshBasicMaterial({ color: 0x070a10 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4;
  envScene.add(floor);

  // Diffused overcast cloud strip (sculpts car haunches & wet tarmac without white clipping)
  const overheadStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 28),
    new THREE.MeshBasicMaterial({ color: 0x5c7191 })
  );
  overheadStrip.position.set(0, 14, 0);
  overheadStrip.rotation.x = Math.PI / 2;
  envScene.add(overheadStrip);

  const sideFillStripL = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 2.2),
    new THREE.MeshBasicMaterial({ color: 0x3b3663 })
  );
  sideFillStripL.position.set(-14, 6.2, 0);
  sideFillStripL.lookAt(0, 1, 0);
  envScene.add(sideFillStripL);

  const sideFillStripR = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 2.2),
    new THREE.MeshBasicMaterial({ color: 0x2f4b69 })
  );
  sideFillStripR.position.set(14, 6.2, 0);
  sideFillStripR.lookAt(0, 1, 0);
  envScene.add(sideFillStripR);

  // Saturated vertical city skyline reflection bands (keeps vehicle flanks & tarmac rich)
  const palette = [0x4c6282, 0x453273, 0x167856, 0x7d1f34, 0x3b4e69, 0x4a6080];
  const colGeo = new THREE.PlaneGeometry(1.5, 8.5);
  const colMaterials: THREE.MeshBasicMaterial[] = palette.map(
    (c) => new THREE.MeshBasicMaterial({ color: c })
  );

  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2;
    const radius = 17 + (i % 3) * 2;
    const col = new THREE.Mesh(colGeo, colMaterials[i % colMaterials.length]);
    col.position.set(Math.sin(angle) * radius, 1.8 + (i % 3) * 1.2, Math.cos(angle) * radius);
    col.lookAt(0, col.position.y, 0);
    envScene.add(col);
  }

  const target = pmrem.fromScene(envScene, 0.045);
  const texture = target.texture;

  envScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
  pmrem.dispose();

  return texture;
}
