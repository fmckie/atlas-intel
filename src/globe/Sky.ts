// ============================================================================
// Atlas Intel — The real sky
// 9,096 stars where they are tonight, the Sun and Moon in position, the thin
// shell of air lit by the Sun, and the aurora as NOAA forecasts it right now.
// ============================================================================

import * as THREE from 'three';
import { moonPosition, RADIUS, siderealAngle, sunDirection } from './geo';

const FAR = 'gl_Position.z = gl_Position.w * 0.999999;'; // behind everything, but still hidden by the Earth

/** Colour of a star from its temperature. */
function starColor(kelvin: number): THREE.Color {
  const t = Math.min(Math.max(kelvin, 2500), 20000);
  return t < 6500 ? new THREE.Color('#ffb27a').lerp(new THREE.Color('#fffaf2'), (t - 2500) / 4000) : new THREE.Color('#fffaf2').lerp(new THREE.Color('#a9c6ff'), Math.min((t - 6500) / 8000, 1));
}

const AIR = /* glsl */ `
  uniform vec3 sun; varying vec3 vN; varying vec3 vP;
  void main() {
    vec3 v = normalize(cameraPosition - vP), n = normalize(vN);
    float edge = pow(clamp(1.0 + dot(n, v) * 1.0, 0.0, 1.0), 1.0);
    float thick = smoothstep(0.0, 0.34, -dot(n, v)) ;
    float s = dot(n, sun);
    float day = smoothstep(-0.22, 0.28, s), dusk = exp(-pow((s + 0.02) / 0.13, 2.0));
    vec3 c = mix(vec3(0.20, 0.46, 1.0), vec3(0.50, 0.74, 1.0), thick) * day + vec3(1.0, 0.42, 0.14) * dusk * 0.55;
    gl_FragColor = vec4(c * pow(thick, 1.7) * 1.15 * min(edge * 4.0, 1.0), 1.0);
  }`;

const AURORA = /* glsl */ `
  uniform sampler2D map; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
  void main() {
    float a = texture2D(map, vUv).r;
    float dark = 1.0 - smoothstep(-0.16, 0.06, dot(normalize(vN), sun));
    float slant = 1.0 / max(abs(dot(normalize(vN), normalize(cameraPosition - vP))), 0.22);
    vec3 c = mix(vec3(0.12, 0.95, 0.46), vec3(0.72, 0.30, 0.92), smoothstep(0.42, 0.95, a));
    gl_FragColor = vec4(c * smoothstep(0.03, 0.55, a) * dark * min(slant, 3.0) * 0.36, 1.0);
  }`;

const SURFACE = 'varying vec2 vUv; varying vec3 vN; varying vec3 vP; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }';

export class Sky {
  private sun = new THREE.Vector3();
  private turn = { value: new THREE.Matrix3() };
  private glare: THREE.Mesh;
  private moon: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private aurora: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private dpr = { value: 1 };
  private last = 0;

