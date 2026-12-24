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

    const pxPerDeg = 11;
    for (const m of this.marks) {
      m.ox += da * pxPerDeg;
      m.oy -= dt * dir * pxPerDeg;
    }
  }

  triggerFire(weapon) {
    this.recoil = Math.min(1.3, this.recoil + weapon.recoil / 34);
    this.flash = 1.0;
    this.casings.push({
      x: 0.72,
      y: 0.66,
      vx: 0.14 + Math.random() * 0.12,
      vy: -0.28 - Math.random() * 0.1,
      rot: Math.random() * 6,
      vr: 10 + Math.random() * 8,
      life: 0.65
    });
  }

  triggerSwitch() { this.switchAnim = 1.0; }

  addMark(nx, ny, label, color = '#ffda6b', isHead = false) {
    this.marks.push({
      nx, ny, ox: 0, oy: 0, label, color, isHead,
      life: 1.05, maxLife: 1.05
    });
  }

  render(ctx, w, h, dt, { weapon, reloadFrac, scoped, showWeapon, boxes = [] }) {
    ctx.clearRect(0, 0, w, h);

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

    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.life -= dt;
      if (m.life <= 0) { this.marks.splice(i, 1); continue; }
      const alpha = Math.min(1, m.life / 0.45);
      const x = m.nx * w + m.ox;
      const y = m.ny * h + m.oy;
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

    if (!showWeapon || scoped) return;

    const reloadTilt = reloadFrac > 0 ? Math.sin(reloadFrac * Math.PI) : 0;
    const dropY = this.switchAnim * h * 0.35 + reloadTilt * h * 0.14;
    const kickX = this.recoil * 16;
    const kickY = this.recoil * 20;

    ctx.save();
    ctx.translate(w * 0.72 + this.swayX + kickX, h * 1.03 + this.swayY + kickY + dropY);
    ctx.rotate(-0.18 - this.recoil * 0.08 - reloadTilt * 0.32);

    const scale = Math.min(w / 820, h / 390) * 1.15;
    ctx.scale(scale, scale);

    if (this.flash > 0.1) {
      ctx.save();
      const fx = weapon.id === 'sniper' ? -24 : -18;
      const fy = weapon.id === 'sniper' ? -245 : -205;
      ctx.translate(fx, fy);
      ctx.fillStyle = `rgba(255, 224, 120, ${this.flash})`;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? 44 * this.flash : 14 * this.flash;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = weapon.color;
    ctx.strokeStyle = '#0e141b';
    ctx.lineWidth = 3;
    if (weapon.id === 'pistol') {
      ctx.fillRect(-30, -195, 34, 118);
      ctx.strokeRect(-30, -195, 34, 118);
      ctx.fillStyle = '#252d36';
      ctx.fillRect(-26, -190, 26, 70);
    } else if (weapon.id === 'smg') {
      ctx.fillRect(-28, -210, 38, 155);
      ctx.strokeRect(-28, -210, 38, 155);
      ctx.fillStyle = '#1f262e';
      ctx.fillRect(-32, -165, 46, 36);
      ctx.fillRect(-16, -240, 14, 34);
    } else if (weapon.id === 'shotgun') {
      ctx.fillRect(-30, -230, 42, 180);
      ctx.strokeRect(-30, -230, 42, 180);
      ctx.fillStyle = '#4a382b';
      ctx.fillRect(-35, -180, 52, 52);
    } else {
      ctx.fillRect(-24, -270, 30, 210);
      ctx.strokeRect(-24, -270, 30, 210);
      ctx.fillStyle = '#182026';
      ctx.fillRect(-28, -195, 38, 56);
      ctx.strokeRect(-28, -195, 38, 56);
    }

    const magDrop = reloadFrac > 0.15 && reloadFrac < 0.85 ? Math.sin(((reloadFrac - 0.15) / 0.7) * Math.PI) * 55 : 0;
    ctx.fillStyle = '#1c222a';
    ctx.fillRect(-20, -90 + magDrop, 22, 46);

    ctx.fillStyle = '#1d2229';
    ctx.beginPath();
    ctx.roundRect(-34, -84, 70, 96, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#232a32';
    ctx.beginPath();
    ctx.roundRect(-122, -135 + magDrop * 0.4, 92, 44, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#191f25';
    ctx.beginPath();
    ctx.roundRect(-145, -108 + magDrop * 0.4, 48, 120, 14);
    ctx.fill();

    ctx.restore();
  }
}
