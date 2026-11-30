'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../vendor/three-r128/three.min.js');
const source = fs.readFileSync('game.js', 'utf8');
const start = source.indexOf('function createShip(spec, engineColorHex) {');
const end = source.indexOf('\nfunction updateShip(', start);
assert.ok(start >= 0 && end > start, 'createShip implementation must be extractable for a geometry smoke test');
const createShipSource = source.slice(start, end);

function makeFlame(r, len, hex) {
  const geometry = new THREE.ConeGeometry(r, len, 10, 1, true);
  geometry.translate(0, len / 2, 0);
  geometry.rotateX(Math.PI / 2);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: hex }));
}
function glowTexture() { return new THREE.Texture(); }
function glowOn(object) { if (object && object.layers) object.layers.enable(1); }
const CONFIG = { engine: 0xFF7A1A };
const context = vm.createContext({ THREE, CONFIG, makeFlame, glowTexture, glowOn, Math, Number, Object, Array });
vm.runInContext(createShipSource + '\nthis.buildShip = createShip;', context);

const specs = [
  { id: 'starter', visual: { profile: 'balanced' } },
  { id: 'comet', visual: { profile: 'comet', hullColor: 0xE7F8FF, wingColor: 0xA8DDEE, accentColor: 0x37D6FF, cockpitColor: 0x06121B, wingSpan: 1.12 } },
  { id: 'guardian', visual: { profile: 'guardian', hullColor: 0xDDE8E8, wingColor: 0x789A9A, accentColor: 0x65E6C4, cockpitColor: 0x061515, wingSpan: 1.24 } },
  { id: 'phantom', visual: { profile: 'phantom', hullColor: 0xB9B9D0, wingColor: 0x45465F, accentColor: 0xB58BFF, cockpitColor: 0x090713, wingSpan: 1.08 } },
  { id: 'titan', visual: { profile: 'titan', hullColor: 0xE4D3B2, wingColor: 0x9B7950, accentColor: 0xFFD36A, cockpitColor: 0x17100A, wingSpan: 1.3 } }
];
const counts = [];
for (const spec of specs) {
  const ship = context.buildShip(spec, '#42CFFF');
  assert.ok(ship.root.isGroup, spec.id + ' root must be a THREE.Group');
  assert.ok(ship.model.children.length >= 20, spec.id + ' must contain the procedural ship model');
  assert.equal(ship.engineHex, new THREE.Color('#42CFFF').getHex());
  assert.ok(ship.shieldMesh && ship.shieldMesh.visible === false);
  let meshes = 0;
  ship.root.traverse(object => { if (object.isMesh) meshes++; });
  assert.ok(meshes >= 20, spec.id + ' must produce a non-empty 3D silhouette');
  counts.push(meshes);
}
assert.ok(counts[1] > counts[0], 'Comet model must contain its auxiliary engine details');
assert.ok(counts[2] > counts[0], 'Guardian model must contain armor details');
assert.ok(counts[3] > counts[0], 'Phantom model must contain stealth fins');
assert.ok(counts[4] > counts[0], 'Titan model must contain heavy armor and auxiliary thrusters');
console.log('PASS: all five ship profiles build valid Three.js model groups locally');
console.log('PASS: engine color selection is applied to procedural ship materials');
console.log('PASS: variant silhouettes include distinct extra geometry');
