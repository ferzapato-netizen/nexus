import * as THREE from 'three';
import { TrackDefinition } from '../types/game';
import { ProceduralTexturePack } from '../assets3d/ProceduralMaterials';

export interface TrackFrame {
  index: number;
  t: number;
  distance: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

export interface NearestTrackSample {
  frame: TrackFrame;
  lateralOffset: number; // signed distance along frame.right
  distanceSq: number;
}

export interface TrackSurfaceSample {
  frame: TrackFrame;
  segmentT: number;
  surfaceY: number;
  surfaceUp: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  lateralOffset: number;
  distanceSq: number;
}

export interface CorruptObstacle {
  frameIndex: number;
  lateralOffset: number;
  halfWidth: number;
  position: THREE.Vector3;
  mesh: THREE.Group;
}

export interface CorruptBoostPad {
  frameIndex: number;
  lateralOffset: number;
  halfWidth: number;
  position: THREE.Vector3;
  mesh: THREE.Mesh;
}

const _dummy = new THREE.Object3D();

export class TrackSystem {
  public readonly definition: TrackDefinition;
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly frames: TrackFrame[] = [];
  public readonly totalLength: number;
  public readonly group: THREE.Group;
  public readonly checkpoints: Array<{ t: number; frameIndex: number; position: THREE.Vector3 }> = [];
  public readonly corruptObstacles: CorruptObstacle[] = [];
  public readonly corruptBoostPads: CorruptBoostPad[] = [];

  private readonly sampleCount = 520;
  private readonly corruptGroup = new THREE.Group();
  private readonly obstacleShellMat: THREE.MeshStandardMaterial;
  private readonly obstacleWireMat: THREE.MeshBasicMaterial;
  private readonly boostMat: THREE.MeshStandardMaterial;
  private readonly leftRailMat: THREE.MeshStandardMaterial;
  private readonly rightRailMat: THREE.MeshStandardMaterial;

