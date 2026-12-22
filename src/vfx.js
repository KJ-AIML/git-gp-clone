import * as THREE from 'three';

// Soft radial puff texture for tire smoke & exhaust pops
function createSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(246, 248, 244, 0.85)');
  g.addColorStop(0.45, 'rgba(232, 236, 234, 0.45)');
  g.addColorStop(1, 'rgba(220, 226, 224, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Soft longitudinal fade texture for curved world-space aero vortex ribbons
function createRibbonTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  // Soft across width (X) and smooth fade head -> tail (Y: 0=tip -> 256=tail)
  for (let y = 0; y < 256; y++) {
    const v = y / 255; // 0 = wingtip, 1 = tail end
    const alphaY = Math.sin(Math.min(1, v * 5) * Math.PI * 0.5) * Math.pow(1 - v, 1.45);
    const g = ctx.createLinearGradient(0, y, 64, y);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, `rgba(255,255,255,${alphaY.toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 64, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class WorldSpaceRibbon {
  constructor(parent, segments = 26, tex = null) {
    this.segments = segments;
    this.points = [];
    for (let i = 0; i < segments; i++) {
      this.points.push({ pos: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), valid: false });
    }

    const vertCount = segments * 2;
    this.positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let i = 0; i < segments; i++) {
      const v = i / (segments - 1);
      uvs[i * 4] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;
      if (i > 0) {
        const a = (i - 1) * 2;
        const b = a + 1;
        const c = i * 2;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geo.setIndex(indices);

    this.mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    this._side = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._toCam = new THREE.Vector3();
  }

  reset() {
    for (const p of this.points) p.valid = false;
    this.mat.opacity = 0;
    this.mesh.visible = false;
  }

  pushAndBuild(worldPos, worldUp, windDriftVec, dt, camera, opacity, baseWidth, colorHex) {
    // Shift history backward so index 0 is newest wingtip position in world space!
    for (let i = this.segments - 1; i > 0; i--) {
      const prev = this.points[i - 1];
      const cur = this.points[i];
      cur.valid = prev.valid;
      if (prev.valid) {
        cur.pos.copy(prev.pos).addScaledVector(windDriftVec, dt);
        cur.up.copy(prev.up);
      }
    }
    this.points[0].pos.copy(worldPos);
    this.points[0].up.copy(worldUp);
    this.points[0].valid = true;

    if (opacity <= 0.01) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mat.opacity = opacity;
    this.mat.color.setHex(colorHex);

    // Fill invalid tail points with last valid position so ribbon grows smoothly without jumping to origin
    let lastValid = this.points[0];
    for (let i = 0; i < this.segments; i++) {
      if (this.points[i].valid) lastValid = this.points[i];
      else {
        this.points[i].pos.copy(lastValid.pos);
        this.points[i].up.copy(lastValid.up);
      }
    }

    // Build camera-facing curved ribbon strip along world-space path
    for (let i = 0; i < this.segments; i++) {
      const cur = this.points[i].pos;
      const nxt = this.points[Math.min(this.segments - 1, i + 1)].pos;
      const prv = this.points[Math.max(0, i - 1)].pos;
      this._dir.subVectors(prv, nxt);
      if (this._dir.lengthSq() < 1e-6) this._dir.set(1, 0, 0);
      else this._dir.normalize();

      this._toCam.subVectors(camera.position, cur).normalize();
      this._side.crossVectors(this._dir, this._toCam);
      if (this._side.lengthSq() < 1e-6) this._side.set(0, 1, 0);
      else this._side.normalize();

      const frac = i / (this.segments - 1);
      // Wingtip vortex expands slightly as it dissipates behind the car
      const halfW = baseWidth * (0.45 + frac * 1.45);
      const vi = i * 6;
      this.positions[vi]     = cur.x - this._side.x * halfW;
      this.positions[vi + 1] = cur.y - this._side.y * halfW;
      this.positions[vi + 2] = cur.z - this._side.z * halfW;
      this.positions[vi + 3] = cur.x + this._side.x * halfW;
      this.positions[vi + 4] = cur.y + this._side.y * halfW;
      this.positions[vi + 5] = cur.z + this._side.z * halfW;
    }

    this.geo.attributes.position.needsUpdate = true;
  }
}

export class RacingVFX {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);

    // 1. Pooled Volumetric Tire Smoke & Drift Plumes (120 soft sprites)
    const smokeTex = createSmokeTexture();
    this.smokePool = [];
    this.smokeIdx = 0;
    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 110; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: smokeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(smokeGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.smokePool.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 99,
        life: 0.7,
        size0: 0.5,
        size1: 2.2,
        opacity0: 0.5,
      });
    }

    // 2. Guardrail Contact Sparks & Shift Backfire Sparks (80 additive streaks)
    this.sparkPool = [];
    this.sparkIdx = 0;
    const sparkGeo = new THREE.BoxGeometry(0.48, 0.045, 0.045);
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffc847,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.sparkPool.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 99,
        life: 0.35,
      });
    }

    // 3. Persistent Asphalt Rubber Skid Marks (ring-buffer quads hugging track surface!)
    this.skidCount = 260;
    this.skidHead = 0;
    const skidGeo = new THREE.PlaneGeometry(1.15, 0.34);
    skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0e10,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, this.skidMat, this.skidCount);
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidMesh.setMatrixAt(i, zeroMat);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.skidMesh);

    // 4. True Curved World-Space Rear Wingtip Aero Vortex Ribbons (bend naturally with steering, drift & crosswind!)
    const ribbonTex = createRibbonTexture();
    this.wingTrails = [
      new WorldSpaceRibbon(this.root, 26, ribbonTex),
      new WorldSpaceRibbon(this.root, 26, ribbonTex),
    ];
    this._windDrift = new THREE.Vector3();

    this._dummy = new THREE.Object3D();
    this._tmpPos = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._smokeTimer = 0;
    this._skidTimer = 0;
    this._sparkTimer = 0;
  }

  resetSkids() {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidMesh.setMatrixAt(i, zeroMat);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.wingTrails) r.reset();
  }

  emitSmoke(pos, vel, size0 = 0.48, size1 = 2.1, life = 0.68, opacity = 0.48, tint = 0xf4f6f2) {
    const p = this.smokePool[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
    p.mesh.position.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.size0 = size0;
    p.size1 = size1;
    p.opacity0 = opacity;
    p.mat.color.setHex(tint);
    p.mesh.visible = true;
  }

  emitSpark(pos, vel, color = 0xffc847, life = 0.34) {
    const p = this.sparkPool[this.sparkIdx];
    this.sparkIdx = (this.sparkIdx + 1) % this.sparkPool.length;
    p.mesh.position.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.mat.color.setHex(color);
    p.mat.opacity = 1.0;
    p.mesh.visible = true;
  }

  stampSkid(pos, quat, lengthScale = 1.0) {
    this._dummy.position.copy(pos);
    this._dummy.quaternion.copy(quat);
    this._dummy.scale.set(lengthScale, 1, 1);
    this._dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidHead, this._dummy.matrix);
    this.skidHead = (this.skidHead + 1) % this.skidCount;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  emitShiftPop(carRoot, isBoost = false) {
    this._tmpFwd.set(1, 0, 0).applyQuaternion(carRoot.quaternion);
    this._tmpUp.set(0, 1, 0).applyQuaternion(carRoot.quaternion);
    this._tmpRight.set(0, 0, 1).applyQuaternion(carRoot.quaternion);
    const exhaustPos = carRoot.position
      .clone()
      .addScaledVector(this._tmpFwd, -2.42)
      .addScaledVector(this._tmpUp, 0.48);

    const count = isBoost ? 10 : 4;
    for (let i = 0; i < count; i++) {
      const spread = new THREE.Vector3(
        (Math.random() - 0.5) * 3.5,
        (Math.random() - 0.2) * 2.5,
        (Math.random() - 0.5) * 3.5
      );
      const v = this._tmpFwd.clone().multiplyScalar(-16 - Math.random() * 14).add(spread);
      this.emitSpark(exhaustPos, v, isBoost ? 0xd2ff47 : 0xff7a24, isBoost ? 0.32 : 0.18);
    }
  }

  update(dt, camera, carRoot, state, active, sample = null) {
    if (active && carRoot && state) {
      this._tmpFwd.set(1, 0, 0).applyQuaternion(carRoot.quaternion);
      this._tmpUp.set(0, 1, 0).applyQuaternion(carRoot.quaternion);
      this._tmpRight.set(0, 0, 1).applyQuaternion(carRoot.quaternion);

      // Update Curved World-Space Rear Wingtip Aero Vortex Ribbons!
      // They trace the exact curved 3D path of both rear wingtips AND drift with the coastal crosswind!
      const speed = Math.abs(state.speed);
      const trailOp = Math.min(
        0.72,
        Math.max(0, (speed - 36) / 36) * 0.42 +
          (state.boost > 0 ? 0.34 : 0) +
          (Math.abs(state.latG || 0) > 1.0 ? 0.16 : 0)
      );
      const trailColor = state.boost > 0 ? 0xd9ff70 : state.portalGlow > 0.2 ? 0x6bff9c : 0xf4f9ff;
      const baseW = state.boost > 0 ? 0.085 : 0.058;

      this._windDrift.set(0, 0.32, 0); // Slight buoyant wake rise
      if (sample && state.crosswind) {
        this._windDrift.addScaledVector(sample.right, state.crosswind * 0.22);
      }

      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1;
        this._tmpPos
          .copy(carRoot.position)
          .addScaledVector(this._tmpFwd, -2.32)
          .addScaledVector(this._tmpUp, 1.03)
          .addScaledVector(this._tmpRight, side * 0.71);
        this.wingTrails[i].pushAndBuild(
          this._tmpPos,
          this._tmpUp,
          this._windDrift,
          dt,
          camera,
          trailOp,
          baseW,
          trailColor
        );
      }

      const driftingHard = state.drifting && speed > 22;
      const brakingHard = state.accel < -16 && speed > 18;
      const slipping = Math.abs(state.slip) > 0.08 && speed > 26;

      // Rear wheel tire smoke & drift plumes
      if (driftingHard || brakingHard || slipping) {
        this._smokeTimer += dt;
        const rate = driftingHard ? 0.022 : 0.042;
        if (this._smokeTimer >= rate) {
          this._smokeTimer = 0;
          const tint = state.charge >= 0.42 && driftingHard ? 0xe7ff99 : 0xf4f6f2;
          for (const side of [-1, 1]) {
            this._tmpPos
              .copy(carRoot.position)
              .addScaledVector(this._tmpFwd, -1.68)
              .addScaledVector(this._tmpRight, side * 0.94)
              .addScaledVector(this._tmpUp, 0.14);
            const vel = this._tmpFwd
              .clone()
              .multiplyScalar(-speed * 0.14)
              .addScaledVector(this._tmpRight, -Math.sign(state.slip || side) * (1.8 + Math.random() * 1.4))
              .addScaledVector(this._tmpUp, 1.3 + Math.random() * 1.1);
            this.emitSmoke(
              this._tmpPos,
              vel,
              0.42,
              driftingHard ? 2.45 : 1.7,
              driftingHard ? 0.72 : 0.5,
              driftingHard ? 0.52 : 0.34,
              tint
            );
          }
        }

        // Asphalt rubber skid marks under both rear tires
        this._skidTimer += dt;
        if (this._skidTimer >= 0.018) {
          this._skidTimer = 0;
          const lenScale = Math.max(0.8, Math.min(2.2, speed * 0.03));
          for (const side of [-1, 1]) {
            this._tmpPos
              .copy(carRoot.position)
              .addScaledVector(this._tmpFwd, -1.62)
              .addScaledVector(this._tmpRight, side * 0.94)
              .addScaledVector(this._tmpUp, 0.042);
            this.stampSkid(this._tmpPos, carRoot.quaternion, lenScale);
          }
        }
      }

      // Guardrail scraping sparks
      if (state.hit > 0.1 && speed > 10) {
        this._sparkTimer += dt;
        if (this._sparkTimer >= 0.022) {
          this._sparkTimer = 0;
          const wallSide = Math.sign(state.lat || 1);
          this._tmpPos
            .copy(carRoot.position)
            .addScaledVector(this._tmpRight, wallSide * 0.95)
            .addScaledVector(this._tmpUp, 0.42)
            .addScaledVector(this._tmpFwd, (Math.random() - 0.5) * 1.6);
          for (let k = 0; k < 3; k++) {
            const vel = this._tmpFwd
              .clone()
              .multiplyScalar(-speed * 0.35 - Math.random() * 10)
              .addScaledVector(this._tmpRight, -wallSide * (2.5 + Math.random() * 5.0))
              .addScaledVector(this._tmpUp, 2.5 + Math.random() * 4.5);
            this.emitSpark(this._tmpPos, vel, k === 0 ? 0xfff0a6 : 0xff7b29, 0.28 + Math.random() * 0.16);
          }
        }
      }

      // Turbo boost lime-orange exhaust sparks
      if (state.boost > 0.05 && Math.random() < 0.45) {
        this._tmpPos
          .copy(carRoot.position)
          .addScaledVector(this._tmpFwd, -2.44)
          .addScaledVector(this._tmpUp, 0.48);
        const vel = this._tmpFwd
          .clone()
          .multiplyScalar(-22 - Math.random() * 12)
          .addScaledVector(this._tmpRight, (Math.random() - 0.5) * 2.4)
          .addScaledVector(this._tmpUp, (Math.random() - 0.3) * 1.8);
        this.emitSpark(this._tmpPos, vel, 0xd2ff47, 0.16);
      }
    }

    // Integrate smoke particles (always face camera!)
    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        continue;
      }
      const f = p.age / p.life;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-dt * 2.2));
      const sz = p.size0 + (p.size1 - p.size0) * Math.pow(f, 0.7);
      p.mesh.scale.setScalar(sz);
      p.mesh.quaternion.copy(camera.quaternion);
      p.mat.opacity = p.opacity0 * (1 - f) * (1 - f * 0.4);
    }

    // Integrate sparks with gravity & velocity alignment
    for (let i = 0; i < this.sparkPool.length; i++) {
      const p = this.sparkPool[i];
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        continue;
      }
      const f = p.age / p.life;
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.lookAt(
        p.mesh.position.x + p.vel.x,
        p.mesh.position.y + p.vel.y,
        p.mesh.position.z + p.vel.z
      );
      p.mesh.rotateY(Math.PI / 2);
      p.mat.opacity = 1 - f;
    }
  }
}
