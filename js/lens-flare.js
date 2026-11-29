/*!
 * <lens-flare> — a transparent, cursor-driven lens flare overlay.
 *
 * Model: the light source is fixed in the frame (light-x / light-y).
 * The cursor is the optical centre of the "camera". Every ghost sits on the
 * line from the light through the cursor:
 *
 *     position = axis + (light − axis) × k
 *
 *   k = 1     → on the light itself (glow, streak)
 *   0 < k < 1 → between the light and the cursor
 *   k < 0     → past the cursor, on the far side
 *   k > 1     → beyond the light, away from the cursor
 *
 * Usage:
 *   <div class="hero" style="position:relative">
 *     <img ...>
 *     <lens-flare light-x="0.72" light-y="0.38"></lens-flare>
 *   </div>
 *
 * Attributes (all optional):
 *   light-x, light-y  light position as a fraction of the container (0–1)
 *   intensity         global brightness multiplier (default 1)
 *   scale             global size multiplier (default 1)
 *   follow            how far the axis follows the cursor, 0–1 (default 1)
 *   rest-x, rest-y    where the axis rests (and drifts around) while the cursor
 *                     isn't over it, as a fraction (default 0.5, 0.5: the middle)
 *   layers-from       CSS selector of another <lens-flare>: use its layers
 *                     (so one JSON block can drive several flares)
 *   smoothing         easing time constant in seconds (default 0.18)
 *   track             "parent" (default) | "window" | any CSS selector
 *   idle              "drift" (default: a very gentle drift whenever the cursor
 *                     isn't over it, i.e. before the first move, after it
 *                     leaves, and always on touch) | "center"
 *   debug             shows the light, the axis, the flare line and layer indices
 *   dormant           start invisible; call el.bloom(ms) to bring the sun in
 *                     (glow first, then rays and streaks, then the ghosts)
 *
 * el.frameHeight = px: the height of the part that is actually visible, when
 * its container crops it (e.g. a card shrinking on scroll). The sun stays put
 * and the ghosts are drawn closer to it, in proportion to the space left
 * below the sun, so they stay inside the visible part. null = no cropping.
 *
 * Layers: set el.layers = [...] or put a <script type="application/json"> with
 * the array inside the element. See LensFlare.defaultLayers for examples.
 *   type      glow | disc | ring | poly | streak | crescent | starburst
 *   k         position on the flare line; size: fraction of the container width
 *   color, rim, center (centre opacity), softness, opacity (light), tint (colour pass)
 *   tintBlend color-dodge (default) | color | any CSS blend mode
 *   bias      0–1, strongest on the side facing the light, fading away from it
 *   align     rotate along the flare line; spin: extra rotation in degrees
 *   ring:     radius, width, fill, colors[]   poly: sides, rotation
 *   crescent: radius, width, span, colors[], seed   starburst: rays, thickness, seed
 *
 * Blending: each layer adds light with mix-blend-mode: plus-lighter (screen as
 * fallback). Layers with `tint` also get a colour pass beneath, blended with
 * color-dodge by default (`tintBlend` overrides it), which keeps hues vivid over
 * mid-tones like a blue sky. Place the element as a sibling above the image in
 * the same positioned container, and don't give it a z-index or opacity:
 * that would isolate the layers from what's beneath.
 */
