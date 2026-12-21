import * as THREE from 'three';

const _sunOffset = new THREE.Vector3(48, 76, -34);
const _carForward = new THREE.Vector3();
const _stableFogColor = new THREE.Color(0x1a2333);
const _corruptFogColor = new THREE.Color(0x0d261e);
const _stableHemiSky = new THREE.Color(0x7d96ba);
const _corruptHemiSky = new THREE.Color(0x2da677);
const _stableHemiGround = new THREE.Color(0x1a2130);
const _corruptHemiGround = new THREE.Color(0x29111a);
const _stableRimColor = new THREE.Color(0x8c7ad4);
const _corruptRimColor = new THREE.Color(0x00e090);

export class LightingSystem {
  public readonly keyLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly headlightSpot: THREE.SpotLight;
  public readonly carReadFill: THREE.PointLight;
  private readonly fog: THREE.FogExp2;
  private readonly bgColor: THREE.Color;
  private shadowsEnabled: boolean;

  constructor(scene: THREE.Scene, shadowMapSize: 0 | 1024 | 2048) {
    this.shadowsEnabled = shadowMapSize > 0;
    this.bgColor = _stableFogColor.clone();
    scene.background = this.bgColor;

    // Atmospheric slate-blue depth fog separating foreground, midground towers, and distant mega-spires
    this.fog = new THREE.FogExp2(0x1a2333, 0.0028);
    scene.fog = this.fog;

    // Balanced overcast hemisphere fill so shadowed concrete, barriers, and car sides stay legible without washing out paint
    this.hemiLight = new THREE.HemisphereLight(0x6e85a8, 0x151b28, 0.82);
    scene.add(this.hemiLight);

    // Primary moonlight/skylight directional key (crisp form contrast without white clipping)
    this.keyLight = new THREE.DirectionalLight(0xd9e6fa, 1.55);
    this.keyLight.position.copy(_sunOffset);

    const d = 40;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 165;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;

    scene.add(this.keyLight);
    scene.add(this.keyLight.target);

    // Architectural & haunch separation rim light
    this.rimLight = new THREE.DirectionalLight(0x7c6bc4, 0.72);
    this.rimLight.position.set(-42, 28, 48);
    scene.add(this.rimLight);

    // Long-throw road-illuminating headlight beam: reads tarmac & barriers ahead without blinding glare
    this.headlightSpot = new THREE.SpotLight(0xe0ebff, 24, 105, Math.PI * 0.24, 0.85, 1.15);
    this.headlightSpot.castShadow = false;
    scene.add(this.headlightSpot);
    scene.add(this.headlightSpot.target);

    // Subtle local sky-bounce fill above the player car so wheels, aero, and flanks remain distinct inside tunnels
    this.carReadFill = new THREE.PointLight(0x6c8cb8, 0.85, 15, 1.8);
    this.carReadFill.castShadow = false;
    scene.add(this.carReadFill);

    this.applyQuality(shadowMapSize);
  }

  public applyQuality(shadowMapSize: 0 | 1024 | 2048): void {
    this.shadowsEnabled = shadowMapSize > 0;
    this.keyLight.castShadow = this.shadowsEnabled;
    if (!this.shadowsEnabled) {
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
      return;
    }
    if (this.keyLight.shadow.mapSize.x !== shadowMapSize) {
      this.keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    this.keyLight.shadow.needsUpdate = true;
  }

  public rebuildShadowMap(shadowMapSize: 0 | 1024 | 2048): void {
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    this.applyQuality(shadowMapSize);
  }

  public dispose(): void {
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  public update(carPosition: THREE.Vector3, realityBlend: number, carHeading = 0): void {
    if (this.shadowsEnabled) {
      this.keyLight.position.copy(carPosition).add(_sunOffset);
      this.keyLight.target.position.copy(carPosition);
    }

    _carForward.set(Math.sin(carHeading), 0, Math.cos(carHeading));
    this.headlightSpot.position.set(
      carPosition.x + _carForward.x * 2.1,
      carPosition.y + 0.92,
      carPosition.z + _carForward.z * 2.1
    );
    this.headlightSpot.target.position.set(
      carPosition.x + _carForward.x * 34,
      carPosition.y - 0.55,
      carPosition.z + _carForward.z * 34
    );

    this.carReadFill.position.set(
      carPosition.x - _carForward.x * 1.4,
      carPosition.y + 3.2,
      carPosition.z - _carForward.z * 1.4
    );
    this.carReadFill.color.setHex(realityBlend > 0.45 ? 0x45ba8c : 0x7ea0cc);

    this.bgColor.copy(_stableFogColor).lerp(_corruptFogColor, realityBlend);
    this.fog.color.copy(this.bgColor);
    this.fog.density = THREE.MathUtils.lerp(0.0028, 0.0036, realityBlend);

    this.hemiLight.color.copy(_stableHemiSky).lerp(_corruptHemiSky, realityBlend);
    this.hemiLight.groundColor.copy(_stableHemiGround).lerp(_corruptHemiGround, realityBlend);
    this.rimLight.color.copy(_stableRimColor).lerp(_corruptRimColor, realityBlend);
    this.rimLight.intensity = THREE.MathUtils.lerp(0.72, 0.92, realityBlend);
  }
}