  constructor(definition: TrackDefinition, textures: ProceduralTexturePack) {
    this.definition = definition;
    this.group = new THREE.Group();
    this.group.name = `track_${definition.id}`;

    this.leftRailMat = new THREE.MeshStandardMaterial({
      color: 0x00d986,
      emissive: 0x00d986,
      emissiveIntensity: 0.92,
      roughness: 0.28,
    });
    this.rightRailMat = new THREE.MeshStandardMaterial({
      color: 0xd92446,
      emissive: 0xd92446,
      emissiveIntensity: 0.92,
      roughness: 0.28,
    });

    this.obstacleShellMat = new THREE.MeshStandardMaterial({
      color: 0x1a0812,
      emissive: 0xe61e40,
      emissiveIntensity: 1.25,
      transparent: true,
      opacity: 0,
      roughness: 0.25,
      metalness: 0.65,
    });
    this.obstacleWireMat = new THREE.MeshBasicMaterial({
      color: 0x00d986,
      wireframe: true,
      transparent: true,
      opacity: 0,
    });
    this.boostMat = new THREE.MeshStandardMaterial({
      color: 0x00d986,
      map: textures.digitalGridMap,
      emissive: 0x00d986,
      emissiveIntensity: 1.28,
      transparent: true,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const pts = definition.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();

    const spacedPoints = this.curve.getSpacedPoints(this.sampleCount);
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const pos = spacedPoints[i].clone();
      const next = spacedPoints[(i + 1) % this.sampleCount];
      const prev = spacedPoints[(i - 1 + this.sampleCount) % this.sampleCount];
      const tangent = next.clone().sub(prev).normalize();

      const horizTan = new THREE.Vector3(tangent.x, 0, tangent.z);
      if (horizTan.lengthSq() < 0.0001) horizTan.set(0, 0, 1);
      horizTan.normalize();

      const right = new THREE.Vector3().crossVectors(worldUp, horizTan).normalize();
      const up = new THREE.Vector3().crossVectors(tangent, right).normalize();

      this.frames.push({
        index: i,
        t,
        distance: t * this.totalLength,
        position: pos,
        tangent,
        right,
        up,
      });
    }

    this.buildRoadMeshes(textures);
    this.buildShoulderBollards();
    this.buildCheckpoints();
    this.buildCorruptFeatures();
  }

  private buildRoadMeshes(textures: ProceduralTexturePack): void {
    const N = this.sampleCount;
    const halfW = this.definition.roadWidth * 0.5;
    const deckThickness = 0.72;

    const positions = new Float32Array((N + 1) * 2 * 3);
    const normals = new Float32Array((N + 1) * 2 * 3);
    const uvs = new Float32Array((N + 1) * 2 * 2);
    const indices: number[] = [];

    const barrierHalfOffset = halfW + 0.55;
    const barrierWidth = 0.65;
    const barrierHeight = 1.05;
    const uvRepeatLength = this.totalLength / 18;

    for (let i = 0; i <= N; i++) {
      const f = this.frames[i % N];
      const pL = f.position.clone().addScaledVector(f.right, halfW);
      const pR = f.position.clone().addScaledVector(f.right, -halfW);

      const vIdx = i * 2;
      positions[vIdx * 3] = pL.x;
      positions[vIdx * 3 + 1] = pL.y;
      positions[vIdx * 3 + 2] = pL.z;

      positions[(vIdx + 1) * 3] = pR.x;
      positions[(vIdx + 1) * 3 + 1] = pR.y;
      positions[(vIdx + 1) * 3 + 2] = pR.z;

      normals[vIdx * 3] = f.up.x;
      normals[vIdx * 3 + 1] = f.up.y;
      normals[vIdx * 3 + 2] = f.up.z;

      normals[(vIdx + 1) * 3] = f.up.x;
      normals[(vIdx + 1) * 3 + 1] = f.up.y;
      normals[(vIdx + 1) * 3 + 2] = f.up.z;

      const vCoord = (i / N) * uvRepeatLength;
      uvs[vIdx * 2] = 0;
      uvs[vIdx * 2 + 1] = vCoord;
      uvs[(vIdx + 1) * 2] = 1;
      uvs[(vIdx + 1) * 2 + 1] = vCoord;

      if (i < N) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);

    // Controlled rain-slick wet asphalt: longitudinal specular puddles over visible slate tarmac
    const roadMat = new THREE.MeshPhysicalMaterial({
      map: textures.asphaltMap,
      roughnessMap: textures.asphaltRoughnessMap,
      normalMap: textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.56,
      metalness: 0.14,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      clearcoatRoughnessMap: textures.asphaltRoughnessMap,
      clearcoatNormalMap: textures.asphaltNormalMap,
      clearcoatNormalScale: new THREE.Vector2(0.16, 0.16),
      envMapIntensity: 0.82,
    });

    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const underGeo = this.buildExtrudedRibbonBox(halfW + 1.15, -deckThickness, 0.01);
    const underMat = new THREE.MeshStandardMaterial({
      color: 0x161c28,
      roughness: 0.85,
      metalness: 0.20,
    });
    this.group.add(new THREE.Mesh(underGeo, underMat));

    // Matte weathered brutalist concrete side crash barriers (clearly separates road deck from abyss)
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x2c3444,
      normalMap: textures.concreteNormalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.82,
      metalness: 0.14,
      envMapIntensity: 0.72,
    });

    const leftWall = new THREE.Mesh(
      this.buildSideWallGeometry(barrierHalfOffset, barrierWidth, barrierHeight, 0, true),
      barrierMat
    );
    const rightWall = new THREE.Mesh(
      this.buildSideWallGeometry(-barrierHalfOffset, barrierWidth, barrierHeight, 0, false),
      barrierMat
    );
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.group.add(leftWall, rightWall);

