/* STARDRIFT 2.0 — procedural boss encounters and local projectile combat. */
(function (global) {
  'use strict';

  function create(options) {
    const settings = options || {};
    const THREE = settings.THREE || global.THREE;
    const scene = settings.scene;
    if (!THREE || !scene) throw new Error('BossSystem requires THREE and scene');

    const group = new THREE.Group();
    const shellMaterial = new THREE.MeshStandardMaterial({ color: 0x62CFFF, metalness: 0.78, roughness: 0.28, emissive: 0x123044, emissiveIntensity: 0.65, flatShading: true });
    const wingMaterial = new THREE.MeshStandardMaterial({ color: 0x263746, metalness: 0.85, roughness: 0.32, emissive: 0x07131D, emissiveIntensity: 0.25 });
    const coreMaterial = new THREE.MeshBasicMaterial({ color: 0xBDEEFF, toneMapped: false });
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x62CFFF, transparent: true, opacity: 0.72, toneMapped: false });
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(3.5, 1), shellMaterial);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.9, 2), coreMaterial);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.72, 2.1), wingMaterial);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.22, 10, 48), ringMaterial);
    ring.rotation.x = Math.PI / 2.8;
    const turretGeometry = new THREE.CylinderGeometry(0.58, 0.9, 2.9, 8);
    turretGeometry.rotateX(Math.PI / 2);
    const turrets = [-1, 1].map(side => {
      const turret = new THREE.Mesh(turretGeometry, shellMaterial);
      turret.position.set(side * 5.1, -0.2, 0.4);
      return turret;
    });
    const finGeometry = new THREE.ConeGeometry(0.75, 2.5, 7);
    const fins = [-1, 1].map(side => {
      const fin = new THREE.Mesh(finGeometry, wingMaterial);
      fin.position.set(side * 4.2, 1.0, 1.4);
      fin.rotation.z = side * -0.72;
      return fin;
    });
    group.add(body, core, wing, ring, ...turrets, ...fins);
    group.visible = false;
    scene.add(group);

    const projectileGeometry = new THREE.OctahedronGeometry(0.48, 1);
    const projectileMaterials = [
      new THREE.MeshBasicMaterial({ color: 0xFF8A7A, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: 0xD4A2FF, toneMapped: false })
    ];
    const projectiles = [];
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(projectileGeometry, projectileMaterials[i % 2]);
      mesh.visible = false;
      mesh.layers.enable(1);
      scene.add(mesh);
      projectiles.push({ mesh, active: false, vx: 0, vy: 0, vz: 0, px: 0, py: 0, pz: 0, life: 0 });
    }

    let active = false;
    let stage = null;
    let stageIndex = -1;
    let hp = 0;
    let maxHp = 0;
    let age = 0;
    let attackTimer = 0;
    let hitFlash = 0;
    let defeated = false;

    function deactivateProjectiles() {
      for (const projectile of projectiles) {
        projectile.active = false;
        projectile.mesh.visible = false;
      }
    }

    function start(world, index) {
      if (!world || active) return false;
      stage = world;
      stageIndex = Math.max(0, Math.min(4, Math.floor(Number(index) || 0)));
      maxHp = hp = 22 + stageIndex * 8;
      age = 0;
      attackTimer = 1.6;
      hitFlash = 0;
      defeated = false;
      active = true;
      group.position.set(0, 1.2, -150);
      group.rotation.set(0, 0, 0);
      group.scale.setScalar(1 + stageIndex * 0.045);
      group.visible = true;
      shellMaterial.color.setHex(world.bossColor || 0x62CFFF);
      shellMaterial.emissive.setHex(world.bossColor || 0x123044);
      coreMaterial.color.setHex(world.bossColor || 0xBDEEFF);
      ringMaterial.color.setHex(world.bossColor || 0x62CFFF);
      wingMaterial.color.setHex(world.rocks ? world.rocks[0] : 0x263746);
      deactivateProjectiles();
      return true;
    }

    function spawnProjectile(shipX, shipY, spread) {
      const projectile = projectiles.find(item => !item.active);
      if (!projectile) return false;
      const side = spread < 0 ? -1 : spread > 0 ? 1 : (Math.random() < 0.5 ? -1 : 1);
      const startX = group.position.x + side * 3.8;
      const startY = group.position.y - 0.5;
      const startZ = group.position.z + 2;
      let dx = shipX - startX + spread * 6;
      let dy = shipY - startY;
      let dz = -4.2 - startZ;
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const speed = 48 + stageIndex * 2.2;
      projectile.vx = dx / length * speed;
      projectile.vy = dy / length * speed;
      projectile.vz = dz / length * speed;
      projectile.mesh.position.set(startX, startY, startZ);
      projectile.mesh.scale.setScalar(1 + stageIndex * 0.04);
      projectile.active = true;
      projectile.life = 2.8;
      projectile.mesh.visible = true;
      return true;
    }

    function segmentDistanceSquared(ax, ay, az, bx, by, bz, px, py, pz) {
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const lengthSq = dx * dx + dy * dy + dz * dz;
      const t = lengthSq > 1e-8 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / lengthSq)) : 0;
      const x = ax + dx * t - px, y = ay + dy * t - py, z = az + dz * t - pz;
      return x * x + y * y + z * z;
    }

    function update(delta, time, shipX, shipY, cameraZ) {
      const dt = Math.max(0, Math.min(0.05, Number(delta) || 0));
      if (!active) return { playerHits: 0, active: false };
      age += dt;
      const pos = group.position;
      if (pos.z < -42) pos.z = Math.min(-42, pos.z + 22 * dt);
      pos.x = Math.sin(age * 0.72) * (2.5 + stageIndex * 0.18);
      pos.y = 1.0 + Math.sin(age * 1.18) * 1.25;
      group.rotation.y = Math.sin(age * 0.85) * 0.16;
      group.rotation.z = Math.sin(age * 1.15) * 0.08;
      ring.rotation.z += dt * (0.55 + stageIndex * 0.08);
      body.rotation.y -= dt * 0.24;
      core.rotation.x += dt * 0.8;
      if (hitFlash > 0) {
        hitFlash = Math.max(0, hitFlash - dt);
        shellMaterial.emissiveIntensity = hitFlash > 0 ? 1.8 : 0.65;
      }

      attackTimer -= dt;
      if (attackTimer <= 0) {
        if (stageIndex >= 2 && age > 8) {
          spawnProjectile(shipX, shipY, -0.22);
          spawnProjectile(shipX, shipY, 0.22);
        } else {
          spawnProjectile(shipX, shipY, 0);
        }
        attackTimer = Math.max(0.95, (1.85 - stageIndex * 0.11) / (stage && stage.attackRate || 1));
      }

      let playerHits = 0;
      for (const projectile of projectiles) {
        if (!projectile.active) continue;
        const mesh = projectile.mesh;
        projectile.px = mesh.position.x;
        projectile.py = mesh.position.y;
        projectile.pz = mesh.position.z;
        mesh.position.x += projectile.vx * dt;
        mesh.position.y += projectile.vy * dt;
        mesh.position.z += projectile.vz * dt;
        mesh.rotation.x += dt * 3.4;
        mesh.rotation.y += dt * 4.2;
        projectile.life -= dt;
        if (projectile.life <= 0 || mesh.position.z > (Number(cameraZ) || 8) + 5) {
          projectile.active = false;
          mesh.visible = false;
          continue;
        }
        const hitDist = segmentDistanceSquared(
          projectile.px, projectile.py, projectile.pz,
          mesh.position.x, mesh.position.y, mesh.position.z,
          shipX, shipY, -0.4
        );
        if (hitDist < 2.25 * 2.25) {
          projectile.active = false;
          mesh.visible = false;
          playerHits++;
        }
      }
      return { playerHits, active: true, status: getStatus() };
    }

    function hitTest(from, to, damage) {
      if (!active || defeated) return { hit: false, defeated: false };
      const p = group.position;
      const distanceSq = segmentDistanceSquared(from.x, from.y, from.z, to.x, to.y, to.z, p.x, p.y, p.z);
      if (distanceSq > 7.4 * 7.4) return { hit: false, defeated: false };
      const hitPower = Number.isFinite(Number(damage)) ? Math.max(0.5, Math.min(2, Number(damage))) : 1;
      hp = Math.max(0, hp - hitPower);
      hitFlash = 0.12;
      shellMaterial.emissiveIntensity = 1.8;
      const isDefeated = hp <= 0;
      if (isDefeated) {
        defeated = true;
        active = false;
        group.visible = false;
        deactivateProjectiles();
      }
      return {
        hit: true,
        defeated: isDefeated,
        hp,
        maxHp,
        x: p.x,
        y: p.y,
        z: p.z,
        stageIndex,
        world: stage
      };
    }

    function getStatus() {
      return {
        active,
        hp,
        maxHp,
        ratio: maxHp > 0 ? hp / maxHp : 0,
        stageIndex,
        name: stage ? stage.bossName : '',
        title: stage ? stage.bossTitle : '',
        color: stage ? stage.bossColor : 0x62CFFF,
        defeated
      };
    }

    function reset() {
      active = false;
      defeated = false;
      stage = null;
      stageIndex = -1;
      hp = maxHp = age = attackTimer = hitFlash = 0;
      group.visible = false;
      deactivateProjectiles();
      shellMaterial.emissiveIntensity = 0.65;
    }

    reset();
    return Object.freeze({ start, update, hitTest, getStatus, reset, isActive: () => active });
  }

  global.STARDRIFT = global.STARDRIFT || {};
  global.STARDRIFT.BossSystem = Object.freeze({ create });
})(window);
