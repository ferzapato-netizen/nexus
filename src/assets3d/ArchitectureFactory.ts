import * as THREE from 'three';
import { TrackDefinition } from '../types/game';
import { ProceduralTexturePack } from './ProceduralMaterials';
import { bakeStaticSubmeshesByMaterial } from './mergeMeshesByMaterial';

export interface TrackSceneryHandle {
  group: THREE.Group;
  monolithsGroup: THREE.Group;
  update: (elapsedTime: number, realityBlend: number) => void;
}

const _dummy = new THREE.Object3D();
const _mistStable = new THREE.Color(0x283447);
const _mistCorrupt = new THREE.Color(0x0b5239);
const _beamStable = new THREE.Color(0x7089ad);
const _beamCorrupt = new THREE.Color(0x00d988);

/**
 * Generates monumental cyberpunk-gothic urban depth:
 * - Matte brutalist concrete vs. brushed dark gothic steel vs. recessed stained glass
 * - 3 dense megastructure archetypes + trackside industrial reactor/turbine bulkheads
 * - High-speed ribbed tunnel shells with longitudinal cladding streaks
 * - Dark reflective abyss bay (Stable) morphing into Matrix grid & pillars (Corrupt)
 * - Soft Normal-blended bay mist & restrained architectural light shafts (zero glare blowout)
 */