    const leftRailStrip = new THREE.Mesh(
      this.buildSideWallGeometry(halfW + 0.22, 0.09, 0.08, 0.66, true),
      this.leftRailMat
    );
    const rightRailStrip = new THREE.Mesh(
      this.buildSideWallGeometry(-(halfW + 0.22), 0.09, 0.08, 0.66, false),
      this.rightRailMat
    );
    this.group.add(leftRailStrip, rightRailStrip);

    // Start / Finish line plate
    const f0 = this.frames[0];
    const startStripe = new THREE.Mesh(
      new THREE.PlaneGeometry(this.definition.roadWidth - 0.8, 2.2),
      new THREE.MeshStandardMaterial({
        color: 0xeef6ff,
        emissive: 0x00ff9d,
        emissiveIntensity: 0.7,
        roughness: 0.28,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    startStripe.position.copy(f0.position).addScaledVector(f0.up, 0.03);
    const lookTarget = f0.position.clone().add(f0.tangent);
    startStripe.lookAt(lookTarget.x, f0.position.y + 0.03 + f0.tangent.y, lookTarget.z);
    startStripe.rotateX(-Math.PI / 2);
    this.group.add(startStripe);
  }

  private buildShoulderBollards(): void {
    // Low-profile crisp guardrail reflector nodes along highway edge (00:00–00:01 speed rhythm)
    const pairs = 96;
    const postGeo = new THREE.BoxGeometry(0.12, 0.14, 0.55);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xd8e8ff,
      emissive: 0xc2daf8,
      emissiveIntensity: 1.30,
      roughness: 0.24,
    });
    const postInst = new THREE.InstancedMesh(postGeo, lampMat, pairs * 2);
    const halfW = this.definition.roadWidth * 0.5 + 0.46;
    let idx = 0;

    for (let i = 0; i < pairs; i++) {
      const fIdx = Math.floor((i / pairs) * this.sampleCount) % this.sampleCount;
      const f = this.frames[fIdx];
      for (const side of [-1, 1]) {
        _dummy.position
          .copy(f.position)
          .addScaledVector(f.right, side * halfW)
          .addScaledVector(f.up, 1.08);
        _dummy.lookAt(_dummy.position.clone().add(f.tangent));
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        postInst.setMatrixAt(idx++, _dummy.matrix);
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    this.group.add(postInst);
  }

  private buildCorruptFeatures(): void {
    this.corruptGroup.name = 'corrupt_track_modifiers';
    this.corruptGroup.visible = false;
    this.corruptGroup.userData.skipGtao = true;

    // 1. Corrupt Glitch Barrier Pylons on alternating lanes (real obstacles in Corrupt Reality)
    const obstacleSpecs: Array<{ t: number; lateral: number }> = [
      { t: 0.10, lateral: -3.6 },
      { t: 0.24, lateral: 3.8 },
      { t: 0.37, lateral: -3.4 },
      { t: 0.62, lateral: 3.6 },
      { t: 0.74, lateral: -3.8 },
      { t: 0.89, lateral: 3.4 },
    ];

    const coreGeo = new THREE.BoxGeometry(3.2, 2.5, 0.9);
    const wireGeo = new THREE.BoxGeometry(3.45, 2.75, 1.1);

    for (const spec of obstacleSpecs) {
      const frameIndex = Math.floor(spec.t * this.sampleCount) % this.sampleCount;
      const f = this.frames[frameIndex];
      const pos = f.position.clone().addScaledVector(f.right, spec.lateral);

      const holder = new THREE.Group();
      holder.position.copy(pos).addScaledVector(f.up, 1.3);
      holder.lookAt(holder.position.clone().add(f.tangent));

      const core = new THREE.Mesh(coreGeo, this.obstacleShellMat);
      const wire = new THREE.Mesh(wireGeo, this.obstacleWireMat);
      holder.add(core, wire);
      this.corruptGroup.add(holder);

      this.corruptObstacles.push({
        frameIndex,
        lateralOffset: spec.lateral,
        halfWidth: 1.75,
        position: pos,
        mesh: holder,
      });
    }

    // 2. Corrupt Resonance Boost Pads (reward risk in Corrupt Reality)
    const boostSpecs: Array<{ t: number; lateral: number }> = [
      { t: 0.06, lateral: 0 },
      { t: 0.46, lateral: -2.2 },
      { t: 0.68, lateral: 2.2 },
    ];
    const padGeo = new THREE.PlaneGeometry(3.4, 9.5);
    for (const spec of boostSpecs) {
      const frameIndex = Math.floor(spec.t * this.sampleCount) % this.sampleCount;
      const f = this.frames[frameIndex];
      const pos = f.position.clone().addScaledVector(f.right, spec.lateral);

      const pad = new THREE.Mesh(padGeo, this.boostMat);
      pad.position.copy(pos).addScaledVector(f.up, 0.045);
      const lookTarget = pad.position.clone().add(f.tangent);
      pad.lookAt(lookTarget);
      pad.rotateX(-Math.PI / 2);
      this.corruptGroup.add(pad);

      this.corruptBoostPads.push({
        frameIndex,
        lateralOffset: spec.lateral,
        halfWidth: 1.9,
        position: pos,
        mesh: pad,
      });
    }

    this.group.add(this.corruptGroup);
  }

  public update(elapsedTime: number, realityBlend: number): void {
    const active = realityBlend > 0.04;
    this.corruptGroup.visible = active;

    // Guardrail hue intensification when simulation corrupts (never blown out)
    this.leftRailMat.emissiveIntensity = THREE.MathUtils.lerp(0.92, 1.32, realityBlend);
    this.rightRailMat.emissiveIntensity = THREE.MathUtils.lerp(0.92, 1.24, realityBlend);

    if (!active) return;

    const pulse = 0.8 + Math.sin(elapsedTime * 7.5) * 0.2;
    this.obstacleWireMat.opacity = THREE.MathUtils.clamp(realityBlend * 0.9 * pulse, 0, 0.95);
    this.obstacleShellMat.opacity =
      realityBlend > 0.35
        ? THREE.MathUtils.clamp((realityBlend - 0.35) * 1.15, 0, 0.72)
        : 0.08;
    this.boostMat.opacity = THREE.MathUtils.clamp(realityBlend * 0.85, 0, 0.85);
  }

  private buildExtrudedRibbonBox(halfW: number, yBottom: number, yTop: number): THREE.BufferGeometry {
    const N = this.sampleCount;
    const positions = new Float32Array((N + 1) * 4 * 3);
    const indices: number[] = [];

    for (let i = 0; i <= N; i++) {
      const f = this.frames[i % N];
      const base = i * 4;

      const tl = f.position.clone().addScaledVector(f.right, halfW).addScaledVector(f.up, yTop);
      const tr = f.position.clone().addScaledVector(f.right, -halfW).addScaledVector(f.up, yTop);
      const br = f.position.clone().addScaledVector(f.right, -halfW).addScaledVector(f.up, yBottom);
      const bl = f.position.clone().addScaledVector(f.right, halfW).addScaledVector(f.up, yBottom);

      [tl, tr, br, bl].forEach((p, k) => {
        const idx = (base + k) * 3;
        positions[idx] = p.x;
        positions[idx + 1] = p.y;
        positions[idx + 2] = p.z;
      });

      if (i < N) {
        const n = base + 4;
        // Left side (+X): (tl, n_tl, bl) & (bl, n_tl, n_bl) -> normal +X
        indices.push(base + 0, n + 0, base + 3, base + 3, n + 0, n + 3);
        // Right side (-X): (tr, br, n_tr) & (br, n_br, n_tr) -> normal -X
        indices.push(base + 1, base + 2, n + 1, base + 2, n + 2, n + 1);
        // Bottom (-Y): (bl, n_bl, br) & (br, n_bl, n_br) -> normal -Y
        indices.push(base + 3, n + 3, base + 2, base + 2, n + 3, n + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildSideWallGeometry(
    centerLateral: number,
    width: number,
    height: number,
    baseOffsetY = 0,
    _isLeft = true
  ): THREE.BufferGeometry {
    const N = this.sampleCount;
    const hw = width * 0.5;
    const positions = new Float32Array((N + 1) * 4 * 3);
    const uvs = new Float32Array((N + 1) * 4 * 2);
    const indices: number[] = [];
    const uvRepeatLength = this.totalLength / 14;

    for (let i = 0; i <= N; i++) {
      const f = this.frames[i % N];
      const base = i * 4;
      const inOff = centerLateral - hw;
      const outOff = centerLateral + hw;
      const vCoord = (i / N) * uvRepeatLength;

      const p0 = f.position.clone().addScaledVector(f.right, outOff).addScaledVector(f.up, baseOffsetY + height);
      const p1 = f.position.clone().addScaledVector(f.right, inOff).addScaledVector(f.up, baseOffsetY + height);
      const p2 = f.position.clone().addScaledVector(f.right, inOff).addScaledVector(f.up, baseOffsetY);
      const p3 = f.position.clone().addScaledVector(f.right, outOff).addScaledVector(f.up, baseOffsetY);

      const uCoords = [0.5, 1, 0, 0.5];
      [p0, p1, p2, p3].forEach((p, k) => {
        const idx = (base + k) * 3;
        positions[idx] = p.x;
        positions[idx + 1] = p.y;
        positions[idx + 2] = p.z;
        const uvIdx = (base + k) * 2;
        uvs[uvIdx] = uCoords[k];
        uvs[uvIdx + 1] = vCoord;
      });

      if (i < N) {
        const n = base + 4;
        // Top face (+up): (p0->n0) x (p0->p1) = (+tan) x (-right) = +up
        indices.push(base + 0, n + 0, base + 1, base + 1, n + 0, n + 1);
        // -right face: (p1->p2) x (p1->n1) = (-up) x (+tan) = -right
        indices.push(base + 1, n + 1, base + 2, base + 2, n + 1, n + 2);
        // +right face: (p0->p3) x (p0->n0) = (-up) x (+tan) -> reverse order for +right
        indices.push(base + 0, base + 3, n + 0, base + 3, n + 3, n + 0);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildCheckpoints(): void {
    const count = this.definition.checkpointCount;
    const pylonGeo = new THREE.BoxGeometry(0.32, 3.8, 0.32);
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      metalness: 0.8,
      roughness: 0.3,
    });
    const tipGeo = new THREE.BoxGeometry(0.36, 0.65, 0.36);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0x7e5bef,
      emissive: 0x7e5bef,
      emissiveIntensity: 1.8,
    });
    const halfW = this.definition.roadWidth * 0.5 + 0.35;
    const pairCount = Math.max(0, count - 1) * 2;
    const pylonInst = new THREE.InstancedMesh(pylonGeo, pylonMat, Math.max(1, pairCount));
    const tipInst = new THREE.InstancedMesh(tipGeo, beaconMat, Math.max(1, pairCount));
    let instIdx = 0;

    for (let c = 0; c < count; c++) {
      const t = c / count;
      const frameIndex = Math.floor(t * this.sampleCount) % this.sampleCount;
      const f = this.frames[frameIndex];
      this.checkpoints.push({
        t,
        frameIndex,
        position: f.position.clone(),
      });

      if (c === 0) continue;

      for (const side of [-1, 1]) {
        _dummy.position
          .copy(f.position)
          .addScaledVector(f.right, side * halfW)
          .addScaledVector(f.up, 1.9);
        _dummy.lookAt(
          _dummy.position.x + f.tangent.x,
          _dummy.position.y + f.tangent.y,
          _dummy.position.z + f.tangent.z
        );
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        pylonInst.setMatrixAt(instIdx, _dummy.matrix);

        _dummy.position.addScaledVector(f.up, 1.8);
        _dummy.updateMatrix();
        tipInst.setMatrixAt(instIdx, _dummy.matrix);
        instIdx++;
      }
    }

    if (instIdx > 0) {
      pylonInst.count = instIdx;
      tipInst.count = instIdx;
      pylonInst.instanceMatrix.needsUpdate = true;
      tipInst.instanceMatrix.needsUpdate = true;
      pylonInst.computeBoundingSphere();
      tipInst.computeBoundingSphere();
      this.group.add(pylonInst, tipInst);
    } else {
      pylonGeo.dispose();
      pylonMat.dispose();
      tipGeo.dispose();
      beaconMat.dispose();
    }
  }

  public findNearestFrame(position: THREE.Vector3, hintIndex?: number): NearestTrackSample {
    const N = this.frames.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < N) {
      for (let offset = -24; offset <= 24; offset++) {
        const idx = (hintIndex + offset + N) % N;
        const dx = position.x - this.frames[idx].position.x;
        const dz = position.z - this.frames[idx].position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }

    if (bestDistSq > 900) {
      bestDistSq = Infinity;
      for (let i = 0; i < N; i++) {
        const dx = position.x - this.frames[i].position.x;
        const dz = position.z - this.frames[i].position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const frame = this.frames[bestIdx];
    const relX = position.x - frame.position.x;
    const relZ = position.z - frame.position.z;
    const lateralOffset = relX * frame.right.x + relZ * frame.right.z;

    return {
      frame,
      lateralOffset,
      distanceSq: bestDistSq,
    };
  }

  private readonly _surfUp = new THREE.Vector3();
  private readonly _surfTan = new THREE.Vector3();
  private readonly _surfRight = new THREE.Vector3();

  /**
   * Projects a world XZ position onto the continuous spline segment between adjacent frames
   * so vehicle elevation (Y) and ground normal match the rendered road triangles with zero sinking.
   */
  public sampleSurfaceAt(position: THREE.Vector3, hintIndex?: number): TrackSurfaceSample {
    const nearest = this.findNearestFrame(position, hintIndex);
    const N = this.frames.length;
    const f0 = nearest.frame;
    const relX = position.x - f0.position.x;
    const relZ = position.z - f0.position.z;
    const along = relX * f0.tangent.x + relZ * f0.tangent.z;

    let fA: TrackFrame;
    let fB: TrackFrame;
    if (along >= 0) {
      fA = f0;
      fB = this.frames[(f0.index + 1) % N];
    } else {
      fA = this.frames[(f0.index - 1 + N) % N];
      fB = f0;
    }

    const segDx = fB.position.x - fA.position.x;
    const segDz = fB.position.z - fA.position.z;
    const segLenSq = Math.max(0.0001, segDx * segDx + segDz * segDz);
    const segT = THREE.MathUtils.clamp(
      ((position.x - fA.position.x) * segDx + (position.z - fA.position.z) * segDz) / segLenSq,
      0,
      1
    );

    const surfaceY = THREE.MathUtils.lerp(fA.position.y, fB.position.y, segT);
    this._surfUp.copy(fA.up).lerp(fB.up, segT).normalize();
    this._surfTan.copy(fA.tangent).lerp(fB.tangent, segT).normalize();
    this._surfRight.copy(fA.right).lerp(fB.right, segT).normalize();

    const cx = THREE.MathUtils.lerp(fA.position.x, fB.position.x, segT);
    const cz = THREE.MathUtils.lerp(fA.position.z, fB.position.z, segT);
    const lateralOffset = (position.x - cx) * this._surfRight.x + (position.z - cz) * this._surfRight.z;

    return {
      frame: f0,
      segmentT: segT,
      surfaceY,
      surfaceUp: this._surfUp,
      tangent: this._surfTan,
      right: this._surfRight,
      lateralOffset,
      distanceSq: nearest.distanceSq,
    };
  }
}
