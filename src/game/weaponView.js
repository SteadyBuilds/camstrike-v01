export class WeaponRenderer {
  constructor() {
    this.recoil = 0;
    this.flash = 0;
    this.switchAnim = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.prevAlpha = null;
    this.prevTilt = null;
    this.marks = [];
    this.impacts = [];
    this.sparks = [];
    this.puffs = [];
    this.casings = [];
  }

  updateGyro(alpha, beta, gamma, angle = 0) {
    if (alpha == null) return;
    const tilt = Math.abs(angle) === 90 ? gamma : beta;
    if (tilt == null) return;

    if (this.prevAlpha == null) {
      this.prevAlpha = alpha;
      this.prevTilt = tilt;
      return;
    }

    let da = alpha - this.prevAlpha;
    if (da > 180) da -= 360;
    if (da < -180) da += 360;
    const dt = Math.max(-25, Math.min(25, tilt - this.prevTilt));
    const dir = angle === 270 || angle === -90 ? -1 : 1;

    this.prevAlpha = alpha;
    this.prevTilt = tilt;

    this.swayX = Math.max(-28, Math.min(28, this.swayX - da * 2.2));
    this.swayY = Math.max(-18, Math.min(18, this.swayY + dt * dir * 1.8));

    const dx = da * 11;
    const dy = -dt * dir * 11;
    for (const list of [this.marks, this.impacts, this.sparks, this.puffs]) {
      for (const item of list) {
        item.ux += dx;
        item.uy += dy;
      }
    }
  }

  triggerFire(weapon) {
    this.recoil = Math.min(1.3, this.recoil + weapon.recoil / 34);
    this.flash = 1.0;
    if (!weapon.use3d) {
      this.casings.push({
        x: 0.72, y: 0.66,
        vx: 0.14 + Math.random() * 0.12,
        vy: -0.28 - Math.random() * 0.1,
        rot: Math.random() * 6, vr: 10 + Math.random() * 8,
        life: 0.65
      });
    }
  }

  triggerSwitch() { this.switchAnim = 1.0; }

  addImpact(nx, ny, w = window.innerWidth, h = window.innerHeight, zoom = 1) {
    const z = Math.max(1, zoom);
    const ux = ((nx - 0.5) * w) / z;
    const uy = ((ny - 0.5) * h) / z;

    this.impacts.push({
      ux, uy, baseZoom: z,
      size: 3.4 + Math.random() * 1.8,
      rot: Math.random() * Math.PI * 2,
      life: 4.5, maxLife: 4.5
    });
    if (this.impacts.length > 24) this.impacts.shift();

    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 75 + Math.random() * 145;
      this.sparks.push({
        ux, uy, baseZoom: z,
        vx: (Math.cos(a) * spd) / z,
        vy: (Math.sin(a) * spd - 45) / z,
        grav: 420 / z,
        life: 0.14 + Math.random() * 0.14,
        maxLife: 0.28,
        color: Math.random() < 0.45 ? '#fff3b8' : '#ff9b3d'
      });
    }
    if (this.sparks.length > 90) this.sparks.splice(0, this.sparks.length - 90);

    for (let i = 0; i < 2; i++) {
      this.puffs.push({
        ux, uy, baseZoom: z,
        vx: ((Math.random() - 0.5) * 28) / z,
        vy: (-16 - Math.random() * 24) / z,
        r: 5 + Math.random() * 4,
        life: 0.30 + Math.random() * 0.16,
        maxLife: 0.46
      });
    }
    if (this.puffs.length > 36) this.puffs.splice(0, this.puffs.length - 36);
  }

  addMark(nx, ny, label, color = '#ffda6b', isHead = false, w = window.innerWidth, h = window.innerHeight, zoom = 1) {
    const z = Math.max(1, zoom);
    this.marks.push({
      ux: ((nx - 0.5) * w) / z,
      uy: ((ny - 0.5) * h) / z,
      baseZoom: z, label, color, isHead,
      life: 1.05, maxLife: 1.05
    });
  }

  renderWorld(ctx, w, h, dt, { showWeapon, boxes = [], zoom = 1, shiftX = 0, shiftY = 0, kickZoom = 1 }) {
    ctx.clearRect(0, 0, w, h);
    const z = Math.max(1, zoom);
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.save();
    ctx.translate(cx + shiftX, cy + shiftY);
    ctx.scale(kickZoom, kickZoom);
    ctx.translate(-cx, -cy);

    if (showWeapon && boxes.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 242, 166, 0.35)';
      ctx.lineWidth = 1.5;
      for (const b of boxes) {
        const bx = b.nx * w, by = b.ny * h, bw = b.nw * w, bh = b.nh * h;
        const c = Math.min(14, bw * 0.2, bh * 0.2);
        ctx.beginPath();
        ctx.moveTo(bx, by + c); ctx.lineTo(bx, by); ctx.lineTo(bx + c, by);
        ctx.moveTo(bx + bw - c, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + c);
        ctx.moveTo(bx, by + bh - c); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + c, by + bh);
        ctx.moveTo(bx + bw - c, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - c);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const p = this.impacts[i];
      p.life -= dt;
      if (p.life <= 0) { this.impacts.splice(i, 1); continue; }
      const alpha = Math.min(1, p.life / 1.2);
      const s = Math.max(0.45, Math.min(4.0, z / p.baseZoom));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx + p.ux * z, cy + p.uy * z);
      ctx.scale(s, s);
      ctx.rotate(p.rot);
      ctx.strokeStyle = 'rgba(220, 224, 232, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.size + 1.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + 0.35;
        ctx.moveTo(Math.cos(a) * p.size, Math.sin(a) * p.size);
        ctx.lineTo(Math.cos(a) * (p.size + 4.2), Math.sin(a) * (p.size + 4.2));
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.92)';
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const d = this.puffs[i];
      d.life -= dt;
      if (d.life <= 0) { this.puffs.splice(i, 1); continue; }
      d.ux += d.vx * dt;
      d.uy += d.vy * dt;
      const frac = 1 - d.life / d.maxLife;
      const s = Math.max(0.45, Math.min(4.0, z / d.baseZoom));
      ctx.save();
      ctx.globalAlpha = (1 - frac) * 0.45;
      ctx.fillStyle = '#d4d8dc';
      ctx.beginPath();
      ctx.arc(cx + d.ux * z, cy + d.uy * z, (d.r + frac * 11) * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
      s.vy += s.grav * dt;
      s.ux += s.vx * dt;
      s.uy += s.vy * dt;
      const scale = Math.max(0.45, Math.min(2.5, z / s.baseZoom));
      ctx.save();
      ctx.globalAlpha = Math.min(1, s.life / 0.12);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(1, 2 * scale);
      ctx.beginPath();
      ctx.moveTo(cx + s.ux * z, cy + s.uy * z);
      ctx.lineTo(cx + (s.ux - s.vx * 0.025) * z, cy + (s.uy - s.vy * 0.025) * z);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  renderOverlay(ctx, w, h, dt, { weapon, reloadFrac, scoped, showWeapon, zoom = 1, shiftX = 0, shiftY = 0, kickZoom = 1 }) {
    ctx.clearRect(0, 0, w, h);
    const z = Math.max(1, zoom);
    const cx = w * 0.5;
    const cy = h * 0.5;

    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.life -= dt;
      if (m.life <= 0) { this.marks.splice(i, 1); continue; }
      const alpha = Math.min(1, m.life / 0.45);
      const x = cx + shiftX + m.ux * z * kickZoom;
      const y = cy + shiftY + m.uy * z * kickZoom;
      const rise = (1 - m.life / m.maxLife) * 26;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, m.isHead ? 10 : 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = m.isHead ? '900 16px system-ui' : '800 14px system-ui';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(m.label, x, y - 14 - rise);
      ctx.fillStyle = m.color;
      ctx.fillText(m.label, x, y - 14 - rise);
      ctx.restore();
    }

    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.life -= dt;
      if (c.life <= 0) { this.casings.splice(i, 1); continue; }
      c.vy += 0.95 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt;
      ctx.save();
      ctx.translate(c.x * w, c.y * h);
      ctx.rotate(c.rot);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-5, -2, 10, 4);
      ctx.restore();
    }

    this.recoil = Math.max(0, this.recoil - dt * 6.5);
    this.flash = Math.max(0, this.flash - dt * 20);
    this.switchAnim = Math.max(0, this.switchAnim - dt * 4.5);
    this.swayX *= Math.pow(0.08, dt);
    this.swayY *= Math.pow(0.08, dt);

    if (!showWeapon || scoped || weapon.use3d) return;

    const reloadTilt = reloadFrac > 0 ? Math.sin(reloadFrac * Math.PI) : 0;
    const dropY = this.switchAnim * h * 0.35 + reloadTilt * h * 0.14;
    const kickX = this.recoil * 16;
    const kickY = this.recoil * 20;

    ctx.save();
    ctx.translate(w * 0.72 + this.swayX + kickX, h * 1.03 + this.swayY + kickY + dropY);
    ctx.rotate(-0.18 - this.recoil * 0.08 - reloadTilt * 0.32);

    const scale = Math.min(w / 820, h / 390) * 1.05;
    ctx.scale(scale, scale);

    if (this.flash > 0.1) {
      ctx.save();
      ctx.translate(-18, -210);
      ctx.fillStyle = `rgba(255, 224, 120, ${this.flash})`;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? 40 * this.flash : 13 * this.flash;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = weapon.color;
    ctx.strokeStyle = '#0e141b';
    ctx.lineWidth = 3;
    ctx.fillRect(-28, -200, 32, 130);
    ctx.strokeRect(-28, -200, 32, 130);
    ctx.fillStyle = '#1d2229';
    ctx.beginPath();
    ctx.roundRect(-34, -84, 70, 96, 18);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
