import * as THREE from 'three';
import { VehicleSpec } from '../types/game';
import { ProceduralTexturePack } from './ProceduralMaterials';
import { RiggedVehicleModel } from './ModelLoader';
import { bakeStaticSubmeshesByMaterial } from './mergeMeshesByMaterial';

/**
 * Builds an articulated, multi-part cinematic gothic-cyberpunk hypercar with:
 * - Distinct PBR surface contrast (satin/lacquer clearcoat paint, matte woven carbon,
 *   smoked optical canopy glass, brushed titanium forged Y-spokes, matte rubber tires)
 * - Sculpted flying-buttress C-pillars, swan-neck dual-element rear wing, rear diffuser strakes
 * - Controlled non-bloom-washing twin-projector headlights & segmented crimson LED tail blades
 */
export function buildProceduralVehicle(
  spec: VehicleSpec,
  textures: ProceduralTexturePack
): RiggedVehicleModel {
  const root = new THREE.Group();
  root.name = `vehicle_${spec.id}`;

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'chassis';
  root.add(chassisGroup);

  const { visuals, physics } = spec;
  const isSpectre = visuals.archetype === 'spectre';

  // --- Calibrated PBR Materials (rich saturated obsidian/crimson separation without white blowout) ---
  const bodyPaintMat = new THREE.MeshPhysicalMaterial({
    color: visuals.bodyColor,
    metalness: isSpectre ? 0.62 : 0.56,
    roughness: isSpectre ? 0.34 : 0.40,
    clearcoat: isSpectre ? 0.65 : 0.52,
    clearcoatRoughness: isSpectre ? 0.16 : 0.22,
    envMapIntensity: isSpectre ? 0.68 : 0.58,
  });

  const secondaryArmorMat = new THREE.MeshStandardMaterial({
    color: visuals.secondaryColor,
    metalness: 0.72,
    roughness: 0.48,
    envMapIntensity: 0.65,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1c212b,
    map: textures.carbonMap,
    normalMap: textures.carbonNormalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    metalness: 0.22,
    roughness: 0.62,
    envMapIntensity: 0.55,
  });

  const canopyGlassMat = new THREE.MeshPhysicalMaterial({
    color: visuals.glassTint,
    metalness: 0.08,
    roughness: 0.08,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    ior: 1.56,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
    envMapIntensity: 0.82,
  });

  const cockpitInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e16,
    metalness: 0.18,
    roughness: 0.86,
  });

  const lensCoverMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbdcf0,
    metalness: 0.04,
    roughness: 0.08,
    clearcoat: 0.80,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    envMapIntensity: 0.72,
  });

  const metallicRimMat = new THREE.MeshStandardMaterial({
    color: 0x7d8ca3,
    metalness: 0.86,
    roughness: 0.28,
    envMapIntensity: 0.78,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    normalMap: textures.tireNormalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    metalness: 0.03,
    roughness: 0.92,
    envMapIntensity: 0.45,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: visuals.tailEmissive,
    metalness: 0.52,
    roughness: 0.34,
  });

  // Saturated accents tuned for crisp optical halo under Bloom threshold 1.45 without blowout
  const accentEmissiveMat = new THREE.MeshStandardMaterial({
    color: visuals.accentEmissive,
    emissive: visuals.accentEmissive,
    emissiveIntensity: 1.25,
    roughness: 0.24,
    metalness: 0.1,
  });

  const rimAccentMat = new THREE.MeshStandardMaterial({
    color: visuals.rimAccentEmissive,
    emissive: visuals.rimAccentEmissive,
    emissiveIntensity: 1.15,
    roughness: 0.24,
  });

  const crimsonTrimMat = new THREE.MeshStandardMaterial({
    color: visuals.tailEmissive,
    emissive: visuals.tailEmissive,
    emissiveIntensity: 1.18,
    roughness: 0.26,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: visuals.headlightColor,
    emissive: visuals.headlightColor,
    emissiveIntensity: 1.55,
    roughness: 0.10,
  });

  const tailLightMat = new THREE.MeshStandardMaterial({
    color: visuals.tailEmissive,
    emissive: visuals.tailEmissive,
    emissiveIntensity: 1.58,
    roughness: 0.16,
  });

  const thrusterCoreMat = new THREE.MeshStandardMaterial({
    color: isSpectre ? 0xff4028 : 0xff6b2c,
    emissive: isSpectre ? 0xff2846 : 0xff7030,
    emissiveIntensity: 1.52,
    roughness: 0.22,
  });

  // --- 1. Low-Slung Wedge Center Fuselage + Sculpted Engine Louvers ---
  const hullProfile = new THREE.Shape();
  hullProfile.moveTo(-2.30, 0.25);
  hullProfile.lineTo(2.18, 0.19);
  hullProfile.lineTo(2.44, 0.29);
  hullProfile.quadraticCurveTo(2.14, 0.50, 1.36, 0.64);
  hullProfile.lineTo(0.84, 0.74);
  hullProfile.lineTo(-0.56, 0.90);
  hullProfile.lineTo(-1.76, 0.84);
  hullProfile.lineTo(-2.36, 0.68);
  hullProfile.lineTo(-2.30, 0.25);

  const centerHullGeo = new THREE.ExtrudeGeometry(hullProfile, {
    depth: 1.08,
    bevelEnabled: true,
    bevelThickness: 0.13,
    bevelSize: 0.085,
    bevelSegments: 3,
    curveSegments: 14,
  });
  centerHullGeo.translate(0, 0, -0.54);
  centerHullGeo.rotateY(-Math.PI / 2);
  centerHullGeo.computeVertexNormals();

  const centerHull = new THREE.Mesh(centerHullGeo, bodyPaintMat);
  centerHull.name = 'chassis_body';
  centerHull.castShadow = true;
  centerHull.receiveShadow = true;
  chassisGroup.add(centerHull);

  // Recessed carbon hood extractor & rear deck cooling louvers
  const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.035, 0.66), carbonMat);
  hoodVent.position.set(0, 0.58, 1.48);
  hoodVent.rotation.x = 0.22;
  chassisGroup.add(hoodVent);

  for (let i = 0; i < 5; i++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.025, 0.11), carbonMat);
    louver.position.set(0, 0.85 - i * 0.032, -1.16 - i * 0.21);
    louver.rotation.x = -0.18;
    chassisGroup.add(louver);
  }

  // --- 2. Wide-Body Sculpted Haunches, Flared Arches & Flying-Buttress Aero Channels ---
  const sidePodProfile = new THREE.Shape();
  sidePodProfile.moveTo(-2.22, 0.24);
  sidePodProfile.lineTo(-1.94, 0.22);
  sidePodProfile.absarc(-1.44, 0.35, 0.445, Math.PI * 1.05, -0.05, true);
  sidePodProfile.lineTo(0.98, 0.22);
  sidePodProfile.absarc(1.48, 0.35, 0.435, Math.PI * 1.05, -0.05, true);
  sidePodProfile.lineTo(2.22, 0.21);
  sidePodProfile.lineTo(2.30, 0.38);
  sidePodProfile.quadraticCurveTo(1.78, 0.72, 1.08, 0.70);
  sidePodProfile.lineTo(0.54, 0.59);
  sidePodProfile.lineTo(-0.84, 0.66);
  sidePodProfile.quadraticCurveTo(-1.48, 0.87, -2.24, 0.67);
  sidePodProfile.closePath();

  const sidePodGeo = new THREE.ExtrudeGeometry(sidePodProfile, {
    depth: 0.46,
    bevelEnabled: true,
    bevelThickness: 0.085,
    bevelSize: 0.065,
    bevelSegments: 2,
    curveSegments: 12,
  });
  sidePodGeo.translate(0, 0, -0.23);
  sidePodGeo.rotateY(-Math.PI / 2);
  sidePodGeo.computeVertexNormals();

  const leftPod = new THREE.Mesh(sidePodGeo, bodyPaintMat);
  leftPod.position.x = 0.79;
  leftPod.castShadow = true;
  leftPod.receiveShadow = true;
  chassisGroup.add(leftPod);

  const rightPod = new THREE.Mesh(sidePodGeo, bodyPaintMat);
  rightPod.position.x = -0.79;
  rightPod.castShadow = true;
  rightPod.receiveShadow = true;
  chassisGroup.add(rightPod);

  // Flying-buttress C-pillar aero bridges + recessed side air-curtain ducts
  const buttressGeo = new THREE.BoxGeometry(0.11, 0.075, 1.12);
  for (const side of [-1, 1]) {
    const cPillar = new THREE.Mesh(buttressGeo, bodyPaintMat);
    cPillar.position.set(side * 0.68, 0.88, -1.24);
    cPillar.rotation.x = 0.24;
    cPillar.rotation.y = side * -0.10;
    cPillar.castShadow = true;
    chassisGroup.add(cPillar);

    const intakeScoop = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.25, 0.82), carbonMat);
    intakeScoop.position.set(side * 0.96, 0.45, -0.22);
    chassisGroup.add(intakeScoop);

    const intakeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.21, 0.46), secondaryArmorMat);
    intakeBlade.position.set(side * 1.04, 0.45, -0.05);
    intakeBlade.rotation.y = side * -0.18;
    chassisGroup.add(intakeBlade);

    // Subtle hairline neon accent in intake channel (only visible close-up, no wash)
    const intakeStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.022, 0.70),
      accentEmissiveMat
    );
    intakeStrip.position.set(side * 1.06, 0.54, -0.22);
    chassisGroup.add(intakeStrip);
  }

  // --- 3. Sculpted Teardrop Smoked Canopy Glass + Interior Rollcage ---
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-1.44, 0.73);
  canopyShape.lineTo(0.96, 0.69);
  canopyShape.quadraticCurveTo(0.45, 1.08, -0.22, 1.10);
  canopyShape.quadraticCurveTo(-0.98, 1.08, -1.44, 0.73);

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 0.86,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.085,
    bevelSegments: 3,
    curveSegments: 14,
  });
  canopyGeo.translate(0, 0, -0.43);
  canopyGeo.rotateY(-Math.PI / 2);
  canopyGeo.computeVertexNormals();

  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 1.38), cockpitInteriorMat);
  cockpitTub.position.set(0, 0.73, -0.22);
  chassisGroup.add(cockpitTub);

  for (const sx of [-0.21, 0.21]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.14), cockpitInteriorMat);
    seatBack.position.set(sx, 0.86, -0.58);
    seatBack.rotation.x = -0.28;
    chassisGroup.add(seatBack);
  }

  const dashCluster = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.05), accentEmissiveMat);
  dashCluster.position.set(0, 0.82, 0.36);
  dashCluster.rotation.x = -0.35;
  chassisGroup.add(dashCluster);

  const canopyMesh = new THREE.Mesh(canopyGeo, canopyGlassMat);
  canopyMesh.name = 'canopy_glass';
  canopyMesh.castShadow = false;
  canopyMesh.userData.skipGtao = true;
  chassisGroup.add(canopyMesh);

  // Gothic dorsal spine + carbon mirrors
  const spineShape = new THREE.Shape();
  spineShape.moveTo(-1.76, 0.80);
  spineShape.lineTo(-0.20, 1.14);
  spineShape.lineTo(0.36, 1.01);
  spineShape.lineTo(0.28, 0.94);
  spineShape.lineTo(-0.20, 1.07);
  spineShape.lineTo(-1.68, 0.76);
  spineShape.closePath();

  const spineGeo = new THREE.ExtrudeGeometry(spineShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 1,
  });
  spineGeo.translate(0, 0, -0.035);
  spineGeo.rotateY(-Math.PI / 2);
  chassisGroup.add(new THREE.Mesh(spineGeo, secondaryArmorMat));

  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.055), carbonMat);
    stalk.position.set(side * 0.95, 0.76, 0.64);
    stalk.rotation.z = side * 0.22;
    chassisGroup.add(stalk);

    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.14), bodyPaintMat);
    pod.position.set(side * 1.06, 0.79, 0.62);
    chassisGroup.add(pod);
  }

  // --- 4. Carbon Front Splitter, Air-Curtain Canards, Side Skirts & Rear Diffuser Tunnel ---
  const splitterShape = new THREE.Shape();
  splitterShape.moveTo(-1.06, 0);
  splitterShape.lineTo(1.06, 0);
  splitterShape.lineTo(0.92, 0.38);
  splitterShape.lineTo(0.38, 0.50);
  splitterShape.lineTo(-0.38, 0.50);
  splitterShape.lineTo(-0.92, 0.38);
  splitterShape.closePath();

  const splitterGeo = new THREE.ExtrudeGeometry(splitterShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 1,
  });
  splitterGeo.rotateX(Math.PI / 2);
  const frontSplitter = new THREE.Mesh(splitterGeo, carbonMat);
  frontSplitter.position.set(0, 0.185, 2.02);
  frontSplitter.castShadow = true;
  chassisGroup.add(frontSplitter);

  const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.02, 0.04), crimsonTrimMat);
  frontTrim.position.set(0, 0.18, 2.48);
  chassisGroup.add(frontTrim);

  for (const sx of [-0.48, 0, 0.48]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.075, 0.28), carbonMat);
    strake.position.set(sx, 0.205, 2.26);
    chassisGroup.add(strake);
  }

  const noseBadge = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.016, 0.085), accentEmissiveMat);
  noseBadge.position.set(0, 0.37, 2.32);
  noseBadge.rotation.x = 0.25;
  chassisGroup.add(noseBadge);

  const skirtGeo = new THREE.BoxGeometry(0.15, 0.052, 2.12);
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(side * 1.04, 0.185, 0.02);
    chassisGroup.add(skirt);

    const skirtPin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 1.98), crimsonTrimMat);
    skirtPin.position.set(side * 1.11, 0.185, 0.02);
    chassisGroup.add(skirtPin);

    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.022, 0.28), carbonMat);
    canard.position.set(side * 1.05, 0.29, 2.08);
    canard.rotation.z = side * -0.2;
    chassisGroup.add(canard);
  }

  // Deep multi-strake rear diffuser + underbody venturi plate
  const diffuserPlate = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.04, 0.56), carbonMat);
  diffuserPlate.position.set(0, 0.21, -2.14);
  diffuserPlate.rotation.x = 0.18;
  chassisGroup.add(diffuserPlate);

  const finGeo = new THREE.BoxGeometry(0.03, 0.24, 0.50);
  for (const fx of [-0.66, -0.34, 0, 0.34, 0.66]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(fx, 0.23, -2.20);
    chassisGroup.add(fin);
  }

  // --- 5. Swan-Neck GT Rear Wing + Archetype Dorsal Aero ---
  const pylonShape = new THREE.Shape();
  pylonShape.moveTo(0.04, 0);
  pylonShape.lineTo(0.28, 0);
  pylonShape.lineTo(0.04, 0.42);
  pylonShape.lineTo(0.12, 0.49);
  pylonShape.lineTo(-0.04, 0.49);
  pylonShape.lineTo(-0.16, 0.38);
  pylonShape.closePath();

  const pylonGeo = new THREE.ExtrudeGeometry(pylonShape, {
    depth: 0.038,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 1,
  });
  pylonGeo.translate(0, 0, -0.019);
  pylonGeo.rotateY(-Math.PI / 2);

  for (const sx of [-0.52, 0.52]) {
    const pylon = new THREE.Mesh(pylonGeo, secondaryArmorMat);
    pylon.position.set(sx, 0.76, -2.06);
    pylon.castShadow = true;
    chassisGroup.add(pylon);
  }

  const wingBladeShape = new THREE.Shape();
  wingBladeShape.moveTo(-0.26, 0.045);
  wingBladeShape.quadraticCurveTo(0, 0.095, 0.26, 0.01);
  wingBladeShape.quadraticCurveTo(0, -0.02, -0.26, 0.045);

  const wingBladeGeo = new THREE.ExtrudeGeometry(wingBladeShape, {
    depth: 2.22,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  wingBladeGeo.translate(0, 0, -1.11);
  wingBladeGeo.rotateY(-Math.PI / 2);

  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
  wingBlade.position.set(0, 1.18, -2.18);
  wingBlade.rotation.x = -0.15;
  wingBlade.castShadow = true;
  chassisGroup.add(wingBlade);

  if (isSpectre) {
    const lowerWing = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.032, 0.22), bodyPaintMat);
    lowerWing.position.set(0, 0.99, -2.10);
    lowerWing.rotation.x = -0.1;
    chassisGroup.add(lowerWing);

    for (const sx of [-0.36, 0.36]) {
      const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.23, 0.92), bodyPaintMat);
      dorsalFin.position.set(sx, 0.93, -1.36);
      dorsalFin.rotation.x = -0.12;
      chassisGroup.add(dorsalFin);
    }
  }

  const endplateShape = new THREE.Shape();
  endplateShape.moveTo(-0.36, -0.16);
  endplateShape.lineTo(0.30, -0.08);
  endplateShape.lineTo(0.24, 0.16);
  endplateShape.lineTo(-0.38, 0.11);
  endplateShape.closePath();

  const endplateGeo = new THREE.ExtrudeGeometry(endplateShape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  endplateGeo.translate(0, 0, -0.014);
  endplateGeo.rotateY(-Math.PI / 2);

  for (const side of [-1, 1]) {
    const ep = new THREE.Mesh(endplateGeo, bodyPaintMat);
    ep.position.set(side * 1.13, 1.18, -2.18);
    chassisGroup.add(ep);

    const epGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.02, 0.46),
      accentEmissiveMat
    );
    epGlow.position.set(side * 1.145, 1.20, -2.20);
    chassisGroup.add(epGlow);
  }

  // --- 6. Twin-Projector Recessed LED Headlights + Razor Tail-Blade Signatures ---
  const beamConeGeo = new THREE.ConeGeometry(0.48, 4.4, 10, 1, true);
  beamConeGeo.rotateX(Math.PI / 2);
  const beamConeMat = new THREE.MeshBasicMaterial({
    color: visuals.headlightColor,
    transparent: true,
    opacity: 0.022,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  for (const side of [-1, 1]) {
    const hlHousing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.14), cockpitInteriorMat);
    hlHousing.position.set(side * 0.74, 0.40, 2.18);
    hlHousing.rotation.y = side * -0.25;
    chassisGroup.add(hlHousing);

    const hlLens = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.15, 0.035), lensCoverMat);
    hlLens.position.set(side * 0.75, 0.40, 2.25);
    hlLens.rotation.y = side * -0.25;
    hlLens.userData.skipGtao = true;
    chassisGroup.add(hlLens);

    // Twin crisp projector LED cubes (reference video 00:06 optical signature)
    for (const px of [-0.11, 0.09]) {
      const proj = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.06), headlightMat);
      proj.position.set(side * (0.73 + px), 0.40, 2.22);
      proj.rotation.y = side * -0.25;
      chassisGroup.add(proj);
    }

    // Razor-thin upper DRL blade
    const hlTop = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.022, 0.10), headlightMat);
    hlTop.position.set(side * 0.70, 0.45, 2.26);
    hlTop.rotation.y = side * -0.26;
    hlTop.rotation.z = side * 0.14;
    chassisGroup.add(hlTop);

    // Sleek vertical corner DRL fang
    const hlFang = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.09), headlightMat);
    hlFang.position.set(side * 0.88, 0.36, 2.20);
    hlFang.rotation.z = side * -0.28;
    hlFang.rotation.y = side * -0.22;
    chassisGroup.add(hlFang);

    if (isSpectre) {
      const hlInner = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.026, 0.08), crimsonTrimMat);
      hlInner.position.set(side * 0.56, 0.38, 2.28);
      chassisGroup.add(hlInner);
    }

    const cone = new THREE.Mesh(beamConeGeo, beamConeMat);
    cone.position.set(side * 0.68, 0.36, 4.4);
    cone.userData.skipGtao = true;
    chassisGroup.add(cone);
  }

  // Segmented twin-chevron crimson tail blades (reference video 00:02–00:03 rear signature)
  const tailCenterBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.030, 0.06),
    tailLightMat
  );
  tailCenterBar.name = 'tail_lights';
  tailCenterBar.position.set(0, 0.65, -2.33);
  chassisGroup.add(tailCenterBar);

  for (const side of [-1, 1]) {
    const outerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.038, 0.08), tailLightMat);
    outerBlade.position.set(side * 0.72, 0.66, -2.32);
    outerBlade.rotation.z = side * 0.18;
    chassisGroup.add(outerBlade);

    const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.032, 0.08), tailLightMat);
    lowerBlade.position.set(side * 0.76, 0.59, -2.31);
    lowerBlade.rotation.z = side * -0.14;
    chassisGroup.add(lowerBlade);

    const fang = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.19, 0.08), tailLightMat);
    fang.position.set(side * 0.94, 0.53, -2.30);
    fang.rotation.z = side * 0.24;
    chassisGroup.add(fang);
  }

  // Center-pair exhaust nozzles + warm ember afterburner cores (00:02–00:03)
  const nozzleGeo = new THREE.CylinderGeometry(0.095, 0.125, 0.24, 10);
  nozzleGeo.rotateX(Math.PI / 2);
  const coreGeo = new THREE.CylinderGeometry(0.068, 0.035, 0.15, 8);
  coreGeo.rotateX(Math.PI / 2);

  const thrusterMeshes: THREE.Mesh[] = [];
  for (const sx of [-0.22, 0.22]) {
    const nozzle = new THREE.Mesh(nozzleGeo, secondaryArmorMat);
    nozzle.position.set(sx, 0.41, -2.32);
    chassisGroup.add(nozzle);

    const core = new THREE.Mesh(coreGeo, thrusterCoreMat);
    core.position.set(sx, 0.41, -2.34);
    chassisGroup.add(core);
    thrusterMeshes.push(core);
  }

  // --- 7. Grounded Contact Shadow ---
  const shadowGeo = new THREE.PlaneGeometry(2.85, 5.45);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.84,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.03, 0);
  contactShadow.userData.skipGtao = true;
  root.add(contactShadow);

  bakeStaticSubmeshesByMaterial(chassisGroup, {
    preserveObjects: new Set(thrusterMeshes),
    disposeSourceGeometries: true,
  });

  // --- 8. Forged Y-Spoke Wheels, Wide Rear Tires & Calibrated Brake Discs ---
  const r = physics.wheelRadius;
  const tireWidth = 0.31;
  const lathePoints = [
    new THREE.Vector2(r * 0.62, -tireWidth * 0.46),
    new THREE.Vector2(r * 0.92, -tireWidth * 0.50),
    new THREE.Vector2(r, -tireWidth * 0.34),
    new THREE.Vector2(r, tireWidth * 0.34),
    new THREE.Vector2(r * 0.92, tireWidth * 0.50),
    new THREE.Vector2(r * 0.62, tireWidth * 0.46),
  ];
  const tireGeo = new THREE.LatheGeometry(lathePoints, 24);
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();

  const rimBarrelGeo = new THREE.CylinderGeometry(r * 0.64, r * 0.64, tireWidth * 0.78, 16);
  rimBarrelGeo.rotateZ(Math.PI / 2);

  const rimRingGeo = new THREE.TorusGeometry(r * 0.61, 0.012, 8, 24);
  rimRingGeo.rotateY(Math.PI / 2);

  const hubGeo = new THREE.CylinderGeometry(r * 0.19, r * 0.19, tireWidth * 0.90, 12);
  hubGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(tireWidth * 0.72, r * 0.58, 0.026);
  const discGeo = new THREE.CylinderGeometry(r * 0.51, r * 0.51, 0.036, 18);
  discGeo.rotateZ(Math.PI / 2);
  const rotorBellGeo = new THREE.CylinderGeometry(r * 0.28, r * 0.28, 0.052, 14);
  rotorBellGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.11, 0.18, 0.14);

  const buildWheelAssembly = (name: string, isLeft: boolean) => {
    const knuckle = new THREE.Group();
    knuckle.name = `knuckle_${name}`;

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(isLeft ? -0.02 : 0.02, 0.04, -r * 0.38);
    knuckle.add(caliper);

    const spinGroup = new THREE.Group();
    spinGroup.name = name;

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinGroup.add(tire);

    const barrel = new THREE.Mesh(rimBarrelGeo, secondaryArmorMat);
    spinGroup.add(barrel);

    const rimRing = new THREE.Mesh(rimRingGeo, rimAccentMat);
    rimRing.position.x = isLeft ? tireWidth * 0.38 : -tireWidth * 0.38;
    spinGroup.add(rimRing);

    const disc = new THREE.Mesh(discGeo, metallicRimMat);
    spinGroup.add(disc);

    const rotorBell = new THREE.Mesh(rotorBellGeo, secondaryArmorMat);
    spinGroup.add(rotorBell);

    const hub = new THREE.Mesh(hubGeo, accentEmissiveMat);
    spinGroup.add(hub);

    for (let s = 0; s < 5; s++) {
      const baseAngle = (s * Math.PI * 2) / 5;
      for (const delta of [-0.14, 0.14]) {
        const spoke = new THREE.Mesh(spokeGeo, metallicRimMat);
        const angle = baseAngle + delta;
        const radMid = r * 0.34;
        spoke.position.set(
          isLeft ? tireWidth * 0.10 : -tireWidth * 0.10,
          Math.cos(angle) * radMid,
          Math.sin(angle) * radMid
        );
        spoke.rotation.x = angle - delta * 0.5;
        spinGroup.add(spoke);
      }
    }

    bakeStaticSubmeshesByMaterial(spinGroup, {
      preserveObjects: new Set([tire]),
      disposeSourceGeometries: false,
    });

    knuckle.add(spinGroup);
    return { knuckle, spinGroup };
  };

  const halfTrack = physics.trackWidth * 0.5;
  const frontZ = physics.wheelBase * 0.5;
  const rearZ = -physics.wheelBase * 0.5;

  const fl = buildWheelAssembly('wheel_fl', true);
  fl.knuckle.position.set(halfTrack, r, frontZ);
  root.add(fl.knuckle);

  const fr = buildWheelAssembly('wheel_fr', false);
  fr.knuckle.position.set(-halfTrack, r, frontZ);
  root.add(fr.knuckle);

  const rl = buildWheelAssembly('wheel_rl', true);
  rl.knuckle.position.set(halfTrack, r, rearZ);
  root.add(rl.knuckle);

  const rr = buildWheelAssembly('wheel_rr', false);
  rr.knuckle.position.set(-halfTrack, r, rearZ);
  root.add(rr.knuckle);

  rimBarrelGeo.dispose();
  rimRingGeo.dispose();
  hubGeo.dispose();
  spokeGeo.dispose();
  discGeo.dispose();
  rotorBellGeo.dispose();

  // Lightweight pooled wireframe glitch shell activated only during Corrupt Reality bursts
  const shellGeo = new THREE.BoxGeometry(2.26, 1.16, 4.86);
  const shellMat = new THREE.MeshBasicMaterial({
    color: 0x00ff9d,
    wireframe: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const corruptionShell = new THREE.Mesh(shellGeo, shellMat);
  corruptionShell.name = 'corruption_shell';
  corruptionShell.position.set(0, 0.64, -0.02);
  corruptionShell.visible = false;
  corruptionShell.userData.skipGtao = true;
  chassisGroup.add(corruptionShell);

  return {
    root,
    chassisGroup,
    steerKnuckles: {
      fl: fl.knuckle,
      fr: fr.knuckle,
    },
    wheels: {
      fl: fl.spinGroup,
      fr: fr.spinGroup,
      rl: rl.spinGroup,
      rr: rr.spinGroup,
    },
    tailLightMaterials: [tailLightMat],
    thrusterMeshes,
    bodyPaintMaterials: [bodyPaintMat, secondaryArmorMat],
    accentEmissiveMaterials: [accentEmissiveMat, rimAccentMat, crimsonTrimMat],
    corruptionShell,
  };
}

