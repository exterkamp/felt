// The program: every card and sprite in one instanced draw.
//
// The projection is written out once in `PROJECT` and once in lens.ts. The
// two must agree - picking goes through the TypeScript copy - so a change to
// one is a change to both.

/** Floats per instance. Eight vec4s. */
export const INSTANCE_FLOATS = 32;

/** Rows down a card's length. A bow needs them; a flat card does not care. */
export const CARD_ROWS = 14;

const PROJECT = /* glsl */ `
uniform vec2 u_board;      // board size in units
uniform float u_distance;  // camera to table; 0 means flat (orthographic)
uniform vec2 u_vanish;     // the board's own vanishing point
uniform float u_local;     // 1: each object is seen from straight above itself

vec4 projectAt(vec3 world, vec2 centre, float distance) {
  float w = distance > 0.0 ? 1.0 - world.z / distance : 1.0;
  vec2 a = vec2(2.0 / u_board.x, -2.0 / u_board.y);
  vec2 b = vec2(-1.0, 1.0);
  // clip.xy / w is the ndc of centre + (world.xy - centre) / w, written so it
  // stays linear in the world point - which keeps textures perspective-correct.
  vec2 clip = (a * centre + b) * w + a * (world.xy - centre);
  return vec4(clip, -world.z / 4000.0, w);
}
`;

export const INSTANCE_VERTEX = /* glsl */ `#version 300 es
precision highp float;
${PROJECT}
layout(location = 0) in vec2 a_grid;
layout(location = 1) in vec4 i_place;   // x, y, z, angle (rad)
layout(location = 2) in vec4 i_pose;    // tilt, turn, bow, alpha
layout(location = 3) in vec4 i_size;    // width, height, radius, margin
layout(location = 4) in vec4 i_front;   // uv rect of the side facing the camera
layout(location = 5) in vec4 i_back;    // uv rect of the side facing away
layout(location = 6) in vec4 i_layers;  // front layer, back layer, kind, shadow
layout(location = 7) in vec4 i_edge;    // front edge rgb, back edge rgb, their widths
layout(location = 8) in vec4 i_tint;    // tint rgb, extra lens, a shadow's lift, shine

out vec2 v_local;
flat out vec4 v_front;
flat out vec4 v_back;
flat out vec4 v_layers;
flat out vec4 v_size;
flat out vec4 v_edge;
flat out vec3 v_tint;
flat out float v_alpha;
flat out float v_lift;
flat out float v_margin;
flat out vec2 v_down;
flat out vec3 v_normal;  // the front's normal, on the board
// The same in the card's own frame - how it is tipped and rolled - and, in w,
// how much it shines. One vector rather than two: varyings are few on a phone.
flat out vec4 v_lean;

vec3 rgb(float packed) {
  return vec3(floor(packed / 65536.0), mod(floor(packed / 256.0), 256.0), mod(packed, 256.0)) / 255.0;
}

void main() {
  float width = i_size.x;
  float height = i_size.y;
  // The shadow's room grows as the card lifts, because its shadow falls
  // further away and softer - clipped to the card's own margin it would end
  // in a hard edge half way across the felt.
  // A cast shadow lies on the felt (z 0) and is told how high its card is.
  bool castShadow = i_layers.z > 1.5;
  float lift = castShadow ? i_tint.z : max(0.0, i_place.z);
  float margin = i_size.w * (1.0 + lift * 0.05) + lift * 0.8;
  vec2 local = vec2((a_grid.x - 0.5) * (width + 2.0 * margin),
                    (a_grid.y - 0.5) * (height + 2.0 * margin));

  // The bow: a parabola down the length, deepest in the middle, flat where it
  // is gripped. Positive dips the middle away from the camera.
  float along = clamp(local.y / height + 0.5, 0.0, 1.0);
  vec3 p = vec3(local, -i_pose.z * height * 4.0 * along * (1.0 - along));

  float ct = cos(i_pose.x), st = sin(i_pose.x);
  float cy = cos(i_pose.y), sy = sin(i_pose.y);
  float ca = cos(i_place.w), sa = sin(i_place.w);
  // Ry(turn), then Rx(tilt), then Rz(angle) - the order lens.ts uses.
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  p = vec3(p.x, ct * p.y - st * p.z, st * p.y + ct * p.z);
  p = vec3(ca * p.x - sa * p.y, sa * p.x + ca * p.y, p.z);

  vec3 world = i_place.xyz + p;
  vec2 centre = mix(u_vanish, i_place.xy, u_local);
  // A held card can be seen through a stronger lens than the board's, so
  // its tipping reads as depth: the camera brought closer for it alone.
  gl_Position = projectAt(world, centre, u_distance / (1.0 + max(0.0, i_tint.y)));

  v_local = local;
  v_front = i_front;
  v_back = i_back;
  v_layers = i_layers;
  v_size = i_size;
  v_edge = i_edge;
  v_tint = rgb(i_tint.x);
  v_alpha = i_pose.w;
  v_lift = lift;
  v_margin = margin;
  // Which way is down the table, in the card's own frame: a shadow falls
  // towards the bottom of the board whichever way the card is turned.
  v_down = vec2(cy < 0.0 ? -sa : sa, ct < 0.0 ? -ca : ca);
  // (0, 0, 1) through the same turn and tilt, then the same angle.
  vec3 lean = vec3(sy, -st * cy, ct * cy);
  v_normal = vec3(ca * lean.x - sa * lean.y, sa * lean.x + ca * lean.y, lean.z);
  v_lean = vec4(lean, castShadow ? 0.0 : i_tint.w);
}
`;

