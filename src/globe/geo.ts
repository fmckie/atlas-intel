// ============================================================================
// Atlas Intel — Globe geometry helpers
// The globe has a radius of 100 units, so one unit is about 64 km.
// ============================================================================

import * as THREE from 'three';

export const RADIUS = 100;
export const KM_PER_UNIT = 6371 / RADIUS;
const RAD = Math.PI / 180;

/** Position on (or above) the globe. Matches three-globe's own coordinates. */
export function toVector(lat: number, lng: number, altKm = 0): THREE.Vector3 {
  const phi = (90 - lat) * RAD;
  const theta = (90 - lng) * RAD;
  const r = RADIUS + altKm / KM_PER_UNIT;
  return new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

/** Unit vector pointing along a compass heading at a place on the globe. */
export function headingVector(lat: number, lng: number, heading: number): THREE.Vector3 {
  const up = toVector(lat, lng).normalize();
  const east = new THREE.Vector3(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  return north.multiplyScalar(Math.cos(heading * RAD)).addScaledVector(east, Math.sin(heading * RAD)).normalize();
}

/** Where the sun is directly overhead, to within a fraction of a degree. */
export function sunDirection(when: Date): THREE.Vector3 {
  const d = when.getTime() / 86_400_000 - 10_957.5; // days since noon on 1 January 2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = 23.4393 * RAD;
  const lat = Math.asin(Math.sin(tilt) * Math.sin(l)) / RAD;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l)) / RAD;
  const sidereal = (18.697374558 + 24.06570982441908 * d) * 15;
  return toVector(lat, (((ra - sidereal) % 360) + 540) % 360 - 180).normalize();
}
