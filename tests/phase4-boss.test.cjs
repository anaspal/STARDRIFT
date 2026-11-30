 'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
class Vec3 {
  constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}
  setScalar(v){this.x=this.y=this.z=v;return this;}
}
class Node {
  constructor(){this.position=new Vec3();this.rotation=new Vec3();this.scale=new Vec3(1,1,1);this.children=[];this.visible=true;this.layers={enable(){}};}
  add(...items){this.children.push(...items);}
}
class Group extends Node {}
class Mesh extends Node { constructor(geometry,material){super();this.geometry=geometry;this.material=material;} }
class Geometry { constructor(){ } rotateX(){return this;} }
class Material { constructor(opts={}){this.color={value:opts.color,setHex(v){this.value=v;}};this.emissive={setHex(v){this.value=v;}};this.emissiveIntensity=opts.emissiveIntensity||0;} }
const THREE={Group,Mesh,MeshStandardMaterial:Material,MeshBasicMaterial:Material,
  IcosahedronGeometry:Geometry,OctahedronGeometry:Geometry,BoxGeometry:Geometry,TorusGeometry:Geometry,CylinderGeometry:Geometry,ConeGeometry:Geometry};
const scene={children:[],add(node){this.children.push(node);}};
const window={THREE};
const context=vm.createContext({window,THREE,Object,Array,Number,Math,String});
vm.runInContext(fs.readFileSync('js/systems/boss.js','utf8'),context,{filename:'boss.js'});
const boss=window.STARDRIFT.BossSystem.create({THREE,scene});
const stage={bossName:'Sentinel',bossTitle:'SENTINEL ALPHA',bossColor:0x62CFFF,rocks:[0x556677],attackRate:1};
assert.equal(boss.isActive(),false);
assert.equal(boss.start(stage,0),true);
assert.equal(boss.getStatus().maxHp,22);
assert.equal(boss.start(stage,0),false,'cannot start a second boss while one is active');
let update;
for (let i=0;i<110;i++) update=boss.update(0.05,i*0.05,0,0,8);
assert.equal(update.active,true);
const from={x:-20,y:1,z:-42}, to={x:20,y:1,z:-42};
let result;
for(let i=0;i<22;i++) result=boss.hitTest(from,to);
assert.equal(result.hit,true);
assert.equal(result.defeated,true);
assert.equal(boss.isActive(),false);
assert.equal(boss.getStatus().defeated,true);
boss.reset();
assert.equal(boss.getStatus().stageIndex,-1);
console.log('PASS: boss encounter lifecycle, health, hit detection, defeat, and reset');