export const INSTANCE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray u_atlas;
uniform float u_frontFacing; // 1 if the GPU's front face is the camera-facing one
uniform float u_additiveAlpha; // 1 where the page composites the canvas: see the sprite branch

in vec2 v_local;
flat in vec4 v_front;
flat in vec4 v_back;
flat in vec4 v_layers;
flat in vec4 v_size;
flat in vec4 v_edge;
flat in vec3 v_tint;
flat in float v_alpha;
flat in float v_lift;
flat in float v_margin;
flat in vec2 v_down;
flat in vec3 v_normal;
flat in vec4 v_lean;

out vec4 colour;

// Light over the top-left of the table, the way the shadows already fall.
const vec3 LIGHT = vec3(-0.36, -0.48, 0.8);

// A card's face with gloss on it, premultiplied in and out. Three parts: the
// face dims a little as it tips away from the light, a broad sheen comes up
// as it tips towards it, and a streak of glare lies across the diagonal
// wherever the card's lean puts it - so as a held card swivels the glare
// slides over it and off the edge, the way light runs across a laminated card
// turned in the hand. On white paper the streak only shows against the
// dimming, which is why there is dimming at all.
vec4 shineOn(vec4 card, vec2 local, vec2 size, bool facing) {
  float shine = v_lean.w;
  if (!(shine > 0.0)) return card;
  vec3 n = facing ? v_normal : -v_normal;
  vec3 lean = facing ? v_lean.xyz : -v_lean.xyz;
  vec3 light = normalize(LIGHT);
  vec3 h = normalize(light + vec3(0.0, 0.0, 1.0));
  // pow is undefined for a base below zero, and at zero on some GPUs: a
  // phone answers NaN where SwiftShader answers a number, and a NaN here is
  // a card washed out to solid white. Squares are written as squares.
  float sheen = pow(clamp(dot(n, h), 1e-4, 1.0), 30.0);
  vec2 q = local / size;                       // -0.5 to 0.5 across the face
  float along = (q.x + q.y) * 0.7071;          // up the diagonal
  float centre = 0.12 - (lean.x + lean.y) * 1.8;
  float wide = (along - centre) / 0.11;
  float narrow = (along - centre - 0.21) / 0.035;
  float streak = exp(-wide * wide);
  float thin = exp(-narrow * narrow);
  float lambert = max(dot(n, light), 0.0);
  float shade = 1.0 - shine * (0.06 + 0.16 * (1.0 - lambert)) * (1.0 - max(streak, thin));
  vec3 glare = vec3(0.25 * sheen + 0.45 * streak + 0.3 * thin) * shine * card.a;
  return vec4(min(card.rgb * shade + glare, vec3(card.a)), card.a);
}

vec3 rgb(float packed) {
  return vec3(floor(packed / 65536.0), mod(floor(packed / 256.0), 256.0), mod(packed, 256.0)) / 255.0;
}