export function buildSectorArchitecture(
  curve: THREE.CatmullRomCurve3,
  trackDef: TrackDefinition,
  textures: ProceduralTexturePack
): TrackSceneryHandle {
  const group = new THREE.Group();
  group.name = 'sector_architecture';

  const roadHalf = trackDef.roadWidth * 0.5;

  // --- Calibrated Architectural Materials (clear roughness/metalness differentiation + visible silhouettes) ---
  const darkConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x262e3d,
    normalMap: textures.concreteNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.86,
    metalness: 0.10,
    envMapIntensity: 0.98,
  });

  const gothicMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2d374a,
    normalMap: textures.concreteNormalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.36,
    metalness: 0.84,
    envMapIntensity: 1.20,
  });

  const towerMat = new THREE.MeshStandardMaterial({
    color: 0x222938,
    map: textures.towerMap,
    normalMap: textures.concreteNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    emissive: 0xdbe8fa,
    emissiveMap: textures.towerEmissiveMap,
    emissiveIntensity: 0.72,
    roughness: 0.64,
    metalness: 0.34,
    envMapIntensity: 1.02,
  });

  const towerSetbackMat = new THREE.MeshStandardMaterial({
    color: 0x1c2230,
    map: textures.towerMap,
    normalMap: textures.concreteNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    emissive: 0xabc0db,
    emissiveMap: textures.towerEmissiveMap,
    emissiveIntensity: 0.58,
    roughness: 0.74,
    metalness: 0.24,
    envMapIntensity: 0.96,
  });

  const stainedGlassMat = new THREE.MeshStandardMaterial({
    map: textures.stainedGlassMap,
    emissive: 0x6f43b8,
    emissiveMap: textures.stainedGlassMap,
    emissiveIntensity: 0.92,
    roughness: 0.18,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });

  const emeraldBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x00cc7d,
    emissive: 0x00cc7d,
    emissiveIntensity: 1.15,
    roughness: 0.25,
  });

  const crimsonBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xd91c3c,
    emissive: 0xd91c3c,
    emissiveIntensity: 1.15,
    roughness: 0.25,
  });

  const coldWhiteBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xcce0f5,
    emissive: 0xcce0f5,
    emissiveIntensity: 1.25,
    roughness: 0.24,
  });

  // --- 1. Dark Reflective Bay / Digital Matrix Abyss Floor ---
  const voidGeo = new THREE.PlaneGeometry(1600, 1600);
  voidGeo.rotateX(-Math.PI / 2);
  const voidMat = new THREE.MeshStandardMaterial({
    color: 0x070a10,
    map: textures.digitalGridMap,
    emissive: 0x00a86b,
    emissiveMap: textures.digitalGridMap,
    emissiveIntensity: 0.04,
    roughness: 0.22,
    metalness: 0.68,
    envMapIntensity: 1.05,
  });
  const uvAttr = voidGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * 21, uvAttr.getY(i) * 21);
  }
  uvAttr.needsUpdate = true;
  const voidFloor = new THREE.Mesh(voidGeo, voidMat);
  voidFloor.position.set(110, -34, 40);
  group.add(voidFloor);

  const cathedralCache = createCathedralGeometryCache();

  // --- 2. Monumental Start / Finish Cathedral Gate ---
  const startPos = curve.getPointAt(0);
  const startTan = curve.getTangentAt(0).normalize();
  const gateGroup = buildGothicCathedralComplex(
    trackDef.roadWidth + 8.4,
    29,
    gothicMetalMat,
    darkConcreteMat,
    stainedGlassMat,
    coldWhiteBeaconMat,
    crimsonBeaconMat,
    true,
    false,
    cathedralCache
  );
  gateGroup.position.copy(startPos);
  gateGroup.lookAt(startPos.clone().add(startTan));
  group.add(gateGroup);

  // Dense track curve lookup used to guarantee zero building/pier/turbine/mist intrusions onto ANY curve
  const curveSamples = curve.getSpacedPoints(420);
  const isNearTrack = (x: number, z: number, minDist: number): boolean => {
    const minDistSq = minDist * minDist;
    for (let i = 0; i < curveSamples.length; i++) {
      const dx = curveSamples[i].x - x;
      const dz = curveSamples[i].z - z;
      if (dx * dx + dz * dz < minDistSq) return true;
    }
    return false;
  };

  // --- 3. Cathedral Corridors & Elevated Gothic Skybridges ---
  const archSpan = trackDef.roadWidth + 7.4;
  const _pierUp = new THREE.Vector3(0, 1, 0);
  const _pierRight = new THREE.Vector3();
  for (const [startT, endT] of trackDef.cathedralIntervals) {
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const t = (startT + ((endT - startT) * i) / steps) % 1;
      const pt = curve.getPointAt(t);
      const tan = curve.getTangentAt(t).normalize();
      _pierRight.crossVectors(_pierUp, tan).normalize();
      const pierOffset = archSpan * 0.5 + 6.4;
      const leftPierClear = !isNearTrack(
        pt.x - _pierRight.x * pierOffset,
        pt.z - _pierRight.z * pierOffset,
        roadHalf + 2.8
      );
      const rightPierClear = !isNearTrack(
        pt.x + _pierRight.x * pierOffset,
        pt.z + _pierRight.z * pierOffset,
        roadHalf + 2.8
      );
      const isMajor = i % 2 === 0;
      const arch = buildGothicCathedralComplex(
        archSpan,
        isMajor ? 25 : 21,
        gothicMetalMat,
        darkConcreteMat,
        stainedGlassMat,
        isMajor ? coldWhiteBeaconMat : emeraldBeaconMat,
        crimsonBeaconMat,
        false,
        isMajor,
        cathedralCache,
        leftPierClear,
        rightPierClear
      );
      arch.position.copy(pt);
      arch.lookAt(pt.clone().add(tan));
      group.add(arch);
    }
  }

  disposeCathedralGeometryCache(cathedralCache);

  // --- 4. High-Speed Ribbed Industrial Tunnels (spline-following vaulted shell + InstancedMesh ribs) ---
  const tunnelArchShape = buildTunnelRibShape(roadHalf + 2.55, 9.8);
  const tunnelRibGeo = new THREE.ExtrudeGeometry(tunnelArchShape, {
    depth: 2.8,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.11,
    bevelSegments: 1,
  });
  tunnelRibGeo.translate(0, 0, -1.4);

  const tunnelShellMat = new THREE.MeshStandardMaterial({
    color: 0x263040,
    map: textures.tunnelWallMap,
    normalMap: textures.tunnelNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    emissive: 0x0c1320,
    emissiveIntensity: 0.18,
    roughness: 0.50,
    metalness: 0.52,
    envMapIntensity: 1.05,
    side: THREE.FrontSide,
  });

  const tunnelLightGeo = new THREE.BoxGeometry(2.6, 0.16, 0.42);
  const ribMatrices: THREE.Matrix4[] = [];
  const whiteLightMatrices: THREE.Matrix4[] = [];
  const crimsonLightMatrices: THREE.Matrix4[] = [];
  const _ribMat = new THREE.Matrix4();
  const _childMat = new THREE.Matrix4();
  const _upWorld = new THREE.Vector3(0, 1, 0);
  const _ribRight = new THREE.Vector3();
  const _ribUp = new THREE.Vector3();
  const _ribForward = new THREE.Vector3();

  for (const [startT, endT] of trackDef.tunnelIntervals) {
    const ribCount = 20;
    const shellSegs = 28;
    const arcSteps = 14;
    const shellRadius = roadHalf + 2.85;

    // Build continuous curved tunnel shell strictly following the track curve (zero straight-chord intrusions)
    const shellPos = new Float32Array((shellSegs + 1) * (arcSteps + 1) * 3);
    const shellUv = new Float32Array((shellSegs + 1) * (arcSteps + 1) * 2);
    const shellIndices: number[] = [];

    for (let s = 0; s <= shellSegs; s++) {
      const t = startT + ((endT - startT) * s) / shellSegs;
      const pt = curve.getPointAt(t % 1);
      const tan = curve.getTangentAt(t % 1).normalize();
      const right = new THREE.Vector3().crossVectors(_upWorld, tan).normalize();
      const up = new THREE.Vector3().crossVectors(tan, right).normalize();
      const vCoord = (s / shellSegs) * 14;

      for (let a = 0; a <= arcSteps; a++) {
        const theta = (a / arcSteps) * Math.PI; // 0 (right base) -> PI/2 (roof) -> PI (left base)
        const lat = Math.cos(theta) * shellRadius;
        const elev = Math.sin(theta) * 10.2 - 0.35;
        const vIdx = s * (arcSteps + 1) + a;

        shellPos[vIdx * 3] = pt.x + right.x * lat + up.x * elev;
        shellPos[vIdx * 3 + 1] = pt.y + right.y * lat + up.y * elev;
        shellPos[vIdx * 3 + 2] = pt.z + right.z * lat + up.z * elev;

        shellUv[vIdx * 2] = (a / arcSteps) * 2.0;
        shellUv[vIdx * 2 + 1] = vCoord;

        if (s < shellSegs && a < arcSteps) {
          const i0 = vIdx;
          const i1 = vIdx + 1;
          const i2 = (s + 1) * (arcSteps + 1) + a;
          const i3 = i2 + 1;
          // Inward-facing vault normals pointing toward road center
          shellIndices.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }

    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute('position', new THREE.BufferAttribute(shellPos, 3));
    shellGeo.setAttribute('uv', new THREE.BufferAttribute(shellUv, 2));
    shellGeo.setIndex(shellIndices);
    shellGeo.computeVertexNormals();
    const shellMesh = new THREE.Mesh(shellGeo, tunnelShellMat);
    shellMesh.receiveShadow = true;
    group.add(shellMesh);

    for (let i = 0; i <= ribCount; i++) {
      const t = startT + ((endT - startT) * i) / ribCount;
      const pt = curve.getPointAt(t % 1);
      _ribForward.copy(curve.getTangentAt(t % 1)).normalize();
      _ribRight.crossVectors(_upWorld, _ribForward).normalize();
      _ribUp.crossVectors(_ribForward, _ribRight).normalize();

      _ribMat.makeBasis(_ribRight, _ribUp, _ribForward);
      _ribMat.setPosition(pt);
      ribMatrices.push(_ribMat.clone());

      if (i % 2 === 0) {
        _childMat.makeTranslation(0, 9.15, 0);
        _childMat.premultiply(_ribMat);
        if (i % 4 === 0) {
          crimsonLightMatrices.push(_childMat.clone());
        } else {
          whiteLightMatrices.push(_childMat.clone());
        }
      }
    }
  }

  const addInstancedBatch = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[]
  ) => {
    if (matrices.length === 0) {
      geo.dispose();
      return;
    }
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };

  addInstancedBatch(tunnelRibGeo, gothicMetalMat, ribMatrices);
  if (whiteLightMatrices.length > 0 || crimsonLightMatrices.length > 0) {
    if (whiteLightMatrices.length > 0) {
      addInstancedBatch(tunnelLightGeo, coldWhiteBeaconMat, whiteLightMatrices);
    }
    if (crimsonLightMatrices.length > 0) {
      addInstancedBatch(
        whiteLightMatrices.length > 0 ? tunnelLightGeo.clone() : tunnelLightGeo,
        crimsonBeaconMat,
        crimsonLightMatrices
      );
    }
  } else {
    tunnelLightGeo.dispose();
  }

  // (curveSamples & isNearTrack declared above for cathedral outer pier clearance checks)

  // --- 5. Track Support Pylons + Trackside Industrial Turbine Bulkheads ---
  const pylonSamples = 52;
  const pylonGeo = new THREE.BoxGeometry(2.6, 46, 2.8);
  const pylonInst = new THREE.InstancedMesh(pylonGeo, darkConcreteMat, pylonSamples);
  for (let i = 0; i < pylonSamples; i++) {
    const t = i / pylonSamples;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    _dummy.position.set(pt.x, pt.y - 23.45, pt.z);
    _dummy.rotation.set(0, Math.atan2(tan.x, tan.z), 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    pylonInst.setMatrixAt(i, _dummy.matrix);
  }
  pylonInst.instanceMatrix.needsUpdate = true;
  pylonInst.computeBoundingSphere();
  group.add(pylonInst);

  // Monumental Industrial Reactor/Turbine Bulkheads flanking track canyons (full corner-radius clearance)
  const turbineAnchorTs = [0.16, 0.21, 0.56, 0.61, 0.80];
  const validTurbines: Array<{ wx: number; wy: number; wz: number; rotY: number; rx: number; rz: number; side: number }> = [];
  turbineAnchorTs.forEach((t, idx) => {
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = idx % 2 === 0 ? 1 : -1;
    const dist = roadHalf + 15.5;
    const wx = pt.x + right.x * side * dist;
    const wz = pt.z + right.z * side * dist;
    if (!isNearTrack(wx, wz, roadHalf + 11.5)) {
      validTurbines.push({
        wx,
        wy: pt.y + 7.8,
        wz,
        rotY: Math.atan2(tan.x, tan.z),
        rx: right.x,
        rz: right.z,
        side,
      });
    }
  });

  if (validTurbines.length > 0) {
    const wallGeo = new THREE.BoxGeometry(4.5, 22, 18);
    const ringGeo = new THREE.TorusGeometry(4.6, 0.72, 10, 20);
    ringGeo.rotateY(Math.PI / 2);
    const coreDiscGeo = new THREE.CylinderGeometry(4.2, 4.2, 1.4, 18);
    coreDiscGeo.rotateZ(Math.PI / 2);
    const rimStripGeo = new THREE.BoxGeometry(0.28, 0.36, 17.6);
    const beaconGeo = new THREE.BoxGeometry(0.32, 15.0, 0.32);

    const turbWallInst = new THREE.InstancedMesh(wallGeo, towerSetbackMat, validTurbines.length);
    const turbRingInst = new THREE.InstancedMesh(ringGeo, gothicMetalMat, validTurbines.length);
    const turbCoreInst = new THREE.InstancedMesh(
      coreDiscGeo,
      new THREE.MeshStandardMaterial({ color: 0x0d121a, roughness: 0.82, metalness: 0.28 }),
      validTurbines.length
    );
    const turbRimInst = new THREE.InstancedMesh(rimStripGeo, emeraldBeaconMat, validTurbines.length * 2);
    const turbBeaconInst = new THREE.InstancedMesh(beaconGeo, coldWhiteBeaconMat, validTurbines.length);

    validTurbines.forEach((tb, idx) => {
      _dummy.position.set(tb.wx, tb.wy, tb.wz);
      _dummy.rotation.set(0, tb.rotY, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      turbWallInst.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(tb.wx - tb.rx * tb.side * 2.1, tb.wy, tb.wz - tb.rz * tb.side * 2.1);
      _dummy.updateMatrix();
      turbRingInst.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(tb.wx - tb.rx * tb.side * 1.9, tb.wy, tb.wz - tb.rz * tb.side * 1.9);
      _dummy.updateMatrix();
      turbCoreInst.setMatrixAt(idx, _dummy.matrix);

      // Upper & lower recessed collar strips facing the circuit for architectural scale
      for (let s = 0; s < 2; s++) {
        _dummy.position.set(
          tb.wx - tb.rx * tb.side * 2.38,
          tb.wy + (s === 0 ? 7.6 : -6.2),
          tb.wz - tb.rz * tb.side * 2.38
        );
        _dummy.updateMatrix();
        turbRimInst.setMatrixAt(idx * 2 + s, _dummy.matrix);
      }

      _dummy.position.set(tb.wx - tb.rx * tb.side * 2.42, tb.wy + 0.5, tb.wz - tb.rz * tb.side * 2.42);
      _dummy.updateMatrix();
      turbBeaconInst.setMatrixAt(idx, _dummy.matrix);
    });
    [turbWallInst, turbRingInst, turbCoreInst, turbRimInst, turbBeaconInst].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    });
  }

  // --- 6. Deep Multi-Layered Brutalist-Gothic Megacity (3 Archetypes + Distant Skyline) ---
  interface TowerSpec {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    ry: number;
    archetype: 0 | 1 | 2;
    hasSign: boolean;
  }

  const towers: TowerSpec[] = [];
  for (let i = 0; i < 220; i++) {
    const t = (i * 0.6180339887) % 1;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();

    const archetype = (i % 3) as 0 | 1 | 2;
    const height = 64 + ((i * 37) % 160);
    const width = 12 + ((i * 13) % 18);
    const depth = 12 + ((i * 19) % 19);

    // Account for worst-case podium/collar corner half-diagonal so NO building corner can ever clip the road
    const podiumScale = archetype === 1 ? 1.24 : 1.04;
    const maxFootprintRadius = 0.5 * Math.hypot(width * podiumScale, depth * podiumScale) + 5.2;

    const side = i % 2 === 0 ? 1 : -1;
    const dist = roadHalf + maxFootprintRadius + 6 + ((i * 41) % 108);
    const bx = pt.x + right.x * side * dist;
    const bz = pt.z + right.z * side * dist;

    if (isNearTrack(bx, bz, roadHalf + maxFootprintRadius)) continue;

    towers.push({
      x: bx,
      z: bz,
      w: width,
      h: height,
      d: depth,
      ry: Math.atan2(tan.x, tan.z) + (i % 5 === 0 ? 0.35 : 0),
      archetype,
      hasSign: dist < 60 && i % 4 === 0,
    });
  }

  const archA = towers.filter((t) => t.archetype === 0);
  const archB = towers.filter((t) => t.archetype === 1);
  const archC = towers.filter((t) => t.archetype === 2);

  // Archetype A: Towering Gothic Monoliths (micro-scale facade + stepped crown + twin spires)
  if (archA.length > 0) {
    const shaftA = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, archA.length);
    const crownA = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.46, 1, 4),
      gothicMetalMat,
      archA.length
    );
    const pinnaclesA = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.18, 1, 4),
      gothicMetalMat,
      archA.length * 2
    );

    archA.forEach((b, idx) => {
      const baseY = -34 + b.h * 0.5;
      _dummy.position.set(b.x, baseY, b.z);
      _dummy.rotation.set(0, b.ry, 0);
      _dummy.scale.set(b.w, b.h, b.d);
      _dummy.updateMatrix();
      shaftA.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(b.x, -34 + b.h + 15, b.z);
      _dummy.rotation.set(0, b.ry + Math.PI / 4, 0);
      _dummy.scale.set(b.w * 0.58, 30, b.d * 0.58);
      _dummy.updateMatrix();
      crownA.setMatrixAt(idx, _dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const s = p === 0 ? -1 : 1;
        const ox = Math.cos(b.ry) * s * b.w * 0.38;
        const oz = -Math.sin(b.ry) * s * b.w * 0.38;
        _dummy.position.set(b.x + ox, -34 + b.h + 8.5, b.z + oz);
        _dummy.rotation.set(0, b.ry, 0);
        _dummy.scale.set(b.w * 0.30, 17, b.d * 0.30);
        _dummy.updateMatrix();
        pinnaclesA.setMatrixAt(idx * 2 + p, _dummy.matrix);
      }
    });
    [shaftA, crownA, pinnaclesA].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    });
  }

  // Archetype B: Brutalist Stepped Citadels (windowed podium + collar trim + dark steel upper tower + mast)
  if (archB.length > 0) {
    const baseB = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, archB.length);
    const collarB = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), gothicMetalMat, archB.length);
    const upperB = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerSetbackMat, archB.length);
    const mastB = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.28, 1, 6),
      gothicMetalMat,
      archB.length
    );

    archB.forEach((b, idx) => {
      const h1 = b.h * 0.52;
      const h2 = b.h * 0.52;
      _dummy.position.set(b.x, -34 + h1 * 0.5, b.z);
      _dummy.rotation.set(0, b.ry, 0);
      _dummy.scale.set(b.w * 1.22, h1, b.d * 1.22);
      _dummy.updateMatrix();
      baseB.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(b.x, -34 + h1 + 1.0, b.z);
      _dummy.scale.set(b.w * 1.28, 2.2, b.d * 1.28);
      _dummy.updateMatrix();
      collarB.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(b.x, -34 + h1 + h2 * 0.5, b.z);
      _dummy.scale.set(b.w * 0.74, h2, b.d * 0.74);
      _dummy.updateMatrix();
      upperB.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(b.x, -34 + h1 + h2 + 9, b.z);
      _dummy.scale.set(1, 18, 1);
      _dummy.updateMatrix();
      mastB.setMatrixAt(idx, _dummy.matrix);
    });
    [baseB, collarB, upperB, mastB].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    });
  }

  // Archetype C: Cylindrical Brutalist Reactor Towers (inspired by 00:04–00:05 video skyline)
  if (archC.length > 0) {
    const shaftC = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.62, 0.74, 1, 10),
      towerMat,
      archC.length
    );
    const collarC = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.80, 0.80, 1, 10),
      darkConcreteMat,
      archC.length
    );

    archC.forEach((b, idx) => {
      _dummy.position.set(b.x, -34 + b.h * 0.5, b.z);
      _dummy.rotation.set(0, b.ry, 0);
      _dummy.scale.set(b.w * 0.92, b.h, b.d * 0.92);
      _dummy.updateMatrix();
      shaftC.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(b.x, -34 + b.h * 0.78, b.z);
      _dummy.scale.set(b.w * 0.96, 7.5, b.d * 0.96);
      _dummy.updateMatrix();
      collarC.setMatrixAt(idx, _dummy.matrix);
    });
    [shaftC, collarC].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    });
  }

  // Distant 360° Atmospheric Skyline Mega-Spires (strictly outside track perimeter + safety margin)
  const farSpireCount = 48;
  const farSpireGeo = new THREE.ConeGeometry(0.65, 1, 4);
  const farSpireMat = new THREE.MeshStandardMaterial({
    color: 0x18202f,
    roughness: 0.88,
    metalness: 0.18,
    envMapIntensity: 0.55,
  });
  const farSpireInst = new THREE.InstancedMesh(farSpireGeo, farSpireMat, farSpireCount);
  const trackCentroid = new THREE.Vector3();
  curveSamples.forEach((p) => trackCentroid.add(p));
  trackCentroid.divideScalar(Math.max(1, curveSamples.length));

  let maxTrackRadius = 220;
  for (let i = 0; i < curveSamples.length; i++) {
    const dx = curveSamples[i].x - trackCentroid.x;
    const dz = curveSamples[i].z - trackCentroid.z;
    const r = Math.hypot(dx, dz);
    if (r > maxTrackRadius) maxTrackRadius = r;
  }

  let validSpireCount = 0;
  for (let i = 0; i < farSpireCount; i++) {
    const angle = (i / farSpireCount) * Math.PI * 2;
    const h = 175 + ((i * 29) % 140);
    const w = 22 + (i % 4) * 8;
    const rad = maxTrackRadius + 95 + (i % 5) * 45;
    const sx = trackCentroid.x + Math.sin(angle) * rad;
    const sz = trackCentroid.z + Math.cos(angle) * rad;
    const spireHalfDiag = 0.65 * Math.SQRT2 * w;
    if (isNearTrack(sx, sz, roadHalf + spireHalfDiag + 40)) continue;

    _dummy.position.set(sx, -34 + h * 0.5, sz);
    _dummy.rotation.set(0, angle + Math.PI * 0.25, 0);
    _dummy.scale.set(w, h, w);
    _dummy.updateMatrix();
    farSpireInst.setMatrixAt(validSpireCount++, _dummy.matrix);
  }
  farSpireInst.count = validSpireCount;
  farSpireInst.instanceMatrix.needsUpdate = true;
  farSpireInst.computeBoundingSphere();
  if (validSpireCount > 0) {
    group.add(farSpireInst);
  } else {
    farSpireGeo.dispose();
    farSpireMat.dispose();
  }

  // Restrained Vertical Architectural Signage (preserves saturated color without glare)
  const signedTowers = towers.filter((t) => t.hasSign);
  if (signedTowers.length > 0) {
    const signGeo = new THREE.PlaneGeometry(3.0, 17);
    const signMat = new THREE.MeshStandardMaterial({
      map: textures.techSignMap,
      emissive: 0xffffff,
      emissiveMap: textures.techSignMap,
      emissiveIntensity: 0.78,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const signInst = new THREE.InstancedMesh(signGeo, signMat, signedTowers.length);
    signedTowers.forEach((b, idx) => {
      const signY = Math.max(4, -34 + b.h * 0.55);
      _dummy.position.set(b.x, signY, b.z);
      _dummy.rotation.set(0, b.ry + Math.PI * 0.5, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      _dummy.translateZ(b.w * 0.56);
      _dummy.updateMatrix();
      signInst.setMatrixAt(idx, _dummy.matrix);
    });
    signInst.instanceMatrix.needsUpdate = true;
    signInst.computeBoundingSphere();
    group.add(signInst);
  }

  // --- 7. Controlled Low-Lying Bay Mist & Architectural Skylight Shafts (strictly below viaduct deck) ---
  const mistGeo = new THREE.PlaneGeometry(46, 46);
  mistGeo.rotateX(-Math.PI / 2);
  const mistMat = new THREE.MeshBasicMaterial({
    color: _mistStable.clone(),
    map: textures.mistMap,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const mistAnchors: Array<{ x: number; y: number; z: number; scale: number; phase: number }> = [];
  for (let i = 0; i < 36; i++) {
    const t = i / 36;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = i % 2 === 0 ? 1 : -1;
    const mx = pt.x + right.x * side * (roadHalf + 29 + (i % 3) * 6);
    const my = pt.y - 11.5 - (i % 3) * 3.0;
    const mz = pt.z + right.z * side * (roadHalf + 29 + (i % 3) * 6);
    if (isNearTrack(mx, mz, roadHalf + 25)) continue;
    const scale = 0.85 + (i % 4) * 0.22;
    mistAnchors.push({ x: mx, y: my, z: mz, scale, phase: i * 0.7 });
  }
  const mistInst = new THREE.InstancedMesh(mistGeo, mistMat, Math.max(1, mistAnchors.length));
  mistInst.count = mistAnchors.length;
  mistInst.frustumCulled = false;
  mistInst.userData.skipGtao = true;

  for (let i = 0; i < mistAnchors.length; i++) {
    const m = mistAnchors[i];
    _dummy.position.set(m.x, m.y, m.z);
    _dummy.rotation.set(0, i * 0.8, 0);
    _dummy.scale.setScalar(m.scale);
    _dummy.updateMatrix();
    mistInst.setMatrixAt(i, _dummy.matrix);
  }
  mistInst.instanceMatrix.needsUpdate = true;
  mistInst.computeBoundingSphere();
  group.add(mistInst);

  const beamCount = 14;
  const beamGeo = new THREE.PlaneGeometry(6.5, 40);
  const beamMat = new THREE.MeshBasicMaterial({
    color: _beamStable.clone(),
    map: textures.beamGlowMap,
    transparent: true,
    opacity: 0.085,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamInst = new THREE.InstancedMesh(beamGeo, beamMat, beamCount);
  beamInst.userData.skipGtao = true;
  for (let i = 0; i < beamCount; i++) {
    const t = (i / beamCount + 0.03) % 1;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = i % 2 === 0 ? 1 : -1;
    _dummy.position.set(
      pt.x + right.x * side * (roadHalf + 7.5),
      pt.y + 18,
      pt.z + right.z * side * (roadHalf + 7.5)
    );
    _dummy.rotation.set(0, Math.atan2(tan.x, tan.z) + 0.45, side * 0.18);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    beamInst.setMatrixAt(i, _dummy.matrix);
  }
  beamInst.instanceMatrix.needsUpdate = true;
  beamInst.computeBoundingSphere();
  group.add(beamInst);

  // --- 8. Corrupt Reality Digital Scenery (Matrix Code Columns + Horizon Shaft + Monolith Shards) ---
  const monolithsGroup = new THREE.Group();
  monolithsGroup.name = 'corrupt_reality_scenery';

  const colCount = 44;
  const colPlaneA = new THREE.PlaneGeometry(4.2, 32);
  const colMat = new THREE.MeshBasicMaterial({
    color: 0x00d986,
    map: textures.matrixColumnMap,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const colInst = new THREE.InstancedMesh(colPlaneA, colMat, colCount);
  colInst.frustumCulled = false;
  colInst.userData.skipGtao = true;

  const colAnchors: Array<{ x: number; baseY: number; z: number; rotY: number; scaleY: number; phase: number }> = [];
  for (let i = 0; i < colCount; i++) {
    const t = (i / colCount + 0.015) % 1;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = i % 2 === 0 ? 1 : -1;
    const dist = roadHalf + 6.5 + (i % 4) * 5.5;
    const x = pt.x + right.x * side * dist;
    const z = pt.z + right.z * side * dist;
    const baseY = pt.y + 13 + (i % 3) * 4.5;
    const rotY = Math.atan2(tan.x, tan.z) + (i % 3) * 0.52;
    const scaleY = 0.75 + (i % 4) * 0.25;
    colAnchors.push({ x, baseY, z, rotY, scaleY, phase: i * 0.63 });
  }
  monolithsGroup.add(colInst);

  const horizonBeamGeo = new THREE.PlaneGeometry(30, 230);
  const horizonBeamMat = new THREE.MeshBasicMaterial({
    color: 0x32d694,
    map: textures.beamGlowMap,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const horizonBeamGroup = new THREE.Group();
  const hb1 = new THREE.Mesh(horizonBeamGeo, horizonBeamMat);
  const hb2 = new THREE.Mesh(horizonBeamGeo, horizonBeamMat);
  hb2.rotation.y = Math.PI * 0.5;
  hb1.userData.skipGtao = true;
  hb2.userData.skipGtao = true;
  horizonBeamGroup.add(hb1, hb2);
  horizonBeamGroup.position.set(110, 82, 160);
  monolithsGroup.add(horizonBeamGroup);

  const monolithCount = 18;
  const monolithGeo = new THREE.OctahedronGeometry(2.3, 0);
  const monolithMat = new THREE.MeshStandardMaterial({
    color: 0x091614,
    emissive: 0x00c97d,
    emissiveIntensity: 0.95,
    metalness: 0.85,
    roughness: 0.28,
    wireframe: false,
  });

  const monolithInst = new THREE.InstancedMesh(monolithGeo, monolithMat, monolithCount);
  monolithInst.frustumCulled = false;
  const monolithAnchors: Array<{ x: number; baseY: number; z: number; phase: number }> = [];
  for (let i = 0; i < monolithCount; i++) {
    const t = (i / monolithCount + 0.04) % 1;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const side = i % 2 === 0 ? 1 : -1;
    const x = pt.x + right.x * side * (roadHalf + 9.5);
    const baseY = pt.y + 8.5 + (i % 3) * 3.8;
    const z = pt.z + right.z * side * (roadHalf + 9.5);
    monolithAnchors.push({ x, baseY, z, phase: i * 0.9 });
  }
  monolithsGroup.add(monolithInst);
  group.add(monolithsGroup);

  const update = (elapsedTime: number, realityBlend: number) => {
    voidMat.emissiveIntensity = THREE.MathUtils.lerp(0.04, 0.52, realityBlend);
    mistMat.color.copy(_mistStable).lerp(_mistCorrupt, realityBlend);
    mistMat.opacity = THREE.MathUtils.lerp(0.20, 0.28, realityBlend);

    beamMat.color.copy(_beamStable).lerp(_beamCorrupt, realityBlend);
    beamMat.opacity = THREE.MathUtils.lerp(0.08, 0.16, realityBlend);

    for (let i = 0; i < mistAnchors.length; i++) {
      const m = mistAnchors[i];
      _dummy.position.set(
        m.x + Math.sin(elapsedTime * 0.25 + m.phase) * 2.2,
        m.y + Math.cos(elapsedTime * 0.35 + m.phase) * 0.6,
        m.z
      );
      _dummy.rotation.set(0, elapsedTime * 0.04 + m.phase, 0);
      _dummy.scale.setScalar(m.scale);
      _dummy.updateMatrix();
      mistInst.setMatrixAt(i, _dummy.matrix);
    }
    mistInst.instanceMatrix.needsUpdate = true;

    const showCorruptFX = realityBlend > 0.03;
    colInst.visible = showCorruptFX;
    horizonBeamGroup.visible = showCorruptFX;

    if (showCorruptFX) {
      colMat.opacity = THREE.MathUtils.clamp(realityBlend * 0.60, 0, 0.60);
      horizonBeamMat.opacity = THREE.MathUtils.clamp(realityBlend * 0.34, 0, 0.34);

      for (let i = 0; i < colAnchors.length; i++) {
        const c = colAnchors[i];
        const bob = Math.sin(elapsedTime * 1.4 + c.phase) * 1.8;
        _dummy.position.set(c.x, c.baseY + bob, c.z);
        _dummy.rotation.set(0, c.rotY + elapsedTime * 0.08, 0);
        _dummy.scale.set(1, c.scaleY * (0.4 + realityBlend * 0.7), 1);
        _dummy.updateMatrix();
        colInst.setMatrixAt(i, _dummy.matrix);
      }
      colInst.instanceMatrix.needsUpdate = true;
    }

    monolithMat.emissive.setHex(realityBlend > 0.45 ? 0x00c97d : 0x6f43b8);
    monolithMat.emissiveIntensity = 0.85 + realityBlend * 1.1;
    monolithMat.wireframe = realityBlend > 0.5;

    const speed = 0.7 + realityBlend * 2.1;
    for (let i = 0; i < monolithAnchors.length; i++) {
      const item = monolithAnchors[i];
      _dummy.position.set(
        item.x,
        item.baseY + Math.sin(elapsedTime * 1.6 + item.phase) * (1.1 + realityBlend * 2.6),
        item.z
      );
      _dummy.rotation.set(0, elapsedTime * speed + item.phase, 0);
      _dummy.scale.set(1, 2.4, 1);
      _dummy.updateMatrix();
      monolithInst.setMatrixAt(i, _dummy.matrix);
    }
    monolithInst.instanceMatrix.needsUpdate = true;
  };

  // Initialize all dynamic instanced transforms immediately so nothing ever sits at origin before frame 1
  update(0, 0);

  return {
    group,
    monolithsGroup,
    update,
  };
}

interface CathedralGeometryCache {
  mainSpireGeo: THREE.BufferGeometry;
  subSpireGeo: THREE.BufferGeometry;
  buttressGeo: THREE.BufferGeometry;
  tipGlowGeo: THREE.BufferGeometry;
  roseGeo: THREE.BufferGeometry;
  byVariant: Map<
    string,
    {
      archGeo: THREE.BufferGeometry;
      outerPierGeo: THREE.BufferGeometry;
      lancetGeo: THREE.BufferGeometry;
      beaconGeo: THREE.BufferGeometry;
      bridgeBeamGeo: THREE.BufferGeometry;
      bridgeTrimGeo: THREE.BufferGeometry;
      bannerGeo: THREE.BufferGeometry;
    }
  >;
}

function createCathedralGeometryCache(): CathedralGeometryCache {
  return {
    mainSpireGeo: new THREE.ConeGeometry(1.7, 17, 4),
    subSpireGeo: new THREE.ConeGeometry(0.75, 9.5, 4),
    buttressGeo: new THREE.BoxGeometry(4.8, 1.35, 1.4),
    tipGlowGeo: new THREE.BoxGeometry(0.24, 1.1, 0.24),
    roseGeo: new THREE.CircleGeometry(2.6, 12),
    byVariant: new Map(),
  };
}

function disposeCathedralGeometryCache(cache: CathedralGeometryCache): void {
  cache.mainSpireGeo.dispose();
  cache.subSpireGeo.dispose();
  cache.buttressGeo.dispose();
  cache.tipGlowGeo.dispose();
  cache.roseGeo.dispose();
  for (const v of cache.byVariant.values()) {
    v.archGeo.dispose();
    v.outerPierGeo.dispose();
    v.lancetGeo.dispose();
    v.beaconGeo.dispose();
    v.bridgeBeamGeo.dispose();
    v.bridgeTrimGeo.dispose();
    v.bannerGeo.dispose();
  }
  cache.byVariant.clear();
}

function buildGothicCathedralComplex(
  spanWidth: number,
  height: number,
  frameMat: THREE.Material,
  concreteMat: THREE.Material,
  glassMat: THREE.Material,
  beaconMat: THREE.Material,
  crimsonMat: THREE.Material,
  isStartGate: boolean,
  withSkybridge: boolean,
  cache: CathedralGeometryCache,
  includeLeftPier = true,
  includeRightPier = true
): THREE.Group {
  const g = new THREE.Group();
  const halfSpan = spanWidth * 0.5;
  const key = `${spanWidth.toFixed(1)}_${height.toFixed(1)}`;

  let variant = cache.byVariant.get(key);
  if (!variant) {
    const archShape = new THREE.Shape();
    archShape.moveTo(-halfSpan - 2.6, -3);
    archShape.lineTo(-halfSpan - 2.6, height * 0.62);
    archShape.quadraticCurveTo(-halfSpan * 0.54, height * 0.96, 0, height + 3.8);
    archShape.quadraticCurveTo(halfSpan * 0.54, height * 0.96, halfSpan + 2.6, height * 0.62);
    archShape.lineTo(halfSpan + 2.6, -3);
    archShape.lineTo(halfSpan, -3);
    archShape.lineTo(halfSpan, height * 0.54);
    archShape.quadraticCurveTo(halfSpan * 0.45, height * 0.85, 0, height * 0.95);
    archShape.quadraticCurveTo(-halfSpan * 0.45, height * 0.85, -halfSpan, height * 0.54);
    archShape.lineTo(-halfSpan, -3);
    archShape.closePath();

    const archGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: 2.4,
      bevelEnabled: true,
      bevelThickness: 0.28,
      bevelSize: 0.22,
      bevelSegments: 2,
      curveSegments: 16,
    });
    archGeo.translate(0, 0, -1.2);

    variant = {
      archGeo,
      outerPierGeo: new THREE.BoxGeometry(2.2, height * 0.68, 2.6),
      lancetGeo: new THREE.PlaneGeometry(1.9, height * 0.46),
      beaconGeo: new THREE.BoxGeometry(0.16, height * 0.54, 0.16),
      bridgeBeamGeo: new THREE.BoxGeometry(spanWidth + 14, 1.45, 3.2),
      bridgeTrimGeo: new THREE.BoxGeometry(spanWidth + 12, 0.14, 3.35),
      bannerGeo: new THREE.BoxGeometry(spanWidth * 0.72, 0.48, 1.5),
    };
    cache.byVariant.set(key, variant);
  }

  g.add(new THREE.Mesh(variant.archGeo, frameMat));

  for (const side of [-1, 1]) {
    const spire = new THREE.Mesh(cache.mainSpireGeo, frameMat);
    spire.position.set(side * (halfSpan + 1.5), height * 0.72 + 8.5, 0);
    spire.rotation.y = Math.PI / 4;
    g.add(spire);

    const allowOuterPier = side === -1 ? includeLeftPier : includeRightPier;
    if (allowOuterPier) {
      const outerPier = new THREE.Mesh(variant.outerPierGeo, concreteMat);
      outerPier.position.set(side * (halfSpan + 6.4), height * 0.30, 0);
      g.add(outerPier);

      const outerSpire = new THREE.Mesh(cache.subSpireGeo, frameMat);
      outerSpire.position.set(side * (halfSpan + 6.4), height * 0.64 + 4.6, 0);
      outerSpire.rotation.y = Math.PI / 4;
      g.add(outerSpire);

      const flyer = new THREE.Mesh(cache.buttressGeo, frameMat);
      flyer.position.set(side * (halfSpan + 3.8), height * 0.56, 0);
      flyer.rotation.z = side * -0.46;
      g.add(flyer);
    }

    const lancet = new THREE.Mesh(variant.lancetGeo, glassMat);
    lancet.position.set(side * (halfSpan + 1.3), height * 0.34, 1.48);
    g.add(lancet);

    const lancetBack = new THREE.Mesh(variant.lancetGeo, glassMat);
    lancetBack.position.set(side * (halfSpan + 1.3), height * 0.34, -1.48);
    lancetBack.rotation.y = Math.PI;
    g.add(lancetBack);

    const beacon = new THREE.Mesh(variant.beaconGeo, beaconMat);
    beacon.position.set(side * (halfSpan - 0.04), height * 0.29, 1.24);
    g.add(beacon);

    const tipGlow = new THREE.Mesh(cache.tipGlowGeo, crimsonMat);
    tipGlow.position.set(side * (halfSpan + 1.5), height * 0.72 + 16.5, 0);
    g.add(tipGlow);
  }

  if (withSkybridge || isStartGate) {
    const bridgeBeam = new THREE.Mesh(variant.bridgeBeamGeo, concreteMat);
    bridgeBeam.position.set(0, height * 0.88, 0);
    g.add(bridgeBeam);

    const bridgeTrim = new THREE.Mesh(
      variant.bridgeTrimGeo,
      isStartGate ? beaconMat : crimsonMat
    );
    bridgeTrim.position.set(0, height * 0.88 - 0.6, 0);
    g.add(bridgeTrim);

    const rose = new THREE.Mesh(cache.roseGeo, glassMat);
    rose.position.set(0, height * 0.88 + 2.6, 1.65);
    g.add(rose);
    const roseBack = new THREE.Mesh(cache.roseGeo, glassMat);
    roseBack.position.set(0, height * 0.88 + 2.6, -1.65);
    roseBack.rotation.y = Math.PI;
    g.add(roseBack);
  }

  if (isStartGate) {
    const banner = new THREE.Mesh(variant.bannerGeo, beaconMat);
    banner.position.set(0, height * 0.75, 0);
    g.add(banner);
  }

  bakeStaticSubmeshesByMaterial(g, { disposeSourceGeometries: false });
  return g;
}

function buildTunnelRibShape(halfWidth: number, height: number): THREE.Shape {
  const outerW = halfWidth + 1.9;
  const outerH = height + 1.9;
  const s = new THREE.Shape();
  s.moveTo(-outerW, -0.5);
  s.lineTo(-outerW, height * 0.58);
  s.lineTo(-outerW * 0.52, outerH);
  s.lineTo(outerW * 0.52, outerH);
  s.lineTo(outerW, height * 0.58);
  s.lineTo(outerW, -0.5);
  s.lineTo(halfWidth, -0.5);
  s.lineTo(halfWidth, height * 0.52);
  s.lineTo(halfWidth * 0.48, height);
  s.lineTo(-halfWidth * 0.48, height);
  s.lineTo(-halfWidth, height * 0.52);
  s.lineTo(-halfWidth, -0.5);
  s.closePath();
  return s;
}