(() => {
  if (customElements.get('lens-flare')) return;

  /* ---------- maths & colour helpers ---------- */
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const gauss = (a) => { const e = Math.exp(-a); return (t) => Math.max(0, (Math.exp(-a * t * t) - e) / (1 - e)); };
  const hexToRgb = (hex) => {
    let h = String(hex).trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, a).toFixed(4)})`;

  // Many stops, alpha reaching exactly 0 at the edge → no visible boundary, no banding.
  function gradient(shape, colorAt, alphaAt, { n = 22, pow = 1.5 } = {}) {
    const parts = [];
    for (let i = 0; i <= n; i++) {
      const t = Math.pow(i / n, pow);
      parts.push(`${rgba(colorAt(t), i === n ? 0 : alphaAt(t))} ${(t * 100).toFixed(2)}%`);
    }
    return `radial-gradient(${shape}, ${parts.join(', ')})`;
  }

  // Aperture ghost: a polygon blurred inside an SVG image, so it is rasterised
  // once and costs nothing per frame. Fully padded, so the blur never clips.
  function polygonImage(L, c) {
    const sides = Math.max(3, L.sides || 6);
    const rot = ((L.rotation || 0) * Math.PI) / 180;
    const soft = L.softness ?? 0.5;
    const blur = 1.5 + soft * 5;
    const R = 48 - 3 * blur;
    const pts = Array.from({ length: sides }, (_, i) => {
      const a = rot + (i * 2 * Math.PI) / sides - Math.PI / 2;
      return `${(50 + R * Math.cos(a)).toFixed(2)},${(50 + R * Math.sin(a)).toFixed(2)}`;
    }).join(' ');
    const col = `rgb(${c.join(',')})`;
    const rim = `rgb(${(L.rim ? hexToRgb(L.rim) : c).join(',')})`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
      `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${blur}"/></filter>` +
      `<radialGradient id="g"><stop offset="0" stop-color="${col}" stop-opacity="${L.center ?? 0.55}"/>` +
      `<stop offset="0.55" stop-color="${col}" stop-opacity="${Math.min(1, (L.center ?? 0.55) + 0.25)}"/>` +
      `<stop offset="1" stop-color="${rim}" stop-opacity="1"/></radialGradient></defs>` +
      `<polygon filter="url(#b)" points="${pts}" fill="url(#g)" stroke="${rim}" stroke-opacity="${L.rimOpacity ?? 0.9}" stroke-width="3" stroke-linejoin="round"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }


  // Seeded random, so baked textures look the same on every load.
  const rng = (seed) => { let x = (Math.abs(seed | 0) % 2147483646) + 1; return () => (x = (x * 16807) % 2147483647) / 2147483647; };
  const sampleCols = (cols, t) => {
    if (cols.length === 1) return cols[0];
    const u = clamp01(t) * (cols.length - 1), i = Math.min(cols.length - 2, Math.floor(u));
    return mix(cols[i], cols[i + 1], u - i);
  };
  const imageCache = new Map();
  function bake(key, S, pixel) {
    if (imageCache.has(key)) return imageCache.get(key);
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(S, S), d = img.data;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const nx = ((x + 0.5) / S) * 2 - 1, ny = ((y + 0.5) / S) * 2 - 1;
      const px = pixel(Math.hypot(nx, ny), Math.atan2(ny, nx));
      if (!px) continue;
      const o = (y * S + x) * 4;
      d[o] = px[0]; d[o + 1] = px[1]; d[o + 2] = px[2]; d[o + 3] = Math.round(clamp01(px[3]) * 255);
    }
    ctx.putImageData(img, 0, 0);
    const url = `url("${cv.toDataURL('image/png')}")`;
    imageCache.set(key, url);
    return url;
  }

  // Rainbow crescent: spectral bands (warm inside, cool outside) made of fine radial
  // streaks. Thickest on the side facing away from the light, tapering to nothing.
  function crescentImage(L) {
    const cols = (L.colors || ['#ff7a2a', '#ffc24a', '#7be08c', '#3a9cff', '#3a52ff']).map(hexToRgb);
    const rIn = L.radius ?? 0.7, band = L.width ?? 0.24, span = L.span ?? 0.55;
    const rand = rng(L.seed ?? 3), N = 900, fine = Array.from({ length: N }, rand), broad = Array.from({ length: 36 }, rand);
    const look = (tab, u) => { const n = tab.length, i = Math.floor(u) % n, f = u - Math.floor(u); return tab[i] * (1 - f) + tab[(i + 1) % n] * f; };
    const key = JSON.stringify(['c', cols, rIn, band, span, L.seed ?? 3]);
    return bake(key, 512, (r, th) => {
      const thick = Math.pow(smoothstep(-span, 1, -Math.cos(th)), 1.4);
      if (thick <= 0.001) return null;
      const w = band * (0.25 + 0.75 * thick);
      const t = (r - rIn) / w;
      if (t <= 0 || t >= 1) return null;
      const u = (th / (2 * Math.PI) + 0.5);
      const streak = 0.35 + 0.65 * Math.pow(look(fine, u * N), 1.6);
      const glow = 0.6 + 0.4 * look(broad, u * 36);
      return [...sampleCols(cols, t), Math.pow(Math.sin(Math.PI * t), 0.9) * thick * streak * glow];
    });
  }

  // Starburst: thin rays in opposite pairs, tapering to a point, of varied length.
  function starburstImage(L) {
    const c = hexToRgb(L.color || '#ffffff');
    const pairs = Math.max(1, Math.round((L.rays ?? 10) / 2)), rand = rng(L.seed ?? 7), thin = L.thickness ?? 1.4;
    const rays = [];
    for (let i = 0; i < pairs; i++) {
      const a = (i / pairs) * Math.PI + (rand() - 0.5) * 0.25 + ((L.rotation ?? 0) * Math.PI) / 180;
      rays.push({ a, len: 0.45 + 0.55 * rand() }, { a: a + Math.PI, len: 0.35 + 0.6 * rand() });
    }
    const key = JSON.stringify(['s', c, pairs, L.seed ?? 7, thin, L.rotation ?? 0]);
    return bake(key, 512, (r, th) => {
      if (r >= 1) return null;
      let v = 0;
      for (const ray of rays) {
        if (r >= ray.len) continue;
        let da = Math.abs(th - ray.a) % (2 * Math.PI);
        if (da > Math.PI) da = 2 * Math.PI - da;
        if (da > 0.5) continue;
        const px = da * r * 256, q = r / ray.len;
        const width = thin * (1 - q) + 0.35;
        v += Math.exp(-((px / width) ** 2)) * Math.pow(1 - q, 1.8);
      }
      v *= smoothstep(0.015, 0.09, r);
      return v > 0.002 ? [...c, v] : null;
    });
  }

  function background(L) {
    const c = hexToRgb(L.color || '#ffffff');
    switch (L.type) {
      case 'glow': {
        const core = hexToRgb(L.core || '#ffffff');
        const a = L.falloff ?? 5;
        const wide = gauss(a), tight = gauss(a * 8);
        return gradient('circle closest-side', (t) => mix(core, c, smoothstep(0, 0.3, t)), (t) => 0.6 * wide(t) + 0.4 * tight(t));
      }
      case 'streak': {
        const g = gauss(L.falloff ?? 4);
        return gradient('ellipse closest-side', () => c, g);
      }
      case 'disc': {
        // Clearer centre rising to a saturated rim, then a soft fade to nothing.
        const s = clamp01(L.softness ?? 0.5) || 0.01;
        const rim = L.rim ? hexToRgb(L.rim) : c;
        const center = L.center ?? 0.8;
        const peak = 1 - s;
        return gradient(
          'circle closest-side',
          (t) => mix(c, rim, smoothstep(0.15, Math.max(0.2, peak), t)),
          (t) => (center + (1 - center) * smoothstep(0, Math.max(0.05, peak), t)) * (1 - smoothstep(peak, 1, t)),
          { n: 30, pow: 1 }
        );
      }
      case 'ring': {
        const r0 = L.radius ?? 0.8, w = L.width ?? 0.07, fill = L.fill ?? 0.06;
        const cols = (L.colors || [L.color || '#ffffff']).map(hexToRgb);
        const colorAt = (t) => {
          if (cols.length === 1) return cols[0];
          const u = clamp01((t - (r0 - 1.6 * w)) / (3.2 * w)) * (cols.length - 1);
          const i = Math.min(cols.length - 2, Math.floor(u));
          return mix(cols[i], cols[i + 1], u - i);
        };
        const alphaAt = (t) => (Math.exp(-(((t - r0) / w) ** 2)) + fill * (1 - smoothstep(0, r0, t))) * (1 - smoothstep(0.9, 1, t));
        return gradient('circle closest-side', colorAt, alphaAt, { n: 40, pow: 1 });
      }
      case 'poly':
        return polygonImage(L, c);
      case 'crescent':
        return crescentImage(L);
      case 'starburst':
        return starburstImage(L);
      default:
        return 'none';
    }
  }

  /* ---------- default art direction (based on the reference photo) ---------- */
  // Colours sampled from the reference photo. `opacity` is the additive light pass;
  // `tint` adds a colour pass beneath it: color-dodge (default) makes cool hues glow,
  // tintBlend 'color' keeps warm hues orange on a blue sky.
  const defaultLayers = [
    {"name": "Wide halo", "type": "glow", "k": 1, "size": 0.75, "color": "#ffcf94", "core": "#ffffff", "opacity": 0.16, "falloff": 3},
    {"name": "Sun glow", "type": "glow", "k": 1, "size": 0.3, "color": "#fff0d2", "core": "#ffffff", "opacity": 0.9},
    {"name": "Sun core", "type": "glow", "k": 1, "size": 0.07, "color": "#ffffff", "core": "#ffffff", "opacity": 1, "falloff": 9},
    {"name": "Horizontal streak", "type": "streak", "k": 1, "size": 0.9, "aspect": 0.018, "color": "#bfe4ff", "opacity": 0.15},
    {"name": "Starburst", "type": "starburst", "k": 1, "size": 0.42, "rays": 12, "color": "#eef8ff", "opacity": 0.26, "thickness": 1.3, "seed": 11},
    {"name": "Sun rainbow halo", "type": "ring", "k": 1, "size": 0.2, "radius": 0.78, "width": 0.13, "fill": 0, "colors": ["#ff8a4a", "#ffe07a", "#7dffc4", "#5aa8ff"], "opacity": 0.05, "tint": 0.12, "tintBlend": "color"},
    {"name": "Spark (warm)", "type": "disc", "k": 0.88, "size": 0.012, "color": "#ffc890", "rim": "#ff8a30", "center": 0.9, "opacity": 0.45, "tint": 0.3, "tintBlend": "color", "softness": 0.7},
    {"name": "Spark (pale)", "type": "disc", "k": 0.82, "size": 0.008, "color": "#ffe6c8", "rim": "#ffb870", "center": 0.9, "opacity": 0.4, "softness": 0.7},
    {"name": "Cyan diamond", "type": "poly", "k": 1.32, "size": 0.055, "sides": 4, "color": "#c8f6ff", "rim": "#5fe3ff", "opacity": 0.45, "tint": 0.15, "bias": 0.35},
    {"name": "Teal diamond", "type": "poly", "k": 1.55, "size": 0.06, "sides": 4, "color": "#7ff2f0", "rim": "#14d3d8", "opacity": 0.4, "tint": 0.15, "bias": 0.35},
    {"name": "Teal diamond (far)", "type": "poly", "k": 1.7, "size": 0.062, "sides": 4, "color": "#8af0e6", "rim": "#21c6c0", "opacity": 0.3, "tint": 0.25, "bias": 0.35},
    {"name": "Amber diamond", "type": "poly", "k": 1.85, "size": 0.066, "sides": 4, "color": "#ffb14a", "rim": "#ff7f0f", "opacity": 0.3, "tint": 0.36, "tintBlend": "color", "bias": 0.35},
    {"name": "Orange diamond", "type": "poly", "k": 2.2, "size": 0.07, "sides": 4, "color": "#ffa040", "rim": "#ff6a00", "opacity": 0.22, "tint": 0.25, "tintBlend": "color", "bias": 0.35},
    {"name": "Haze veil", "type": "streak", "k": 0.45, "size": 1.1, "aspect": 0.22, "align": true, "color": "#ffe6cc", "opacity": 0.05, "falloff": 2.5},
    {"name": "Warm disc", "type": "disc", "k": 0.62, "size": 0.085, "color": "#ffb870", "rim": "#ff7a20", "center": 0.65, "opacity": 0.3, "tint": 0.1, "tintBlend": "color", "softness": 0.55, "bias": 0.6},
    {"name": "Big gold disc", "type": "disc", "k": 0.42, "size": 0.16, "color": "#ffe08a", "rim": "#e0a830", "center": 0.75, "opacity": 0.1, "tint": 0.2, "tintBlend": "color", "softness": 0.45, "bias": 0.65},
    {"name": "Pale gold disc", "type": "disc", "k": 0.3, "size": 0.05, "color": "#fff0b8", "rim": "#e8c060", "center": 0.7, "opacity": 0.14, "tint": 0.15, "tintBlend": "color", "softness": 0.5, "bias": 0.6},
    {"name": "Octagon ghost", "type": "poly", "k": 0.2, "size": 0.09, "sides": 8, "rotation": 22.5, "color": "#eaf2ff", "rim": "#cfe0ff", "center": 0.75, "opacity": 0.14, "softness": 0.55, "bias": 0.45},
    {"name": "Pink dot", "type": "disc", "k": 0.1, "size": 0.014, "color": "#ffc0e6", "rim": "#ff6ac8", "center": 0.8, "opacity": 0.35, "tint": 0.3, "tintBlend": "color", "softness": 0.6, "bias": 0.4},
    {"name": "Teal dot", "type": "disc", "k": 0.03, "size": 0.022, "color": "#a8f6e4", "rim": "#2fd8b0", "center": 0.7, "opacity": 0.3, "tint": 0.3, "softness": 0.6, "bias": 0.4},
    {"name": "Orange dot", "type": "disc", "k": -0.22, "size": 0.018, "color": "#ffa850", "rim": "#ff6a00", "center": 0.9, "opacity": 0.2, "tint": 0.5, "tintBlend": "color", "softness": 0.7},
    {"name": "Green dot", "type": "disc", "k": -0.3, "size": 0.016, "color": "#c0f59a", "rim": "#5fd84a", "center": 0.8, "opacity": 0.3, "tint": 0.35, "tintBlend": "color", "softness": 0.6, "bias": 0.4},
    {"name": "Blue dot", "type": "disc", "k": -0.4, "size": 0.02, "color": "#a8ccff", "rim": "#4a8cff", "center": 0.8, "opacity": 0.3, "tint": 0.3, "softness": 0.6, "bias": 0.4},
    {"name": "Spectral ring", "type": "ring", "k": -0.35, "size": 0.3, "colors": ["#4aa8ff", "#7dffc4", "#ffd36b", "#ff7a59"], "opacity": 0.1, "tint": 0.12, "bias": 0.5},
    {"name": "Amber disc", "type": "disc", "k": -0.5, "size": 0.07, "color": "#ffc870", "rim": "#ff9a30", "center": 0.6, "opacity": 0.12, "tint": 0.25, "tintBlend": "color", "softness": 0.55, "bias": 0.6},
    {"name": "Rainbow crescent", "type": "crescent", "k": -0.6, "size": 0.55, "opacity": 0.32, "tint": 0.45, "tintBlend": "color", "seed": 3},
    {"name": "Olive wash", "type": "disc", "k": -0.65, "size": 0.2, "color": "#e6e89a", "rim": "#b8c84a", "center": 0.9, "opacity": 0.06, "tint": 0.12, "tintBlend": "color", "softness": 0.9, "bias": 0.5},
    {"name": "Outline ring", "type": "ring", "k": -0.75, "size": 0.36, "radius": 0.93, "width": 0.025, "fill": 0.015, "color": "#e2f0ff", "opacity": 0.06, "bias": 0.5},
    {"name": "Cyan sliver", "type": "streak", "k": -0.9, "size": 0.012, "aspect": 4.5, "color": "#9fe2ff", "tintColor": "#2fb0ff", "opacity": 0.2, "tint": 0.5, "falloff": 3},
    {"name": "Yellow disc", "type": "disc", "k": -0.98, "size": 0.028, "color": "#fff07a", "rim": "#e8c820", "center": 0.7, "opacity": 0.22, "tint": 0.3, "tintBlend": "color", "softness": 0.55, "bias": 0.5},
    {"name": "Olive blob", "type": "disc", "k": -1.2, "size": 0.085, "color": "#d8e04a", "rim": "#a6c21a", "center": 0.8, "opacity": 0.14, "tint": 0.45, "tintBlend": "color", "softness": 0.9, "bias": 0.5},
    {"name": "Outline ring (small)", "type": "ring", "k": -1.35, "size": 0.22, "radius": 0.92, "width": 0.03, "fill": 0.02, "colors": ["#9fd0ff", "#ffd2a0"], "opacity": 0.06, "bias": 0.5},
    {"name": "Blue disc", "type": "disc", "k": -1.55, "size": 0.1, "color": "#8ea0ff", "rim": "#5a6cff", "center": 0.8, "opacity": 0.08, "tint": 0.2, "softness": 0.6, "bias": 0.5},
    {"name": "Orange disc", "type": "disc", "k": -1.95, "size": 0.075, "color": "#ff9a40", "rim": "#ff5a00", "center": 0.7, "opacity": 0.35, "tint": 0.3, "tintBlend": "color", "softness": 0.6, "bias": 0.55},
    {"name": "Far amber disc", "type": "disc", "k": -3, "size": 0.05, "color": "#ffb347", "rim": "#ff8c00", "center": 0.7, "opacity": 0.22, "tint": 0.5, "tintBlend": "color", "softness": 0.6, "bias": 0.55},
  ];

  const STYLE = `
    :host{position:absolute;inset:0;display:block;pointer-events:none;overflow:hidden}
    .l{position:absolute;left:0;top:0;will-change:transform,opacity;mix-blend-mode:plus-lighter;
       background-repeat:no-repeat;background-size:100% 100%;background-position:center}
    @supports not (mix-blend-mode:plus-lighter){.l{mix-blend-mode:screen}}
    .t{mix-blend-mode:color-dodge}
    svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;display:none}
    :host([debug]) svg{display:block}
    svg text{font:500 11px/1 Montserrat,system-ui,sans-serif;fill:#fff;stroke:rgba(10,30,55,.65);stroke-width:3px;paint-order:stroke;stroke-linejoin:round}
  `;

  class LensFlare extends HTMLElement {
    static get observedAttributes() {
      return ['light-x', 'light-y', 'intensity', 'follow', 'smoothing', 'scale', 'track', 'idle', 'debug', 'rest-x', 'rest-y'];
    }

    constructor() {
      super();
      this._shadow = this.attachShadow({ mode: 'open' });
      this._shadow.innerHTML = `<style>${STYLE}</style><div class="stage"></div><svg aria-hidden="true"></svg>`;
      this._stage = this._shadow.querySelector('.stage');
      this._svg = this._shadow.querySelector('svg');
      this._config = null;
      this._els = [];
      this._w = 0; this._h = 0;
      this._axis = { x: 0.5, y: 0.5 };
      this._pointer = { x: 0.5, y: 0.5 };
      this._active = false;
      this._raf = 0; this._last = 0;
      this._visible = true;
      this._reveal = this.hasAttribute('dormant') ? 0 : 1;   // 0 → 1 during bloom()
      this._tick = this._tick.bind(this);
      this._onMove = this._onMove.bind(this);
      this._onLeave = this._onLeave.bind(this);
      this._onUp = this._onUp.bind(this);
      this._onDocOut = this._onDocOut.bind(this);
    }

    /* Bring the flare in: the sun's glow grows first, then its rays and
       streaks, then the ghosts fade in along the line. Resolves when done. */
    bloom(duration = 1800) {
      this.removeAttribute('dormant');
      if (this._reduced() || duration <= 0) { this._reveal = 1; this._render(); return Promise.resolve(); }
      cancelAnimationFrame(this._bloomRaf);
      const start = performance.now();
      return new Promise((resolve) => {
        const step = (now) => {
          this._reveal = Math.min(1, (now - start) / duration);
          this._render();
          if (this._reveal < 1) this._bloomRaf = requestAnimationFrame(step);
          else resolve();
        };
        this._bloomRaf = requestAnimationFrame(step);
      });
    }

    get frameHeight() { return this._frameH ?? null; }
    set frameHeight(v) {
      this._frameH = Number.isFinite(v) && v > 0 ? v : null;
      this._render();
    }

    static get defaultLayers() { return JSON.parse(JSON.stringify(defaultLayers)); }

    get layers() { return this._config || LensFlare.defaultLayers; }
    set layers(v) { this._config = Array.isArray(v) ? v : null; if (this.isConnected) this._build(); }

    _num(name, fallback) { const v = parseFloat(this.getAttribute(name)); return Number.isFinite(v) ? v : fallback; }

    connectedCallback() {
      this.setAttribute('aria-hidden', 'true');
      if (!this._config) {
        const from = this.getAttribute('layers-from');
        const src = from ? document.querySelector(from) : this;
        const json = src && src.querySelector('script[type="application/json"]');
        if (json) { try { this._config = JSON.parse(json.textContent); } catch (e) { console.warn('<lens-flare>: invalid layer JSON', e); } }
      }
      this._mqReduced = matchMedia('(prefers-reduced-motion: reduce)');
      this._mqNoHover = matchMedia('(hover: none)');
      this._onMq = () => this._kick(true);
      this._mqReduced.addEventListener('change', this._onMq);
      this._mqNoHover.addEventListener('change', this._onMq);

      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this);
      // Off screen: stop animating and take the layers out of the page, so
      // the browser frees them (several flares on one page stay cheap)
      this._io = new IntersectionObserver((es) => {
        this._visible = es[0].isIntersecting;
        this._stage.style.display = this._visible ? '' : 'none';
        this._kick(true);
      }, { rootMargin: '200px 0px' });
      this._io.observe(this);

      this._axis = { x: this._num('rest-x', 0.5), y: this._num('rest-y', 0.5) };
      this._bindTracking();
      this._build();
    }

    disconnectedCallback() {
      cancelAnimationFrame(this._raf); this._raf = 0;
      this._ro && this._ro.disconnect();
      this._io && this._io.disconnect();
      this._unbindTracking();
      this._mqReduced && this._mqReduced.removeEventListener('change', this._onMq);
      this._mqNoHover && this._mqNoHover.removeEventListener('change', this._onMq);
    }

    attributeChangedCallback(name) {
      if (!this.isConnected) return;
      if (name === 'track') { this._unbindTracking(); this._bindTracking(); }
      if (name === 'scale') this._resize();
      this._kick(true);
    }

    /* ---------- pointer tracking ---------- */
    _bindTracking() {
      const t = this.getAttribute('track') || 'parent';
      this._trackEl = t === 'window' ? window : t === 'parent' ? this.parentElement : document.querySelector(t);
      if (!this._trackEl) return;
      this._trackEl.addEventListener('pointermove', this._onMove, { passive: true });
      this._trackEl.addEventListener('pointerdown', this._onMove, { passive: true });
      this._trackEl.addEventListener('pointerup', this._onUp, { passive: true });
      this._trackEl.addEventListener('pointercancel', this._onLeave, { passive: true });
      if (this._trackEl === window) document.addEventListener('pointerout', this._onDocOut, { passive: true });
      else this._trackEl.addEventListener('pointerleave', this._onLeave, { passive: true });
    }
    _unbindTracking() {
      const el = this._trackEl; if (!el) return;
      el.removeEventListener('pointermove', this._onMove);
      el.removeEventListener('pointerdown', this._onMove);
      el.removeEventListener('pointerup', this._onUp);
      el.removeEventListener('pointercancel', this._onLeave);
      el.removeEventListener('pointerleave', this._onLeave);
      document.removeEventListener('pointerout', this._onDocOut);
      this._trackEl = null;
    }
    _onMove(e) {
      const r = this.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this._pointer.x = (e.clientX - r.left) / r.width;
      this._pointer.y = (e.clientY - r.top) / r.height;
      this._active = true;
      this._kick();
    }
    _onUp(e) { if (e.pointerType !== 'mouse') this._onLeave(); }
    _onLeave() { this._active = false; this._kick(); }
    _onDocOut(e) { if (!e.relatedTarget) this._onLeave(); }

    /* ---------- build & layout ---------- */
    _build() {
      this._stage.textContent = '';
      const make = (L, bg, cls, blend) => {
        const el = document.createElement('div');
        el.className = cls;
        el.style.backgroundImage = bg;
        if (blend) el.style.mixBlendMode = blend;
        return el;
      };
      this._els = this.layers.map((L) => {
        const item = { L, light: make(L, background(L), 'l'), tint: null };
        if ((L.tint ?? 0) > 0) {
          const tc = L.tintColor || L.rim || L.color || '#ffffff';
          const flat = { ...L, color: tc, rim: tc, core: tc, colors: L.colors, center: 1 };
          item.tint = make(L, background(flat), 'l t', L.tintBlend);
        }
        // bias: strongest on the side facing the light, fading away from it.
        const bias = clamp01(L.bias ?? 0);
        if (bias > 0) {
          const m = `linear-gradient(90deg, rgba(0,0,0,${(1 - bias).toFixed(3)}) 12%, #000 88%)`;
          for (const el of [item.light, item.tint]) if (el) { el.style.maskImage = m; el.style.webkitMaskImage = m; }
        }
        return item;
      });
      for (const it of this._els) if (it.tint) this._stage.appendChild(it.tint);
      for (const it of this._els) this._stage.appendChild(it.light);
      this._resize();
    }

    _resize() {
      const r = this.getBoundingClientRect();
      this._w = r.width; this._h = r.height;
      const scale = this._num('scale', 1);
      for (const item of this._els) {
        const w = (item.L.size ?? 0.1) * this._w * scale;
        const h = w * (item.L.aspect ?? 1);
        item.w = w; item.h = h;
        for (const el of [item.light, item.tint]) {
          if (!el) continue;
          el.style.width = `${w}px`;
          el.style.height = `${h}px`;
        }
      }
      this._render();
      this._kick();
    }

    /* ---------- motion ---------- */
    _reduced() { return this._mqReduced && this._mqReduced.matches; }
    _drifts() {
      return (this.getAttribute('idle') || 'drift') !== 'center';
    }

    _target(time) {
      const f = this._num('follow', 1);
      const rx = this._num('rest-x', 0.5), ry = this._num('rest-y', 0.5);
      if (this._reduced()) return { x: rx, y: ry, drifting: false };
      if (this._active) return { x: rx + (this._pointer.x - rx) * f, y: ry + (this._pointer.y - ry) * f, drifting: false };
      if (this._drifts()) {
        // Very gentle: about 2.5% of the width, 1.8% of the height, slow
        return { x: rx + 0.025 * Math.sin(time * 0.12) * f, y: ry + 0.018 * Math.sin(time * 0.155 + 1.3) * f, drifting: true };
      }
      return { x: rx, y: ry, drifting: false };
    }

    _kick(snap) {
      if (this._reduced()) {
        cancelAnimationFrame(this._raf); this._raf = 0;
        this._axis = { x: this._num('rest-x', 0.5), y: this._num('rest-y', 0.5) };
        this._render();
        return;
      }
      if (snap) this._render();
      if (!this._raf && this._visible) { this._last = 0; this._raf = requestAnimationFrame(this._tick); }
    }

    _tick(now) {
      const dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 1 / 60;
      this._last = now;
      const tgt = this._target(now / 1000);
      // Following the cursor uses the smoothing time; easing back into the
      // drift (cursor gone) is four times slower, so it settles calmly.
      const tau = this._num('smoothing', 0.18) * (this._active ? 1 : 4);
      const a = 1 - Math.exp(-dt / Math.max(0.001, tau));
      this._axis.x += (tgt.x - this._axis.x) * a;
      this._axis.y += (tgt.y - this._axis.y) * a;
      this._render();
      const settled = Math.abs(tgt.x - this._axis.x) < 1e-4 && Math.abs(tgt.y - this._axis.y) < 1e-4 && !tgt.drifting;
      this._raf = !settled && this._visible ? requestAnimationFrame(this._tick) : 0;
    }

    _render() {
      const W = this._w, H = this._h;
      if (!W || !H) return;
      const Lx = this._num('light-x', 0.72) * W, Ly = this._num('light-y', 0.38) * H;
      const Ax = this._axis.x * W, Ay = this._axis.y * H;
      const dx = Lx - Ax, dy = Ly - Ay;
      // Visible part cropped (frameHeight): pull the ghosts towards the sun,
      // scaled by the space left below it (at most down to 30%)
      const fs = this._frameH && this._frameH < H
        ? Math.min(1, Math.max(0.3, (this._frameH - Ly) / Math.max(1, H - Ly)))
        : 1;
      const dist = Math.hypot(dx, dy) / Math.max(W, H);
      const ang = Math.atan2(dy, dx);
      const I = this._num('intensity', 1);
      // Ghosts collapse into the glow when looking straight at the light; the source blooms a little.
      const ghostGain = I * (0.45 + 0.55 * smoothstep(0.02, 0.3, dist));
      const srcGain = I * (1 + 0.15 * (1 - smoothstep(0, 0.5, dist)));
      // Bloom stages (all 1 once revealed)
      const p = this._reveal;
      const ease = (t) => 1 - Math.pow(1 - clamp01(t), 3);
      const stGlow = ease(p / 0.55), stRays = ease((p - 0.15) / 0.6), stGhost = ease((p - 0.3) / 0.7);
      const grow = 0.6 + 0.4 * stGlow;

      for (const { light, tint, L, w, h } of this._els) {
        const k = L.k ?? 0;
        const x = Lx + dx * (k - 1) * fs - w / 2;
        const y = Ly + dy * (k - 1) * fs - h / 2;
        const isSrc = k === 1;
        const stage = !isSrc ? stGhost : L.type === 'glow' ? stGlow : stRays;
        const gain = (isSrc ? srcGain : ghostGain) * stage;
        // align: follow the flare line. bias / crescent: local +x points at the light.
        let rot = null;
        if (L.align) rot = ang;
        else if (k !== 1 && ((L.bias ?? 0) > 0 || L.type === 'crescent')) rot = k > 1 ? ang + Math.PI : ang;
        if (rot !== null && L.spin) rot += (L.spin * Math.PI) / 180;
        const tf = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)${rot !== null ? ` rotate(${rot.toFixed(4)}rad)` : ''}${isSrc && p < 1 ? ` scale(${grow.toFixed(4)})` : ''}`;
        light.style.transform = tf;
        light.style.opacity = Math.min(1, (L.opacity ?? 1) * gain).toFixed(3);
        if (tint) {
          tint.style.transform = tf;
          tint.style.opacity = Math.min(1, L.tint * gain).toFixed(3);
        }
      }
      if (this.hasAttribute('debug')) this._drawDebug(Lx, Ly, Ax, Ay, dx, dy, fs);
    }

    _drawDebug(Lx, Ly, Ax, Ay, dx, dy, fs = 1) {
      const ext = 3;
      let s = `<line x1="${Ax - dx * ext}" y1="${Ay - dy * ext}" x2="${Ax + dx * ext}" y2="${Ay + dy * ext}" stroke="rgba(255,255,255,.35)" stroke-dasharray="4 6"/>`;
      s += `<circle cx="${Lx}" cy="${Ly}" r="9" fill="none" stroke="#ffe066" stroke-width="1.5"/>`;
      s += `<path d="M${Ax - 10} ${Ay}h20M${Ax} ${Ay - 10}v20" stroke="#fff" stroke-width="1.5"/>`;
      const seen = new Map();
      this._els.forEach(({ L }, i) => {
        const k = L.k ?? 0;
        const x = Lx + dx * (k - 1) * fs, y = Ly + dy * (k - 1) * fs;
        // Layers sharing a position (e.g. everything at k = 1) stack their labels.
        const key = k.toFixed(3), n = seen.get(key) || 0;
        seen.set(key, n + 1);
        const label = `${i} · ${L.name || L.type}`.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
        s += `<circle cx="${x}" cy="${y}" r="2.5" fill="#fff"/><text x="${x + 7}" y="${y - 7 - n * 14}">${label}</text>`;
      });
      this._svg.innerHTML = s;
    }
  }

  window.LensFlare = LensFlare;
  customElements.define('lens-flare', LensFlare);
})();