float roundBox(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// One soft rounded rectangle of shadow, the way the baked card bodies had
// three of them stacked.
float shadowLayer(vec2 p, vec2 half_, float r, float grow, float alpha, float aa) {
  float d = roundBox(p, half_ + grow, r + grow);
  return alpha * clamp(0.5 - d / max(aa, 1e-4), 0.0, 1.0);
}

void main() {
  bool facing = gl_FrontFacing == (u_frontFacing > 0.5);
  vec4 rect = facing ? v_front : v_back;
  float layer = facing ? v_layers.x : v_layers.y;
  vec2 size = v_size.xy;
  // Seen from behind, the picture is mirrored back so it reads the right way.
  float u = facing ? v_local.x / size.x + 0.5 : 0.5 - v_local.x / size.x;
  float v = v_local.y / size.y + 0.5;
  vec2 uv = mix(rect.xy, rect.zw, vec2(u, v));

  if (v_layers.z < 0.5) {
    // A sprite: the picture, tinted, nothing else.
    if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) discard;
    vec4 texel = texture(u_atlas, vec3(uv, layer));
    colour = vec4(texel.rgb * v_tint, texel.a) * v_alpha;
    if (colour.a <= 0.0) discard;
    // Premultiplied, so an alpha taken away leaves the colour to be added:
    // the blend is ONE, ONE_MINUS_SRC_ALPHA, and at nought that is a sum.
    // On a transparent board the page composites the canvas, and a pixel of
    // colour with no alpha is not a colour it will show: there the light
    // keeps as much alpha as its brightest channel - still light on a dark
    // cloth, and a pixel the page can draw.
    float light = max(colour.r, max(colour.g, colour.b));
    colour.a = mix(colour.a, light * u_additiveAlpha, v_layers.w);
    return;
  }

  // A card: a rounded body cut out of the picture, a hairline round it, and
  // the shadow it casts on whatever is under it.
  vec2 half_ = size * 0.5;
  float radius = v_size.z;
  float d = roundBox(v_local, half_, radius);
  float aa = max(fwidth(d), 1e-4);
  float body = clamp(0.5 - d / aa, 0.0, 1.0);

  vec4 card = vec4(0.0);
  bool castShadow = v_layers.z > 1.5;
  if (body > 0.0 && !castShadow) {
    card = texture(u_atlas, vec3(clamp(uv, min(rect.xy, rect.zw), max(rect.xy, rect.zw)), layer));
    float edgeWidth = facing ? v_edge.z : v_edge.w;
    vec3 edgeColour = rgb(facing ? v_edge.x : v_edge.y);
    float edge = clamp((d + edgeWidth) / aa + 0.5, 0.0, 1.0) * step(0.001, edgeWidth);
    card = vec4(mix(card.rgb, edgeColour * card.a, edge), card.a);
    card *= body;
    if (v_lean.w > 0.0) card = shineOn(card, v_local, size, facing);
  }

  // Under an opaque card nothing of the shadow shows, and that is most of
  // a card's pixels: three rounded boxes a pixel, skipped.
  float shadow = 0.0;
  if (v_layers.w > 0.0 && card.a < 0.999) {
    float k = size.x / 60.0;
    // A card lifted off the table throws its shadow further and softer.
    float lift = v_lift;
    vec2 drop = v_down * (2.5 * k + lift * 0.45);
    vec2 p = v_local - drop;
    float spread = 1.0 + lift * 0.03;
    // Held up, it reads darker against the felt than a card lying on it -
    // without it, on a dark cloth, a picked-up card's shadow all but vanishes.
    float fade = v_layers.w * (1.0 + 0.5 * min(1.0, lift / 20.0)) / (1.0 + lift * 0.006);
    float a1 = shadowLayer(p, half_, radius, 3.8 * k * spread, 0.10, aa + 1.6 * k * spread);
    float a2 = shadowLayer(p, half_, radius, 2.2 * k * spread, 0.13, aa + 1.0 * k * spread);
    float a3 = shadowLayer(p, half_, radius, 1.0 * k * spread, 0.16, aa + 0.6 * k * spread);
    // A card in the air - picked up, mid-throw - also casts a wide, soft
    // penumbra, which is most of what says "above the table". Nothing at
    // rest: a card lying on the felt looks as it always has.
    float a4 = lift > 0.0
      ? shadowLayer(p, half_, radius, 6.0 * k * spread, 0.2 * min(1.0, lift / 18.0), aa + 4.5 * k * spread)
      : 0.0;
    shadow = (1.0 - (1.0 - a1) * (1.0 - a2) * (1.0 - a3) * (1.0 - a4)) * fade;
    // Faded out before the edge of the quad, so it never ends in a line.
    vec2 room = half_ + v_margin - abs(v_local);
    shadow *= clamp(min(room.x, room.y) / max(1.0, v_margin * 0.25), 0.0, 1.0);
  }

  float alpha = card.a + shadow * (1.0 - card.a);
  colour = vec4(card.rgb, alpha) * v_alpha;
  if (colour.a <= 0.002) discard;
}
`;

// Solid chips have a program of their own: the same instances, the same
// attributes, drawn where they fall in the back-to-front order (the renderer
// switches program between runs of cards and runs of chips). Folded into the
// cards' program, the ray-casting made every card's pixel dearer - three times
// on a software GPU, and in registers on a phone's - even on a table with no
// chips on it.
export const CHIP_VERTEX = /* glsl */ `#version 300 es
precision highp float;
${PROJECT}
layout(location = 0) in vec2 a_grid;
layout(location = 1) in vec4 i_place;   // x, y, z, angle (rad)
layout(location = 2) in vec4 i_pose;    // tilt, turn, bow, alpha
layout(location = 3) in vec4 i_size;    // width, height, radius, margin
layout(location = 4) in vec4 i_front;   // uv rect of the side facing the camera
layout(location = 5) in vec4 i_back;    // uv rect of the side facing away
layout(location = 6) in vec4 i_layers;  // front layer, back layer, kind, shadow
layout(location = 7) in vec4 i_edge;    // front edge rgb, back edge rgb, their widths
layout(location = 8) in vec4 i_tint;    // tint rgb, extra lens, a shadow's lift, shine

