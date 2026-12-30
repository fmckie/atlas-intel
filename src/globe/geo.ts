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

const daysSince2000 = (when: Date) => when.getTime() / 86_400_000 - 10_957.5;

/** How far the Earth has turned against the stars, in radians. */
export function siderealAngle(when: Date): number {
  return (((18.697374558 + 24.06570982441908 * daysSince2000(when)) * 15) % 360) * RAD;
}

/** Where the Moon is, at its real distance. Good to about a degree. */
export function moonPosition(when: Date): THREE.Vector3 {
  const d = daysSince2000(when), tilt = 23.4393 * RAD;
  const m = (134.963 + 13.064993 * d) * RAD, lon = (218.316 + 13.176396 * d) * RAD + 6.289 * RAD * Math.sin(m), lat = 5.128 * RAD * Math.sin((93.272 + 13.22935 * d) * RAD);
  const ra = Math.atan2(Math.sin(lon) * Math.cos(tilt) - Math.tan(lat) * Math.sin(tilt), Math.cos(lon));
  const dec = Math.asin(Math.sin(lat) * Math.cos(tilt) + Math.cos(lat) * Math.sin(tilt) * Math.sin(lon));
  return toVector(dec / RAD, (ra - siderealAngle(when)) / RAD, 385_001 - 20_905 * Math.cos(m) - 6371);
}

/** The Sun's height above the horizon and compass direction at a place, in degrees. */
export function sunAt(lat: number, lng: number, when = new Date()): { height: number; bearing: number } {
  const sun = sunDirection(when), up = toVector(lat, lng).normalize(), north = headingVector(lat, lng, 0), east = headingVector(lat, lng, 90);
  return { height: Math.asin(sun.dot(up)) / RAD, bearing: ((Math.atan2(sun.dot(east), sun.dot(north)) / RAD) + 360) % 360 };
}

/** The place `km` away from another along a compass bearing. Returns [lng, lat]. */
export function travel(lat: number, lng: number, bearing: number, km: number): [number, number] {
  const a = km / 6371, f = lat * RAD, b = bearing * RAD;
  const f2 = Math.asin(Math.sin(f) * Math.cos(a) + Math.cos(f) * Math.sin(a) * Math.cos(b));
  return [lng + Math.atan2(Math.sin(b) * Math.sin(a) * Math.cos(f), Math.cos(a) - Math.sin(f) * Math.sin(f2)) / RAD, f2 / RAD];
}
