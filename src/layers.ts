// ============================================================================
// Atlas Intel — What can be shown on the globe, and whether it starts switched on
// ============================================================================

import type { MarkerKind } from '@/types/index';

export const LAYERS: { id: string; kind?: MarkerKind; on: boolean }[] = [
  { id: 'aircraft', kind: 'flight', on: true }, { id: 'vessels', kind: 'vessel', on: true }, { id: 'satellites', kind: 'satellite', on: true }, { id: 'airspace', kind: 'airspace', on: false },
  { id: 'us-navy', kind: 'navy', on: true }, { id: 'conflicts', kind: 'conflict', on: true }, { id: 'gps-jamming', kind: 'gps-jam', on: false }, { id: 'botnets', kind: 'cyber', on: false },
  { id: 'chokepoints', kind: 'chokepoint', on: true }, { id: 'ports', kind: 'port', on: true }, { id: 'company-sites', kind: 'site', on: true }, { id: 'power-grid', kind: 'power', on: false }, { id: 'undersea-cables', on: false },
  { id: 'cameras', kind: 'camera', on: true }, { id: 'displacement', kind: 'displaced', on: true }, { id: 'wildfires', kind: 'fire', on: true }, { id: 'earthquakes', kind: 'earthquake', on: true },
  { id: 'volcanoes', kind: 'volcano', on: true }, { id: 'launches', kind: 'launch', on: false }, { id: 'aurora', on: true },
];