out vec2 v_local;
flat out vec4 v_front;
flat out vec4 v_back;
flat out vec4 v_layers;
flat out vec4 v_size;
flat out vec4 v_edge;
flat out vec3 v_tint;
flat out float v_alpha;
flat out float v_lift;
flat out float v_margin;
flat out vec2 v_down;
flat out vec3 v_normal;  // the front's normal, on the board
// The same in the card's own frame - how it is tipped and rolled - and, in w,
// how much it shines. One vector rather than two: varyings are few on a phone.
flat out vec4 v_lean;

vec3 rgb(float packed) {
  return vec3(floor(packed / 65536.0), mod(floor(packed / 256.0), 256.0), mod(packed, 256.0)) / 255.0;
}

// A solid chip (kind 3): a quad flat on the board round where the chip shows,
// seen at the chips' own angle (see chipLook in pieces/piece-paint.ts). The
// table is drawn from straight above; a chip alone is drawn as if from
// i_size.z radians above the table, from the bottom of the board - so a stack
// rises up the screen and its edges show. Its anchor (i_place.xy) is the
// point on the table under it; its centre is i_place.z + half its thickness
// above that, which the fragment shader finds by casting a ray per pixel.
void main() {
  float r = i_size.x * 0.5;
  float t = i_size.y;
  float e = i_size.z;
  float s = sin(e), c = cos(e);
  float z = max(0.0, i_place.z);
  float reach = sqrt(r * r + t * t * 0.25);
  float centre = -(z + t * 0.5) * c;
  float m = i_size.w;
  // Its shadow lies on the table under it, thrown down the board as it lifts.
  float drop = i_layers.w > 0.0 ? 1.5 + z * 0.45 : 0.0;
  float spread = i_layers.w > 0.0 ? r * (0.45 + min(z, 120.0) * 0.006) : 0.0;
  vec2 lo = vec2(-reach - m - spread - drop * 0.6, min(centre - reach, -r * s - spread) - m);
  vec2 hi = vec2(reach + m + spread + drop * 0.6, max(centre + reach, r * s + spread + drop) + m);
  vec2 local = mix(lo, hi, a_grid);
  vec2 at = mix(u_vanish, i_place.xy, u_local);
  gl_Position = projectAt(vec3(i_place.xy + local, 0.0), at, u_distance);
  v_local = local;
  v_front = i_front;
  v_back = i_back;
  v_layers = i_layers;
  v_size = i_size;
  // Its turn about the table's normal, its tilt and its turn - and its gloss.
  v_edge = vec4(i_place.w, i_pose.x, i_pose.y, i_tint.w);
  v_tint = rgb(i_tint.x);
  v_alpha = i_pose.w;
  v_lift = z;
  v_margin = m;
  v_down = vec2(0.0);
  v_normal = vec3(0.0, 0.0, 1.0);
  v_lean = vec4(0.0);
}

