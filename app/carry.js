/* Takes the plan from the planning page (index.html) to the C-arm page (carm.html), in the address of the link: carm.html?varus=8&target=62.5&start=45&high=21&wide=10&gap=11.2
   So it also works when the link is sent to another device, for example from the phone to the headset.
   varus: leg varus, degrees. target: load line, % of the plateau. start, high, wide: start height, hinge height, hinge width, mm. gap: how far the wedge is open now, at the start point, mm.
   write()  the plan as text for the address
   read()   the values in an address, rounded and kept inside the ends of the sliders. A value that is missing or is no number is left out: then the usual value stays
   place()  puts the start height and the hinge into the rules of the cut (data/plan.json) */
(function (root) {
  const RULE = { start: 'start_below_medial_joint_mm', high: 'hinge_below_lateral_joint_mm', wide: 'hinge_width_mm' }, STEP = { varus: 0.1, target: 0.5, start: 1, high: 1, wide: 1, gap: 0.1 };
  const MOST_GAP = 23;                                                         // mm. The largest wedge that the sliders of index.html can ask for is 22.8 mm
  const round = (k, v) => +(Math.round(v / STEP[k]) * STEP[k]).toFixed(1);

  const write = plan => Object.keys(STEP).map(k => `${k}=${round(k, plan[k])}`).join('&');

  function read(address, cfg, rule) {
    const q = new URLSearchParams(address), out = {}, s = rule.slider;
    const ends = { varus: [0.4, cfg.slider.most_deg], target: [cfg.target.least_percent, cfg.target.most_percent], start: s.start, high: s.hinge_height, wide: s.hinge_width, gap: [0, MOST_GAP] };
    for (const k in ends) { const t = q.get(k), v = t && t.trim() ? +t : NaN; if (Number.isFinite(v)) out[k] = Math.min(ends[k][1], Math.max(ends[k][0], round(k, v))); }
    return out;
  }

  const place = (rule, plan) => { for (const k in RULE) if (plan[k] !== undefined) rule[RULE[k]] = plan[k]; };

  root.Carry = { write, read, place, MOST_GAP };
  if (typeof module !== 'undefined') module.exports = root.Carry;
})(typeof window !== 'undefined' ? window : globalThis);
