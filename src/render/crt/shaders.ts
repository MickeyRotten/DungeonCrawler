// The tube's shaders, one per stage, brought over from unhomely (src/core/crt/shaders.js).
// Each is a small GLSL program run for every pixel. Distances are in pixels of the virtual
// screen. Changes from unhomely: the picture arrives in linear light (three.js draws render
// targets that way), so the signal stage encodes it first; and the screen's shape isn't fixed
// at 4:3 (aspect).
const VERTEX = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// a cheap random number, 0..1, from two numbers
const HASH = /* glsl */`
float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
`;

// ---------- 1. the signal ----------
// the picture as it reaches a TV down a composite cable. the cable carries brightness and colour
// mixed in one wire, and the colour gets far less of it, so colour smears sideways much more than
// brightness does (YIQ: Y is brightness, I and Q are colour). on top of that:
//   ghost      a faint echo a little to the right (the signal bouncing in the cable)
//   jitter     each line wobbles sideways a hair, every frame
//   grain      noise in the signal
// and when the signal is hit (crt.kick), it tears: bands of lines jump sideways, snow rises,
// the colour slips, and the picture loses its vertical hold and rolls, then catches again
export const SIGNAL = {
  vertex: VERTEX,
  fragment: /* glsl */`
    uniform sampler2D picture;
    uniform vec2 px;          // one game pixel, in texture coordinates
    uniform float lines;      // how many lines the virtual screen has
    uniform float smear, bleed, chroma, ghost, ghostAt, grain, jitter;
    uniform float tear, slices, rollBy, seed, time;
    varying vec2 vUv;
    ${HASH}

    const mat3 toYIQ = mat3(0.299, 0.596, 0.211,  0.587, -0.274, -0.523,  0.114, -0.322, 0.312);
    const mat3 toRGB = mat3(1.0, 1.0, 1.0,  0.956, -0.272, -1.106,  0.621, -0.647, 1.703);

    // the picture is in linear light: encode it as a video signal would be (sRGB)
    vec3 encode(vec3 c) {
      c = clamp(c, 0.0, 1.0);
      return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }
    vec3 yiq(vec2 uv) { return toYIQ * encode(texture2D(picture, uv).rgb); }

    void main() {
      vec2 uv = vUv;

      // lost vertical hold: the picture rolls up, with the black gap between frames showing
      float rolled = uv.y + rollBy;
      float gap = smoothstep(0.0, 0.002, rollBy) * 0.035;
      if (fract(rolled) > 1.0 - gap) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      uv.y = fract(rolled);

      float line = floor(uv.y * lines);
      // every line wobbles a little; when torn, whole bands jump
      float shift = (hash(vec2(line, seed)) - 0.5) * 2.0 * jitter;
      float band = floor(uv.y * slices * 2.0);
      if (tear > 0.0 && hash(vec2(band, seed + 3.1)) > 0.5)
        shift += (hash(vec2(band, seed + 7.7)) - 0.5) * 2.0 * tear;
      uv.x += shift * px.x;

      // brightness and colour, each blurred sideways by its own amount (a Gaussian, 17 taps)
      float reach = max(smear, bleed) * 2.0 + 0.001;
      float sy = max(smear, 0.05), sc = max(bleed, 0.05);
      vec3 sum = vec3(0.0); vec2 wsum = vec2(0.0);
      for (int i = -8; i <= 8; i++) {
        float x = float(i) / 8.0 * reach;
        vec2 w = vec2(exp(-x * x / (2.0 * sy * sy)), exp(-x * x / (2.0 * sc * sc)));
        // the colour arrives a little late (chroma: how many pixels)
        float y = yiq(uv + vec2(x * px.x, 0.0)).x;
        vec2 iq = yiq(uv + vec2((x - chroma) * px.x, 0.0)).yz;
        sum += vec3(y * w.x, iq * w.y);
        wsum += w;
      }
      vec3 c = vec3(sum.x / wsum.x, sum.yz / wsum.y);

      // the echo
      c.x += ghost * yiq(uv - vec2(ghostAt * px.x, 0.0)).x;
      // noise in the signal
      c.x += (hash(vUv * 1000.0 + vec2(seed, time)) - 0.5) * grain;

      gl_FragColor = vec4(clamp(toRGB * c, 0.0, 1.0), 1.0);
    }`
};

