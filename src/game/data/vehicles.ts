import { VehicleSpec } from '../../types/game';

export const VEHICLE_CATALOG: VehicleSpec[] = [
  {
    id: 'valkyrie-ix',
    name: 'VALKYRIE-IX',
    codename: 'OBSIDIAN PHANTOM',
    manufacturer: 'KRONOS-GOTHIC DIVISION',
    description:
      'Hiperauto de asalto en obsidiana satinada, contrafuertes aero traseros, ópticas LED duales y alerón cuello de cisne.',
    modelSource: 'procedural',
    physics: {
      maxSpeed: 78, // ~280 km/h
      reverseSpeed: 22,
      acceleration: 34,
      braking: 52,
      drag: 0.0042,
      steeringSpeed: 2.35,
      maxSteerAngle: 0.44,
      grip: 9.2,
      driftGrip: 2.85,
      mass: 1280,
      wheelRadius: 0.36,
      wheelBase: 2.92,
      trackWidth: 1.98,
      suspensionTravel: 0.08,
    },
    visuals: {
      archetype: 'valkyrie',
      bodyColor: 0x222a3a,
      secondaryColor: 0x2d374a,
      trimColor: 0x3b4861,
      accentEmissive: 0x00e08e,
      rimAccentEmissive: 0x00d182,
      tailEmissive: 0xff2246,
      headlightColor: 0xe6f0ff,
      glassTint: 0x101724,
    },
    audio: {
      baseFrequency: 52,
      harmonicRatio: 1.5,
      filterMaxHz: 2600,
    },
  },
  {
    id: 'spectre-k8',
    name: 'SPECTRE-K8',
    codename: 'CRIMSON INTERCEPTOR',
    manufacturer: 'VALHALLA CYBERNETICS',
    description:
      'Interceptor bicapa carmesí metalizado con doble aleta dorsal, conductos laterales esculpidos y aceleración extrema.',
    modelSource: 'procedural',
    physics: {
      maxSpeed: 75, // ~270 km/h
      reverseSpeed: 24,
      acceleration: 38.5,
      braking: 56,
      drag: 0.0044,
      steeringSpeed: 2.62,
      maxSteerAngle: 0.48,
      grip: 9.6,
      driftGrip: 2.55,
      mass: 1160,
      wheelRadius: 0.35,
      wheelBase: 2.82,
      trackWidth: 1.94,
      suspensionTravel: 0.075,
    },
    visuals: {
      archetype: 'spectre',
      bodyColor: 0x7a0f22,
      secondaryColor: 0x232938,
      trimColor: 0x3d1927,
      accentEmissive: 0xff2b4e,
      rimAccentEmissive: 0xed2145,
      tailEmissive: 0xff2950,
      headlightColor: 0xe6f0ff,
      glassTint: 0x120e1c,
    },
    audio: {
      baseFrequency: 60,
      harmonicRatio: 1.62,
      filterMaxHz: 2950,
    },
  },
];

export function getDefaultVehicle(): VehicleSpec {
  return VEHICLE_CATALOG[0];
}

export function getVehicleById(id: string): VehicleSpec {
  return VEHICLE_CATALOG.find((v) => v.id === id) ?? VEHICLE_CATALOG[0];
}
