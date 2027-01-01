// Shows which corner of the real box to touch: a card with a picture floats above the rod tip, and a green ball stays at every corner that is done.
// The numbers go round as on a clock: 1 top left, 2 top right, 3 bottom right, 4 bottom left, as he sees the wall. js/box.js takes any other order too.
import * as THREE from 'three';

export const NAMES = ['TOP LEFT', 'TOP RIGHT', 'BOTTOM RIGHT', 'BOTTOM LEFT'];
const SPOT = [[112, 112], [528, 112], [514, 276], [126, 276]], W = 640, H = 600, WIDE = 0.24, SHOW = 7;          // places in the picture; card: pixels, m; s that the result stays

/** the box as he sees it, 640 x 320. done: how many corners are ready, next: the one to touch now (0 to 3, or -1), free: he goes his own way, so no numbers */
export function drawBox(g, { done = 0, next = -1, free = false, big = true } = {}) {
  const shape = (c, ...p) => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = c; g.fill(); }, word = (t, x, y, size, c) => { g.font = `700 ${size}px system-ui, sans-serif`; g.fillStyle = c; g.fillText(t, x, y); };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  shape('#3c4d57', [100, 30], [540, 30], [636, 312], [4, 312]);                                                     // table
  shape('#7d5f38', [172, 42], [468, 42], SPOT[1], SPOT[0]); shape('#d3a566', ...SPOT); g.lineWidth = 6; g.strokeStyle = '#fff3d6'; g.stroke();
  word('THIS WALL', 320, 176, 34, '#2a1c08'); word('the one that faces you', 320, 214, 25, '#2a1c08'); word('top of the box', 320, 76, 22, '#e6d3b3'); word('foot', 54, 196, 26, '#9fd4f2'); word('knee', 586, 196, 26, '#9fd4f2');
  SPOT.forEach(([x, y], i) => {
    const ready = !free && i < done, now = !free && i === next, r = now ? (big ? 36 : 29) : 24; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fillStyle = ready ? '#3ddc84' : now || free ? '#ffd770' : '#f2f5f7'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#10181d'; g.stroke();
    if (ready) { g.beginPath(); g.moveTo(x - 11, y); g.lineTo(x - 3, y + 9); g.lineTo(x + 12, y - 9); g.lineWidth = 7; g.stroke(); } else if (!free) word(i + 1, x, y + 2, now ? 40 : 28, '#10181d');
  });
}

export class BoxGuide {
  /** rig: the real room; tip(): the rod tip, head(): the eyes, both in the room or null */
  constructor(calib, rig, tip, head) {
    Object.assign(this, { calib, rig, tip, head, clock: 0, left: 0, key: '', going: true });
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H; this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.card = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, WIDE * H / W), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, depthTest: false })); this.card.renderOrder = 10; this.card.visible = false; rig.add(this.card);
    const green = new THREE.MeshBasicMaterial({ color: 0x3ddc84 }); this.balls = NAMES.map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.006, 16, 12), green); m.visible = false; rig.add(m); return m; });
  }

  update(dt) {
    const c = this.calib, box = c.box, on = (c.armed || c.cap?.kind) === 'box', was = this.card.visible; this.clock += dt;
    if (on) this.left = SHOW; else if (!box.result || c.armed || c.cap) this.left = 0; else this.left -= dt;              // the result stays for a moment; after "Cancelled" there is none
    this.balls.forEach((m, i) => { const p = box.pts[i]; m.visible = on && !!p; if (p) m.position.copy(p); });
    this.card.visible = on || this.left > 0; if (!this.card.visible) return;
    this.follow(dt, !was); this.draw(on);
  }

  /** the card floats 27 cm above the rod tip, or above the highest corner so far, so that it does not hide the box. It stays still until the tip is far away, and while he measures */
  follow(dt, jump) {
    const t = this.tip(), h = this.head();
    if (t && !this.calib.cap && !this.calib.box.result) {
      const away = t.clone().sub(h).setY(0), to = t.clone().setY(Math.max(t.y, ...this.calib.box.pts.map(p => p.y)) + 0.27).add(away.setLength(0.1)), d = to.distanceTo(this.card.position);
      if (jump) this.card.position.copy(to); else if (d > 0.15) this.going = true; else if (d < 0.02) this.going = false;
      if (this.going) this.card.position.lerp(to, 1 - Math.exp(-6 * dt));
    } else if (jump) this.card.position.copy(h).add(new THREE.Vector3(0, -0.3, -0.6));
    this.card.up.set(0, 1, 0).transformDirection(this.rig.matrixWorld); this.card.lookAt(this.rig.localToWorld(h));
  }

  draw(on) {
    const c = this.calib, box = c.box, r = on ? null : box.result, n = box.pts.length, free = !r && !box.follows(), big = Math.floor(this.clock * 2) % 2 === 0, key = [on, !!c.cap, n, free, box.warn, r?.title, big].join(); if (key === this.key) return; this.key = key;
    const g = this.canvas.getContext('2d'), put = (t, y, size, color) => { g.font = `700 ${size}px system-ui, sans-serif`; while (g.measureText(t).width > W - 36) g.font = `700 ${--size}px system-ui, sans-serif`; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, W / 2, y); };
    g.clearRect(0, 0, W, H); g.beginPath(); g.roundRect(3, 3, W - 6, H - 6, 28); g.fillStyle = '#16252d'; g.fill(); g.lineWidth = 6; g.strokeStyle = r ? r.color : '#ffd770'; g.stroke();
    if (r) { put(r.title, 76, 56, r.color); put(r.lines[0], 478, 32, '#ffffff'); put(r.lines[1] ?? '', 530, 32, '#ffffff'); }
    else {
      put(c.cap ? 'Hold still ...' : free ? `Corner ${n + 1} of 4` : `Touch corner ${n + 1}`, 48, 46, '#ffffff'); put(c.cap ? '' : free ? 'one without a green ball' : NAMES[n], 102, 50, '#ffd770');
      put(box.warn || (free ? 'Rod tip on the corner,' : 'Rod tip on this corner,'), 478, 32, box.warn ? '#ff8a7a' : '#ffffff'); put('press the LEFT trigger, hold still', 520, 32, '#ffffff'); put(n ? 'Wrong touch? Press B on the RIGHT controller' : 'Look for the number that blinks', 564, 25, '#a9b8c0');
    }
    g.save(); g.translate(0, 134); drawBox(g, { done: r ? (r.ok ? 4 : 0) : n, next: r ? -1 : n, free, big: big || !!c.cap }); g.restore(); this.tex.needsUpdate = true;
  }
}
