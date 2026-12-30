// ============================================================================
// Atlas Intel — Aircraft and ship models for the selected target
// Generic illustrations, one unit long, nose along +Y and up along +Z.
// ============================================================================

import * as THREE from 'three';

const paint = (color: string, roughness = 0.55, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function slab(points: [number, number][], depth: number, material: THREE.Material, z = 0): THREE.Mesh {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
  const mesh = new THREE.Mesh(g, material);
  mesh.position.z = z;
  return mesh;
}

function box(w: number, l: number, h: number, x: number, y: number, z: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, l, h), material);
  mesh.position.set(x, y, z + h / 2);
  return mesh;
}

export function aircraftModel(military: boolean): THREE.Group {
  const g = new THREE.Group();
  const body = paint(military ? '#8f9aa3' : '#f4f6f8', 0.35, 0.25), wing = paint(military ? '#7d8890' : '#cfd6dc', 0.4, 0.35);
  const dark = paint('#39424b', 0.5, 0.4), tail = paint(military ? '#7d8890' : '#2f6fb0', 0.4, 0.2);
  // Fuselage as a turned profile: rounded nose, straight cabin, tapered tail
  const profile = [[0, .5], [.018, .488], [.033, .462], [.043, .42], [.046, .36], [.046, -.2], [.036, -.34], [.018, -.46], [.004, -.5]];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 28), body));
  g.add(box(.05, .022, .012, 0, .445, .022, dark)); // cockpit windows
  for (const s of [1, -1]) {
    g.add(slab([[s * .03, .13], [s * .46, -.12], [s * .47, -.165], [s * .2, -.085], [s * .03, -.07]], .009, wing, -.018));
    g.add(slab([[s * .465, -.12], [s * .475, -.165], [s * .47, -.165], [s * .46, -.12]], .05, tail, -.01)); // winglet
    g.add(slab([[s * .015, -.37], [s * .175, -.455], [s * .175, -.485], [s * .015, -.46]], .007, wing, .008));
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(.024, .019, .1, 20), body);
    engine.position.set(s * .165, .065, -.04);
    const intake = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, .004, 20), dark);
    intake.position.set(s * .165, .116, -.04);
    g.add(engine, intake);
  }
  const fin = slab([[-.35, .02], [-.44, .155], [-.485, .155], [-.475, .02]], .008, tail);
  fin.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  fin.position.set(-.004, 0, 0);
  g.add(fin);
  return g;
}

export function shipModel(type: string, length: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const b = THREE.MathUtils.clamp(length && width ? width / length : 0.16, 0.12, 0.3) / 2;
  const outline = (k: number): [number, number][] => [[0, .5 * k], [b * .55 * k, .41 * k], [b * k, .29 * k], [b * k, -.45 * k], [b * .8 * k, -.5 * k], [-b * .8 * k, -.5 * k], [-b * k, -.45 * k], [-b * k, .29 * k], [-b * .55 * k, .41 * k]];
  const white = paint('#f1f4f6', .5), glass = paint('#26323d', .2, .5);
  if (type === 'Passenger ship') {
    g.add(slab(outline(1), .035, paint('#1c3f66', .5), -.01), slab(outline(.985), .012, white, .025));
    for (let i = 0; i < 4; i++) {
      g.add(box(b * (1.86 - i * .1), .74 - i * .07, .017, 0, -.03 - i * .012, .037 + i * .021, white));
      g.add(box(b * (1.88 - i * .1), .72 - i * .07, .004, 0, -.03 - i * .012, .054 + i * .021, glass));
    }
    g.add(box(b * .5, .07, .045, 0, -.24, .12, paint('#c8372d', .5)));
    return g;
  }
  g.add(slab(outline(1), .012, paint('#8e2f27', .7), -.012), slab(outline(1), .04, paint('#20262c', .6)));
  g.add(slab(outline(.97), .004, paint(type === 'Tanker' ? '#8a3b2e' : '#5f6d63', .8), .04));
  if (type === 'Tanker') {
    g.add(box(b * .14, .66, .008, 0, .05, .044, paint('#c9ced2', .5)));
    for (let i = 0; i < 5; i++) g.add(box(b * 1.7, .006, .006, 0, .3 - i * .13, .044, paint('#c9ced2', .5)));
  } else {
    const colors = ['#b5472f', '#2f6a8f', '#d08a2e', '#5c7f4e', '#8b929a', '#7a2f3b'];
    for (let row = 0; row < 9; row++) for (let col = 0; col < 4; col++) {
      const high = 1 + ((row * 7 + col * 5) % 3);
      for (let k = 0; k < high; k++) g.add(box(b * .42, .062, .016, (col - 1.5) * b * .45, .3 - row * .069, .044 + k * .017, paint(colors[(row * 3 + col * 5 + k * 2) % 6], .7)));
    }
  }
  g.add(box(b * 1.7, .075, .07, 0, -.385, .042, white), box(b * 1.95, .03, .014, 0, -.36, .112, white), box(b * 1.96, .031, .006, 0, -.36, .117, glass));
  g.add(box(b * .5, .035, .05, 0, -.44, .06, paint('#c8372d', .5)));
  return g;
}