`;

export const CHIP_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
// 1: only the shadows, into the shadow mask (blended by MAX); 2: only the chips, over the mask laid down.
uniform float u_pass;
precision highp sampler2DArray;
uniform sampler2DArray u_atlas;
uniform float u_frontFacing; // 1 if the GPU's front face is the camera-facing one
uniform float u_additiveAlpha; // 1 where the page composites the canvas: see the sprite branch

in vec2 v_local;
flat in vec4 v_front;
flat in vec4 v_back;
flat in vec4 v_layers;
flat in vec4 v_size;
flat in vec4 v_edge;
flat in vec3 v_tint;
flat in float v_alpha;
flat in float v_lift;
flat in float v_margin;
flat in vec2 v_down;
flat in vec3 v_normal;
flat in vec4 v_lean;

out vec4 colour;

const vec3 LIGHT = vec3(-0.36, -0.48, 0.8);

// --- solid chips --------------------------------------------------------------
// A chip is a cylinder, and each pixel of its quad casts a ray along the
// chips' line of sight to find it: the face on a cap, the edge strip on the
// side. Anything about a chip that the instance carries (see chipVertex):
//   v_size  diameter, thickness, the view's elevation, margin
//   v_edge  turn about the table's normal, tilt, turn, gloss
//   v_lift  how high its bottom is off the table
//   v_front the face's picture; v_back the edge strip's (round, then up)

mat3 chipRotation() {
  float ca = cos(v_edge.x), sa = sin(v_edge.x);
  float ct = cos(v_edge.y), st = sin(v_edge.y);
  float cy = cos(v_edge.z), sy = sin(v_edge.z);
  // Ry(turn), then Rx(tilt), then Rz(angle): as a card is posed. Column-major.
  mat3 ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, ct, st, 0.0, -st, ct);
  mat3 rz = mat3(ca, sa, 0.0, -sa, ca, 0.0, 0.0, 0.0, 1.0);
  return rz * rx * ry;
}

// The chip seen at screen offset q from its anchor: premultiplied colour, or nothing.
vec4 chipAt(vec2 q, mat3 m, float layerFace, float layerEdge) {
  float e = v_size.z;
  float s = sin(e), c = cos(e);
  float r = v_size.x * 0.5;
  float h = v_size.y * 0.5;
  vec3 toward = vec3(0.0, c, s);               // from the table towards the eye
  vec3 origin = vec3(q.x, q.y / s, 0.0);        // where the ray meets the table
  vec3 centre = vec3(0.0, 0.0, v_lift + h);
  mat3 inv = transpose(m);
  vec3 o = inv * (origin - centre);
  vec3 d = inv * toward;
  float best = -1e9;
  vec3 n = vec3(0.0);
  vec3 p = vec3(0.0);
  // The two caps.
  if (abs(d.z) > 1e-5) {
    for (int k = 0; k < 2; k++) {
      float side = k == 0 ? 1.0 : -1.0;
      float l = (side * h - o.z) / d.z;
      vec3 at = o + d * l;
      if (dot(at.xy, at.xy) <= r * r && l > best) { best = l; p = at; n = vec3(0.0, 0.0, side); }
    }
  }
  // The edge: the nearer root is the larger one, towards the eye.
  float a = dot(d.xy, d.xy);
  if (a > 1e-6) {
    float b = dot(o.xy, d.xy);
    float cc = dot(o.xy, o.xy) - r * r;
    float disc = b * b - a * cc;
    if (disc >= 0.0) {
      float l = (-b + sqrt(disc)) / a;
      vec3 at = o + d * l;
      if (abs(at.z) <= h && l > best) { best = l; p = at; n = vec3(at.xy / r, 0.0); }
    }
  }
  if (best < -1e8) return vec4(0.0);

  vec4 texel;
  float rim = 0.0;
  if (n.z != 0.0) {
    // A cap: the face, the bottom one mirrored so it reads the right way over.
    vec2 f = vec2(p.x * n.z, p.y) / r * 0.5 + 0.5;
    vec2 uv = mix(v_front.xy, v_front.zw, clamp(f, 0.0, 1.0));
    texel = textureLod(u_atlas, vec3(uv, layerFace), 0.0);
    rim = smoothstep(0.9, 1.0, length(p.xy) / r);
  } else {
    float u = atan(p.y, p.x) / 6.2831853 + 0.5;
    float v = 0.5 - p.z / (2.0 * h);
    vec2 uv = mix(v_back.xy, v_back.zw, vec2(u, clamp(v, 0.0, 1.0)));
    texel = textureLod(u_atlas, vec3(uv, layerEdge), 0.0);
    rim = smoothstep(0.55, 1.0, abs(p.z) / h);
  }
  vec3 normal = normalize(m * n);
  vec3 light = normalize(LIGHT);
  float lambert = max(dot(normal, light), 0.0);
  // Clay, not paper: a broad soft light, the edge in its own shade, and a
  // rounded rim catching a little more light where the cap meets the edge.
  float shade = 0.58 + 0.42 * lambert;
  shade *= 1.0 - 0.1 * rim;
  vec3 half_ = normalize(light + toward);
  float spec = pow(clamp(dot(normal, half_), 1e-4, 1.0), 28.0) * (0.12 + 0.35 * v_edge.w);
  vec3 lit = texel.rgb * shade * v_tint + vec3(spec + rim * 0.05) * texel.a;
  return vec4(min(lit, vec3(texel.a)), texel.a);
}

// Its shadow on the table, under where it lies or falls.
float chipShadow(vec2 q) {
  float e = v_size.z;
  float s = sin(e);
  float r = v_size.x * 0.5;
  float z = v_lift;
  vec2 drop = vec2(0.6, 1.0) * (1.5 + z * 0.45);
  vec2 radii = vec2(r, r * s) * (1.04 + min(z, 120.0) * 0.006);
  // Softer the higher it is, but never past the quad round it.
  float soft = min(0.08 + z * 0.004, 0.35);
  float k = length((q - drop) / radii);
  float wide = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, k)) * 0.32;
  // Pressed close to the table, a darker line where it touches.
  float near = 1.0 - smoothstep(0.0, 6.0, z);
  float contact = (1.0 - smoothstep(0.92, 1.06, length((q - vec2(0.3, 0.6)) / vec2(r, r * s)))) * 0.3 * near;
  return max(wide / (1.0 + z * 0.008), contact) * v_layers.w;
}

void main() {
  if (u_pass < 1.5) {
    // A shadow is as dark as the darkest shadow over a place - never darker for being cast twice.
    float s = v_layers.w > 0.0 ? chipShadow(v_local) * v_alpha : 0.0;
    if (s <= 0.002) discard;
    colour = vec4(0.0, 0.0, 0.0, s);
    return;
  }
  mat3 m = chipRotation();
  // Four rays a pixel, in a rotated grid: the round edge stays smooth.
  vec2 px = fwidth(v_local);
  vec4 sum = vec4(0.0);
  sum += chipAt(v_local + px * vec2(-0.125, -0.375), m, v_layers.x, v_layers.y);
  sum += chipAt(v_local + px * vec2(0.375, -0.125), m, v_layers.x, v_layers.y);
  sum += chipAt(v_local + px * vec2(0.125, 0.375), m, v_layers.x, v_layers.y);
  sum += chipAt(v_local + px * vec2(-0.375, 0.125), m, v_layers.x, v_layers.y);
  vec4 chip = sum * 0.25;
  colour = chip * v_alpha;
  if (colour.a <= 0.002) discard;
}

`;

// The trail: one full-board picture that cards are stamped into and never
// rubbed out, drawn under everything else (see Trail in scene/trail.ts).
export const TRAIL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
out vec2 v_uv;
void main() {
  v_uv = a_corner;
  gl_Position = vec4(a_corner * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const TRAIL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_trail;
uniform float u_alpha;
in vec2 v_uv;
out vec4 colour;
void main() {
  colour = texture(u_trail, v_uv) * u_alpha;
}
`;
