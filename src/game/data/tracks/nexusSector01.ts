import { TrackDefinition } from '../../../types/game';

export const NEXUS_SECTOR_01: TrackDefinition = {
  id: 'nexus-sector-01',
  name: 'NEXUS SECTOR 01',
  sectorCode: 'CATACOMB EXPRESSWAY',
  description:
    'Autopista elevada suspendida entre catedrales tecnológicas, túneles industriales y nodos inestables de la simulación.',
  difficultyLabel: 'Equilibrado',
  roadWidth: 15.5,
  totalLaps: 3,
  checkpointCount: 8,
  // Closed 3D loop (~1,650m) with sweeping curves, elevation bridge, industrial tunnel, and technical S-section
  controlPoints: [
    [0, 0, 0],          // Start / Finish Cathedral Gate
    [0, 0.5, 110],      // Main straightaway sprint
    [22, 4.5, 225],     // Climbing sweep right
    [95, 10.0, 305],    // Elevated Gothic Cathedral Bridge
    [195, 11.5, 315],   // High apex bridge turn
    [280, 6.5, 250],    // Descent into industrial sector
    [310, 0.0, 145],    // Industrial Tunnel entry
    [295, -2.5, 35],    // Deep curved tunnel
    [235, -1.0, -70],   // Tunnel exit sweep
    [155, 2.5, -145],   // Technical chicane entry
    [95, 4.0, -220],    // S-curve apex 1
    [15, 2.0, -255],    // S-curve apex 2
    [-70, 0.0, -210],   // Outer sector hairpin sweep
    [-95, -1.5, -110],  // Back straight launch
    [-55, -0.5, -35],   // Final chicane into start straight
  ],
  // Normalized curve intervals [startT, endT] for industrial cyber-tunnels
  tunnelIntervals: [[0.38, 0.56]],
  // Normalized curve intervals for monumental gothic cathedral arches
  cathedralIntervals: [
    [0.14, 0.30],
    [0.86, 0.98],
  ],
};