// ---------- the phosphors ----------
// the beam doesn't light the screen, it excites phosphor that glows and then fades. so what's on
// screen doesn't vanish when it's gone: it dims away over a moment, and each colour's phosphor
// fades at its own pace (fade: how much of each colour's glow is left after this frame). the
// glow is kept from frame to frame: every point shows whichever is brighter, what the beam gives
// it now or what's left of what it had (in linear light, as light really fades)
export const PHOSPHOR = {
  vertex: VERTEX,
  fragment: /* glsl */`
    uniform sampler2D picture, previous;
    uniform vec3 fade;
    varying vec2 vUv;
    void main() {
      vec3 now = pow(texture2D(picture, vUv).rgb, vec3(2.4));
      vec3 left = pow(texture2D(previous, vUv).rgb, vec3(2.4)) * fade;
      gl_FragColor = vec4(pow(max(now, left), vec3(1.0 / 2.4)), 1.0);
    }`
};

// ---------- the glass's blur ----------
// a soft blur of the glowing picture, made small (it's cheap at low resolution) in two passes,
// sideways then up and down. the tube adds it back as the glass's haze and halo. decode: 1 when
// reading the phosphors' glow, which is stored brightness-encoded; the blur itself is linear light
export const BLUR = {
  vertex: VERTEX,
  fragment: /* glsl */`
    uniform sampler2D picture;
    uniform vec2 dir;         // one step, in texture coordinates
    uniform float decode;
    varying vec2 vUv;
    vec3 read(vec2 uv) {
      vec3 c = texture2D(picture, uv).rgb;
      return decode > 0.5 ? pow(c, vec3(2.4)) : c;
    }
    void main() {
      vec3 sum = vec3(0.0);
      float wsum = 0.0;
      for (int i = -6; i <= 6; i++) {
        float x = float(i) / 2.0;  // in standard deviations: it reaches 3 each way, where it's all but gone
        float w = exp(-0.5 * x * x);
        sum += read(vUv + dir * x) * w;
        wsum += w;
      }
      gl_FragColor = vec4(sum / wsum, 1.0);
    }`
};

