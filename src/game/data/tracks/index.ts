import { TrackDefinition } from '../../../types/game';
import { NEXUS_SECTOR_01 } from './nexusSector01';
import { NEXUS_SECTOR_02 } from './nexusSector02';

export const TRACK_CATALOG: TrackDefinition[] = [NEXUS_SECTOR_01, NEXUS_SECTOR_02];

export function getDefaultTrack(): TrackDefinition {
  return TRACK_CATALOG[0];
}

export function getTrackById(id: string): TrackDefinition {
  return TRACK_CATALOG.find((t) => t.id === id) ?? TRACK_CATALOG[0];
}
