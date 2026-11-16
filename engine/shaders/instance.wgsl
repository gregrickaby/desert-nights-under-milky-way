//#include common.wgsl
//#include height.wgsl
// the vertex side shared by the g-buffer and shadow passes. each draw binds its slot's visible list
// with a dynamic offset, so instance_index walks that list.

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<Instance>;
@group(0) @binding(2) var<storage, read> vis: array<u32>;
@group(0) @binding(3) var hmap: texture_2d<f32>;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @builtin(instance_index) ii: u32,
}

// wp this frame and pwp last frame, in world space; mp in the model's own space
struct World { wp: vec3f, pwp: vec3f, mp: vec3f, n: vec3f, uv: vec2f, id: u32 }

// turns v about +y by angle a
fn yawRot(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
}

// tips v about +x by angle a, so a positive a lifts +z up
fn pitchRot(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(v.x, c * v.y + s * v.z, c * v.z - s * v.y);
}

// the owl's breath, 0 at the bottom of an out-breath and 1 full, one every 2.4 s
fn owlBreath(t: f32) -> f32 {
  return 0.5 + 0.5 * sin(t * 2.618);
}

// one ruffle at a random moment in every 14 s: the feathers lift and settle (x) while the body gives a quick
// damped shake about +y (y) and settles a little lower on the perch (z)
fn owlRuffle(t: f32) -> vec3f {
  let n = floor(t / 14.0);
  let x = t - n * 14.0 - 1.0 - 10.0 * hash21(vec2f(n, 7.0));
  if (x < 0.0 || x > 1.6) { return vec3f(0.0); }
  let puff = smoothstep(0.0, 0.25, x) * (1.0 - smoothstep(0.6, 1.6, x));
  let shake = sin(x * 44.0) * 0.06 * exp(-3.0 * x) * smoothstep(0.0, 0.05, x);
  let bob = smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(0.5, 1.4, x));
  return vec3f(puff, shake, bob);
}

// moves a point of the owl, in body space with the feet at the origin, by its breath and ruffle at time t.
// the chest swells about the body's axis, the feathers stand off along the normal except on the eyes, beak
// and talons and less on the head, so the face keeps clear of the eyes, and the shake twists everything above the feet
fn owlMove(p: vec3f, n: vec3f, part: f32, t: f32) -> vec3f {
  let r = owlRuffle(t);
  let chest = smoothstep(0.05, 0.15, p.y) * smoothstep(0.4, 0.28, p.y);
  let k = 1.0 + 0.028 * owlBreath(t) * chest;
  var q = vec3f(p.x * k, p.y, -0.012 + (p.z + 0.012) * k);
  let soft = select(1.0, 0.0, part > 1.5 && part < 4.5);
  let ripple = 0.5 + 0.5 * sin(p.x * 35.0 + p.y * 28.0) * sin(p.z * 30.0 + p.y * 22.0);
  let face = 1.0 - 0.75 * smoothstep(0.35, 0.39, p.y);
  q += n * (0.0045 * r.x * (0.6 + 0.8 * ripple) * soft * face);
  let up = smoothstep(0.0, 0.3, p.y);
  q = yawRot(q, r.y * up);
  q.y -= 0.006 * r.z * up;
  return q;
}

// terrain grid vertices have xz in 0..1 across the chunk and y = -1 on the skirt
fn toWorld(v: VIn) -> World {
  let id = vis[v.ii];
  let I = inst[id];
  var w: World;
  w.id = id;
  w.uv = v.uv;
  if (I.kind == KIND_TERRAIN) {
    let xz = I.pos.xz + v.pos.xz * I.scale;
    let h = heightAt(xz) - select(0.0, SKIRT, v.pos.y < 0.0);
    w.wp = vec3f(xz.x, h, xz.y);
    w.n = vec3f(0.0, 1.0, 0.0);
    w.pwp = w.wp;
    w.mp = w.wp;
  } else if (I.kind == OWL_BODY || I.kind == OWL_HEAD) {
    // the head turns on the neck by (yaw, pitch) packed as halves in extra.y this frame and extra.x last frame.
    // both parts then breathe and ruffle in body space; mp stays still so the plumage doesn't swim
    let head = I.kind == OWL_HEAD;
    let feet = I.pos - select(vec3f(0.0), qrot(I.rot, OWL_PIVOT * I.scale), head);
    let t = F.camPos.w;
    let a = unpack2x16float(bitcast<u32>(I.extra.y)) - vec2f(0.0, 4.0);
    let b = unpack2x16float(bitcast<u32>(I.extra.x)) - vec2f(0.0, 4.0);
    var p = v.pos;
    var pp = v.pos;
    var n = v.nrm;
    if (head) {
      p = yawRot(pitchRot(v.pos, a.y), a.x) + OWL_PIVOT;
      pp = yawRot(pitchRot(v.pos, b.y), b.x) + OWL_PIVOT;
      n = yawRot(pitchRot(v.nrm, a.y), a.x);
    }
    w.wp = feet + qrot(I.rot, owlMove(p, n, v.uv.x, t) * I.scale);
    w.pwp = feet + qrot(I.rot, owlMove(pp, n, v.uv.x, t - F.params2.x) * I.scale);
    w.n = qrot(I.rot, yawRot(n, owlRuffle(t).y * smoothstep(0.0, 0.3, p.y)));
    w.mp = select(v.pos, v.pos + OWL_PIVOT, head);
  } else {
    w.wp = I.pos + qrot(I.rot, v.pos * I.scale);
    w.n = qrot(I.rot, v.nrm);
    w.pwp = w.wp;
    w.mp = v.pos;
  }
  return w;
}