// ---------- 2. the tube: its face, the electron beams and the colour mask ----------
// runs once per pixel of the real screen.
// geometry: the glass bulges, so the picture curves away at the edges and the corners round off
// (the curve is Timothy Lottes' public-domain one), and a TV hides a little of the picture's edge
// (overscan).
// the beams: the picture is drawn as `lines` horizontal lines. each is a soft beam spot,
// brightest in the middle (a Gaussian), and wider where the picture is bright, so bright things
// swell and dark ones thin into lines with black between them. a line takes its colour from the
// picture at its height; with fewer lines than the picture has rows, it blends them. light adds
// up physically (in linear light), and a spot's width spreads its light without changing how
// much there is.
// there are three beams, one per colour, and they should land in the same place. when they don't
// (misconvergence), the red and blue pictures slide apart from the green one, more toward the
// edges. a magnetised tube steers them onto the wrong colour's dots in places: blotches of
// colour (purity). degaussing shakes the magnetism out: the picture wobbles and swirls with
// colour, then settles clean.
// the mask: a metal sheet behind the glass lets each beam reach only its own colour's phosphor
// stripes or dots. it's measured in real screen pixels, so it stays crisp at any window size.
// the glass: the light then passes through thick front glass. a little of it scatters a short
// way (diffusion: a soft haze that takes the edge off the mask and lines), and some bounces about
// inside it and spreads wide (halation: the halo around bright things). less light reaches the
// corners (vignette)
export const TUBE = {
  vertex: VERTEX,
  fragment: /* glsl */`
    uniform sampler2D picture;
    uniform vec2 screenPx;     // the real screen, in its own pixels
    uniform vec2 px;           // one game pixel, in texture coordinates
    uniform float lines, spotDark, spotBright, curve, overscan, corner, brightness;
    uniform float convergeX, convergeY, convergeEdge, convergeDrift, purity;
    uniform float mask, sub, maskDark, maskLight;
    uniform float shudder, wobble, time;
    uniform float aspect;      // the screen's width over its height
    uniform float knee;        // where the brightest light starts rolling off (1 = a hard cut)
    uniform sampler2D haze, halo;   // the glow, blurred a little and a lot (linear light)
    uniform float diffusion, halation, vignette;
    varying vec2 vUv;
    ${HASH}

    vec2 warp(vec2 uv) {
      uv = uv * 2.0 - 1.0;
      vec2 w = curve * vec2(1.0 / (24.0 * aspect), 1.0 / 24.0);
      uv *= vec2(1.0 + uv.y * uv.y * w.x, 1.0 + uv.x * uv.x * w.y);
      uv *= 1.0 - overscan;
      return uv * 0.5 + 0.5;
    }

    // the light the beams leave at this point: the nearest lines, each a Gaussian spot. the spot
    // can't get thinner than about half a real pixel, or the lines would shimmer on a small screen
    vec3 beam(vec2 t) {
      float minSpot = 0.6 * lines / screenPx.y;
      float y = t.y * lines - 0.5;
      float base = floor(y);
      vec3 light = vec3(0.0);
      for (int i = -1; i <= 2; i++) {
        float k = base + float(i);
        vec3 c = texture2D(picture, vec2(t.x, (k + 0.5) / lines)).rgb;
        vec3 w = max(mix(vec3(spotDark), vec3(spotBright), c), vec3(minSpot));
        float dy = y - k;
        light += pow(c, vec3(2.4)) * exp(-0.5 * dy * dy / (w * w)) / (w * 2.5066);
      }
      return light;
    }

    // smooth noise, for the slow wander of the beams and the shape of the colour blotches
    float softNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }

    // the mask at this real pixel: how much of each colour gets through
    vec3 maskAt(vec2 p) {
      float rowShift = 0.0, gap = 0.0;
      if (mask > 1.5) {
        // shadow mask: round dots in triangles, each row of them shifted by half a group
        float row = floor(p.y / (sub * 2.0));
        rowShift = mod(row, 2.0) * sub * 1.5;
        gap = step(fract(p.y / (sub * 2.0)), 0.25);
      }
      float col = floor((p.x + rowShift) / sub);
      float ch = mod(col, 3.0);
      vec3 m = vec3(maskDark);
      if (ch < 0.5) m.r = maskLight; else if (ch < 1.5) m.g = maskLight; else m.b = maskLight;
      if (mask > 0.5 && mask < 1.5) {
        // slot mask: stripes broken into tall slots, staggered from one group to the next
        float group = floor(col / 3.0);
        float period = sub * 4.0;
        gap = step(fract((p.y + mod(group, 2.0) * period * 0.5) / period), 0.25);
      }
      return m * mix(1.0, maskDark, gap);
    }

    void main() {
      vec2 t = warp(vUv);
      vec2 c = t * 2.0 - 1.0;

      // degaussing: the whole picture wobbles fast, the wobble dying away
      float s = shudder * shudder;
      t += s * wobble * 0.012 * vec2(sin(t.y * 23.0 + time * 51.0), sin(t.x * 17.0 + time * 43.0));

      // the tube's face: a rounded rectangle, with an edge a pixel or two soft
      vec2 size = vec2(aspect, 1.0);
      vec2 q = abs(t * 2.0 - 1.0) * size;
      float r = max(corner, 0.0001);
      // (a rounded box's distance, below zero inside; it must stay right with no rounding at all)
      vec2 e = q - (size - r);
      float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - r;
      float face = clamp(-d * screenPx.y * 0.5, 0.0, 1.0);

      // where the red and blue beams land, compared to the green: a steady offset, more toward
      // the edges, a slow wander, and a swing while degaussing
      vec2 wander = convergeDrift * (vec2(softNoise(vec2(time * 0.3, 1.0)), softNoise(vec2(time * 0.23, 5.0))) - 0.5) * 2.0;
      vec2 swing = s * wobble * 6.0 * vec2(sin(time * 37.0), cos(time * 29.0));
      vec2 offR = (vec2(convergeX, convergeY) + convergeEdge * c + wander + swing) * px;
      vec2 offB = (vec2(convergeX, convergeY) + convergeEdge * c - wander.yx - swing.yx) * px;
      vec3 light = vec3(beam(t - offR).r, beam(t).g, beam(t + offB).b);

      // colour blotches where the tube is magnetised; while degaussing, a swirl of colour
      vec2 b = t * vec2(2.4, 1.8) + time * 0.02;
      vec3 blotch = vec3(softNoise(b), softNoise(b + 17.0), softNoise(b + 31.0)) - 0.5;
      light *= max(vec3(0.0), 1.0 + purity * 1.6 * blotch);
      float phase = length(c) * 2.5 - time * 3.0 + atan(c.y, c.x) * 0.5;
      vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (phase + vec3(0.0, 0.333, 0.667)));
      light *= mix(vec3(1.0), rainbow * 2.0, clamp(s * wobble * 0.7, 0.0, 1.0));

      // the mask
      light *= maskAt(gl_FragCoord.xy);

      // the glass: haze, halo and the darker corners
      light = mix(light, texture2D(haze, t).rgb, diffusion) + texture2D(halo, t).rgb * halation;
      light *= 1.0 - vignette * dot(c, c) * 0.5;

      // a real tube has no ceiling, but a real screen does: the mask's bright stripes would all
      // hit it at once and flatten light skin and highlights. so the brightest light rolls off
      // softly toward the screen's white instead of being cut off (from knee up)
      light *= brightness;
      vec3 over = max(light - knee, 0.0);
      float room = max(1.0 - knee, 0.0001);
      light = min(light, vec3(knee)) + room * (1.0 - exp(-over / room));
      gl_FragColor = vec4(pow(light, vec3(1.0 / 2.2)) * face, 1.0);
    }`
};
