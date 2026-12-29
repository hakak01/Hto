/* The varus bend of the upper tibia. Used by the page and by tools/make_varus.py (check).
   Tibia frame, mm: x to the medial side, z up from the joint line. y (front to back) never changes.
   Above "top" nothing moves. Below "bottom" the bone turns to the medial side as one piece.
   Between them the angle grows smoothly, along the tibial axis (x = 0). */
(function (root) {
  const RAD = Math.PI / 180, STEP = 0.05;

  function Bend(cfg) {
    const top = cfg.bend.top_mm, bottom = cfg.bend.bottom_mm, L = top - bottom, P = cfg.points;
    const hip = P.hip_centre, ankle = P.ankle_centre, n = Math.round(L / STEP);

    /* turn: full turn of the lower part, radians. Returns a function that moves one point. */
    function make(turn) {
      const angle = d => { const u = Math.min(1, Math.max(0, d / L)); return turn * u * u * (3 - 2 * u); };
      const slope = d => { const u = d / L; return u <= 0 || u >= 1 ? 0 : turn * 6 * u * (1 - u) / L; };
      const cx = new Float64Array(n + 1), cz = new Float64Array(n + 1);          // the bent axis, by adding up small steps
      cz[0] = top;
      for (let i = 0; i < n; i++) {
        const a = angle(i * STEP), m = angle((i + 0.5) * STEP), b = angle((i + 1) * STEP);
        cx[i + 1] = cx[i] + STEP * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b)) / 6;
        cz[i + 1] = cz[i] - STEP * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b)) / 6;
      }
      const st = Math.sin(turn), ct = Math.cos(turn);

      function point(x, z, out) {                                                // out: [x, z, angle, squeeze]
        const d = top - z;
        if (d <= 0) { out[0] = x; out[1] = z; out[2] = 0; out[3] = 1; return out; }
        if (d >= L) {
          out[0] = cx[n] + (d - L) * st + x * ct; out[1] = cz[n] - (d - L) * ct + x * st; out[2] = turn; out[3] = 1; return out;
        }
        const q = d / STEP, i = Math.min(n - 1, Math.floor(q)), f = q - i, a = angle(d);
        out[0] = cx[i] + f * (cx[i + 1] - cx[i]) + x * Math.cos(a);
        out[1] = cz[i] + f * (cz[i + 1] - cz[i]) + x * Math.sin(a);
        out[2] = a; out[3] = 1 - x * slope(d); return out;
      }
      return { turn, point, slope };
    }

    /* what a surgeon reads on the long X-ray */
    function measure(turn) {
      const a = make(turn).point(ankle[0], ankle[2], []);
      const tibia = Math.atan2(a[0], -a[1]) / RAD, femur = Math.atan2(hip[0], hip[2]) / RAD;
      const own = Math.atan2(ankle[0], -ankle[2]) / RAD;
      const M = P.medial_plateau_centre, Q = P.lateral_plateau_centre;           // line across the plateau
      const k = (M[2] - Q[2]) / (M[0] - Q[0]), g = (hip[0] - a[0]) / (hip[2] - a[1]);
      const z = (M[2] + k * (a[0] - g * a[1] - M[0])) / (1 - k * g), x = a[0] + g * (z - a[1]);
      const e = cfg.edges, wide = e.medial[0] - e.lateral[0];
      return { varus: femur + tibia, mpta: cfg.mpta_own_deg - (tibia - own), turn: turn / RAD, ankle: [a[0], a[1]],
               cross: [x, z], percent: 100 * (e.medial[0] - x) / wide, lean: Math.atan2(hip[0] - a[0], hip[2] - a[1]) };
    }

    /* the turn that gives the wanted leg varus, degrees */
    function turnFor(varus) {
      let lo = 0, hi = 0.6;
      if (varus <= measure(0).varus) return 0;
      for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (measure(m).varus < varus) lo = m; else hi = m; }
      return (lo + hi) / 2;
    }

    /* move all points of a surface. from, to: x, y, z in a row. Normals are turned and corrected for the squeeze. */
    function surface(turn, from, to, nFrom, nTo) {
      const b = make(turn), o = [0, 0, 0, 1];
      for (let i = 0; i < from.length; i += 3) {
        b.point(from[i], from[i + 2], o);
        to[i] = o[0]; to[i + 1] = from[i + 1]; to[i + 2] = o[1];
        if (!nFrom) continue;
        const c = Math.cos(o[2]), s = Math.sin(o[2]), u = nFrom[i], w = nFrom[i + 2] / o[3];
        const x = u * c - w * s, z = u * s + w * c, y = nFrom[i + 1], l = Math.hypot(x, y, z) || 1;
        nTo[i] = x / l; nTo[i + 1] = y / l; nTo[i + 2] = z / l;
      }
    }
    return { make, measure, turnFor, surface };
  }
  root.Bend = Bend;
  if (typeof module !== 'undefined') module.exports = Bend;
})(typeof window !== 'undefined' ? window : globalThis);
