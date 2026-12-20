import { TrackDefinition } from '../../../types/game';

export const NEXUS_SECTOR_02: TrackDefinition = {
  id: 'nexus-sector-02',
  name: 'NEXUS SECTOR 02',
  sectorCode: 'ABYSSAL VIADUCT',
  description:
    'Viaducto de alta velocidad con rectas kilométricas, puente catedralicio elevado y horquillas nocturnas de frenada profunda.',
  difficultyLabel: 'Alta Velocidad',
  roadWidth: 16.5,
  totalLaps: 3,
  checkpointCount: 8,
  controlPoints: [
    [0, 0, 0],
    [0, 1.0, 145],
    [35, 6.0, 285],
    [130, 13.5, 345],
    [255, 14.0, 290],
    [325, 7.0, 175],
    [295, -1.5, 45],
    [200, -3.0, -35],
    [185, 1.5, -165],
    [95, 5.5, -265],
    [-40, 3.0, -245],
    [-125, -1.0, -145],
    [-80, -0.5, -55],
  ],
  tunnelIntervals: [
    [0.42, 0.56],
    [0.82, 0.90],
  ],
  cathedralIntervals: [
    [0.12, 0.28],
    [0.64, 0.74],
  ],
};