  constructor(private scene: THREE.Scene) {
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const air = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.022, 128, 96), new THREE.ShaderMaterial({ ...add, side: THREE.BackSide, vertexShader: SURFACE, fragmentShader: AIR, uniforms: { sun: { value: this.sun } } }));
    air.renderOrder = -1;

    this.glare = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), new THREE.ShaderMaterial({ ...add,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; void main() { float r = length(vUv);
        float disc = 1.0 - smoothstep(0.026, 0.032, r);
        float glow = exp(-r * 22.0) * 0.9 + exp(-r * 6.5) * 0.24;
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * disc * 1.6 + vec3(1.0, 0.86, 0.66) * glow * (1.0 - smoothstep(0.7, 1.0, r)), 1.0); }` }));
    this.glare.renderOrder = -3;

    this.moon = new THREE.Mesh(new THREE.SphereGeometry(27.3, 48, 32).rotateY(-Math.PI / 2), new THREE.ShaderMaterial({
      vertexShader: SURFACE, uniforms: { map: { value: new THREE.TextureLoader().load('/textures/moon.jpg') }, sun: { value: this.sun } },
      fragmentShader: 'uniform sampler2D map; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; void main() { float l = max(dot(normalize(vN), sun), 0.0); gl_FragColor = vec4(texture2D(map, vUv).rgb * (0.02 + 1.25 * pow(l, 0.7)), 1.0); }',
    }));

    const cells = new THREE.DataTexture(new Uint8Array(360 * 181), 360, 181, THREE.RedFormat);
    this.aurora = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.017, 180, 90), new THREE.ShaderMaterial({ ...add, vertexShader: SURFACE, fragmentShader: AURORA, uniforms: { map: { value: cells }, sun: { value: this.sun } } }));
    this.aurora.rotation.y = -Math.PI / 2; // same longitude origin as the globe
    this.aurora.renderOrder = 3.5;
    this.aurora.visible = false;
    scene.add(air, this.glare, this.moon, this.aurora);
    // NASA's map of the Milky Way, lined up with the same stars
    const band = new THREE.TextureLoader().load('/textures/milkyway.jpg');
    band.generateMipmaps = false;
    band.minFilter = THREE.LinearFilter;
    const milky = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.ShaderMaterial({ ...add, side: THREE.BackSide, uniforms: { map: { value: band }, turn: this.turn },
      vertexShader: `uniform mat3 turn; varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (turn * position), 1.0); ${FAR} }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vD; void main() { vec3 d = normalize(vD);
        vec2 uv = vec2(fract(0.5 - atan(d.x, d.z) / 6.2831853), asin(d.y) / 3.1415927 + 0.5);
        vec3 c = texture2D(map, uv).rgb; gl_FragColor = vec4(pow(c, vec3(1.25)) * 0.34, 1.0); }` }));
    milky.frustumCulled = false;
    milky.renderOrder = -6;
    scene.add(milky);
    void this.loadStars();
  }

  private async loadStars(): Promise<void> {
    const rows = (await (await fetch('/stars.json')).json()) as [number, number, number, number][];
    const at: number[] = [], color: number[] = [], size: number[] = [], rad = Math.PI / 180;
    for (const [ra, dec, mag, kelvin] of rows) {
      at.push(Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad), Math.cos(dec * rad) * Math.cos(ra * rad));
      const light = Math.min(Math.pow(10, -0.4 * (mag - 1.2)), 3); // brightness falls 2.5 times per magnitude
      starColor(kelvin).multiplyScalar(0.26 + 0.9 * Math.pow(light, 0.42)).toArray(color, color.length);
      size.push(1.15 + 2.3 * Math.pow(light, 0.4));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(color, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    const stars = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { turn: this.turn, dpr: this.dpr },
      vertexShader: `attribute vec3 tint; attribute float size; uniform mat3 turn; uniform float dpr; varying vec3 vC;
        void main() { vC = tint; gl_PointSize = size * dpr; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (turn * position), 1.0); ${FAR} }`,
      fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (1.0 - smoothstep(0.25, 1.0, r)), 1.0); }',
    }));
    stars.frustumCulled = false;
    stars.renderOrder = -5;
    this.scene.add(stars);
  }

  /** Aurora strength from 0 to 100, as [longitude 0 to 359, latitude, value]. */
  setAurora(cells: [number, number, number][]): void {
    const t = this.aurora.material.uniforms.map.value as THREE.DataTexture, data = t.image.data as Uint8Array;
    data.fill(0);
    for (const [lon, lat, value] of cells) data[(Math.round(lat) + 90) * 360 + ((Math.round(lon) + 180) % 360)] = Math.min(value * 2.55, 255);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true;
    this.aurora.userData.ready = cells.length > 0;
    this.aurora.visible = this.aurora.userData.ready && this.aurora.userData.on !== false;
  }

  showAurora(on: boolean): void {
    this.aurora.userData.on = on;
    this.aurora.visible = on && !!this.aurora.userData.ready;
  }

  update(camera: THREE.PerspectiveCamera, dpr: number): void {
    this.dpr.value = dpr;
    if (performance.now() - this.last > 5000 || !this.last) {
      this.last = performance.now();
      const now = new Date();
      this.sun.copy(sunDirection(now));
      this.turn.value.setFromMatrix4(new THREE.Matrix4().makeRotationY(-siderealAngle(now)));
      this.moon.position.copy(moonPosition(now));
      this.moon.lookAt(0, 0, 0);
    }
    this.glare.position.copy(this.sun).multiplyScalar(9000);
    this.glare.quaternion.copy(camera.quaternion);
  }
}
