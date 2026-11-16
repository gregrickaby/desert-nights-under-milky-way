//#include common.wgsl
// gpu culling: tests every instance against the camera and flashlight frusta, picks the terrain and cholla levels
// of detail, the joshua wood and leaf levels, and appends visible instances to per-slot lists that the indirect draws read. a cholla joint goes
// into its mesh slot and, close enough, into the spine slot for its distance too.
// args holds 5 u32 per draw (index count, instance count, first index, base vertex, first instance):
// list 0 is the camera, list 1 the flashlight.

struct Slot { indexCount: u32, firstIndex: u32, baseVertex: i32, radius: f32 }

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> inst: array<Instance>;
@group(0) @binding(2) var<storage, read> slots: array<Slot>;
@group(0) @binding(3) var<storage, read_write> args: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> vis: array<u32>;

// visible-list capacity per slot, a multiple of 64 so each list starts on a 256-byte boundary
override CAP: u32 = 4096u;

fn append(list: u32, slot: u32, i: u32) {
  let d = list * NSLOT + slot;
  let k = atomicAdd(&args[d * 5u + 1u], 1u);
  if (k < CAP) { vis[d * CAP + k] = i; }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= arrayLength(&inst)) { return; }
  let I = inst[i];
  var c: vec3f;
  var r: f32;
  var slot: u32;
  if (I.kind == KIND_TERRAIN) {
    let h = I.scale * 0.5;
    c = vec3f(I.pos.x + h, 0.5 * (I.rot.x + I.rot.y), I.pos.z + h);
    let hy = 0.5 * (I.rot.y - I.rot.x) + SKIRT;
    r = sqrt(2.0 * h * h + hy * hy);
    // level of detail by distance to the nearest point of the chunk
    let dist = max(distance(c.xz, F.camPos.xz) - h * 1.4142, 0.0);
    slot = select(select(2u, 1u, dist < LOD2), 0u, dist < LOD1);
  } else {
    c = I.pos;
    r = slots[I.kind].radius * I.scale;
    slot = I.kind;
  }
  // cholla joints: the smooth mesh beyond the mesh distance, and spines at a density chosen by distance
  var spine = 0u;
  var spineShadow = 0u;
  if (I.kind >= JOINT0 && I.kind < JOINT0 + NJOINT) {
    let dist = distance(c, F.camPos.xyz);
    if (dist > CHOLLA_MESH_LOD) { slot += NJOINT; }
    // one spine slot per density level and joint shape
    let lod = select(select(select(3u, 2u, dist < CHOLLA_SPINE_LOD.z), 1u, dist < CHOLLA_SPINE_LOD.y), 0u, dist < CHOLLA_SPINE_LOD.x);
    spine = select(0u, SPINE0 + lod * NJOINT + I.kind - JOINT0, lod < 3u);
    // shadows take the lowest density, widened to the same cover, and only within the mid distance:
    // beyond it a spine is far thinner than a shadow texel
    spineShadow = select(0u, SPINE0 + 2u * NJOINT + I.kind - JOINT0, lod < 2u);
  }
  // joshua wood: the far mesh beyond the mesh distance
  if (I.kind >= JOSHUA0 && I.kind < JOSHUA0 + NJT) {
    if (distance(c, F.camPos.xyz) > JOSHUA_MESH_LOD) { slot += NJT; }
  }
  // the owl's body and head: the far meshes past its distance
  if (I.kind == OWL_BODY || I.kind == OWL_HEAD) {
    if (distance(c, F.camPos.xyz) > OWL_LOD) { slot += 2u; }
  }
  // leaf rosettes: one slot per density; shadows never take the full density
  var shadowSlot = slot;
  if (I.kind == LEAF0) {
    let dist = distance(c, F.camPos.xyz);
    let lod = select(select(2u, 1u, dist < LEAF_LOD.y), 0u, dist < LEAF_LOD.x);
    slot = LEAF0 + lod;
    shadowSlot = LEAF0 + max(lod, 1u);
  }
  // grass and brush tufts: one slot per density, none past the far distance; shadows take the middle density
  // and only within its distance
  var drop = false;
  var noShadow = false;
  if (I.kind == GRASS0) {
    let dist = distance(c, F.camPos.xyz);
    let lod = select(select(2u, 1u, dist < GRASS_LOD.y), 0u, dist < GRASS_LOD.x);
    slot = GRASS0 + lod;
    shadowSlot = GRASS0 + 1u;
    drop = dist > GRASS_FAR;
    noShadow = lod == 2u;
  }
  if (drop) { return; }
  var inCam = true;
  for (var k = 0; k < 6; k++) { inCam = inCam && dot(F.planes[k].xyz, c) + F.planes[k].w >= -r; }
  if (inCam) {
    append(0u, slot, i);
    if (spine != 0u) { append(0u, spine, i); }
  }
  if (F.lightPos.w > 0.5 && !noShadow) {
    var inLight = true;
    for (var k = 0; k < 6; k++) { inLight = inLight && dot(F.lplanes[k].xyz, c) + F.lplanes[k].w >= -r; }
    if (inLight) {
      append(1u, shadowSlot, i);
      if (spineShadow != 0u) { append(1u, spineShadow, i); }
    }
  }
}
