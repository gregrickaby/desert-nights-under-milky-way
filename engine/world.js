import { skyWgslConsts } from './sky.js';
import { MAXA, SPA } from './cholla.js';

// the world layout, defined once. js uses these numbers directly and every shader gets them as wgsl constants,
// so collision, placement and rendering agree.

export const WORLD = {
  // terrain square, metres, centred on the start
  size: 2048,
  // height map texels per side (1 m per texel)
  hres: 2048,
  // terrain chunk side, metres; chunks are the culling unit
  chunk: 32,
  // camera distance where terrain drops to the next level of detail
  lod1: 160,
  lod2: 450,
  // skirts hide cracks between neighbouring levels of detail
  skirt: 8,
};

// draw slots: three terrain levels of detail, the test meshes, the cholla joint shapes, the joshua tree
// shapes and the owl's body and head at full detail and far away, then the cholla spines at three densities, one slot per joint shape in
// each, the joshua leaf rosettes at three densities and the grass and brush tufts at three densities. spine,
// leaf and tuft slots draw no mesh: their vertices are built in the vertex shader.
export const SLOT = {
  terrain0: 0, terrain1: 1, terrain2: 2, sphere: 3, box: 4, cylinder: 5,
  joint0: 6, joint1: 7, joint2: 8, joint3: 9, jointLo0: 10, jointLo1: 11, jointLo2: 12, jointLo3: 13,
  joshua0: 14, joshua1: 15, joshua2: 16, joshua3: 17, joshuaLo0: 18, joshuaLo1: 19, joshuaLo2: 20, joshuaLo3: 21,
  owlBody: 22, owlHead: 23, owlBodyLo: 24, owlHeadLo: 25,
  spineHi0: 26, spineHi1: 27, spineHi2: 28, spineHi3: 29, spineMid0: 30, spineMid1: 31, spineMid2: 32, spineMid3: 33,
  spineLo0: 34, spineLo1: 35, spineLo2: 36, spineLo3: 37,
  leafHi: 38, leafMid: 39, leafLo: 40, grassHi: 41, grassMid: 42, grassLo: 43,
};
export const NSLOT = 44;
export const NJOINT_SLOTS = 4;
export const NJOSHUA_SLOTS = 4;
// slots below this one draw meshes
export const SPINE0 = SLOT.spineHi0;
// the first leaf slot; spine slots run from SPINE0 up to it
export const LEAF0 = SLOT.leafHi;
// the first tuft slot; leaf slots run from LEAF0 up to it
export const GRASS0 = SLOT.grassHi;
// the cholla's levels of detail by camera distance, metres: the tubercled joint mesh, then spines at full
// density, a third and an eighth, and none past the last
export const CHOLLA = { meshLod: 8, spine: [4, 12, 40] };
// the joshua tree: the far wood mesh past meshLod metres; leaves per rosette, rows along each leaf and the
// distances where each leaf density ends (the last one runs out to the horizon)
export const JOSHUA = { meshLod: 35, leaves: [360, 150, 60], rows: [5, 4, 3], leafLod: [12, 40] };
// the great horned owl: the neck pivot the head turns on, an eye's centre (x mirrored) and radius, in model
// metres; the distance where both parts drop to the far mesh; the joshua shape it perches in; how far the head
// turns either way from the body, radians; and the orange-red of its eyeshine
export const OWL = { pivot: [0, 0.335, -0.006], eye: [0.036, 0.413, 0.034, 0.0175], lod: 18, shape: 1, turn: 2.3, pitch: 0.6, shine: [1, 0.5, 0.14] };
// grass and brush tufts: blades per tuft at each density (no more than the leaves per rosette, whose indices
// they share), the distances where each density ends, where tufts are gone, and the bounding radius at scale 1
export const GRASS = { blades: [96, 40, 16], lod: [8, 25], far: 60, radius: 1.5 };
// joshua bark plates: width in metres, length over width, and the u above which the plate count around a branch
// is packed (the count stays below it)
export const BARK_UV = { cell: 0.06, aspect: 1.6, wrap: 64 };
// one wind for every plant: the direction it blows towards (x, z), mean speed in m/s, and gust strength
export const WIND = { dir: [0.8, -0.6], speed: 3, gust: 0.6 };
// quads per chunk side for each terrain level
export const TERRAIN_QUADS = [32, 16, 8];

export const wgslConsts = () => [
  `const WORLD_SIZE: f32 = ${WORLD.size.toFixed(1)};`,
  `const HRES: f32 = ${WORLD.hres.toFixed(1)};`,
  `const CHUNK: f32 = ${WORLD.chunk.toFixed(1)};`,
  `const LOD1: f32 = ${WORLD.lod1.toFixed(1)};`,
  `const LOD2: f32 = ${WORLD.lod2.toFixed(1)};`,
  `const SKIRT: f32 = ${WORLD.skirt.toFixed(1)};`,
  `const NSLOT: u32 = ${NSLOT}u;`,
  `const KIND_TERRAIN: u32 = ${SLOT.terrain0}u;`,
  `const JOINT0: u32 = ${SLOT.joint0}u;`,
  `const NJOINT: u32 = ${NJOINT_SLOTS}u;`,
  `const SPINE0: u32 = ${SPINE0}u;`,
  `const MAXA: u32 = ${MAXA}u;`,
  `const SPA: u32 = ${SPA}u;`,
  `const CHOLLA_MESH_LOD: f32 = ${CHOLLA.meshLod.toFixed(1)};`,
  `const CHOLLA_SPINE_LOD: vec3f = vec3f(${CHOLLA.spine.map((d) => d.toFixed(1)).join(', ')});`,
  `const JOSHUA0: u32 = ${SLOT.joshua0}u;`,
  `const NJT: u32 = ${NJOSHUA_SLOTS}u;`,
  `const LEAF0: u32 = ${LEAF0}u;`,
  `const GRASS0: u32 = ${GRASS0}u;`,
  `const GRASS_N: vec3u = vec3u(${GRASS.blades.map((n) => n + 'u').join(', ')});`,
  `const GRASS_LOD: vec2f = vec2f(${GRASS.lod.map((d) => d.toFixed(1)).join(', ')});`,
  `const GRASS_FAR: f32 = ${GRASS.far.toFixed(1)};`,
  `const BARK_ASPECT: f32 = ${BARK_UV.aspect.toFixed(2)};`,
  `const BARK_WRAP: f32 = ${BARK_UV.wrap.toFixed(1)};`,
  `const OWL_BODY: u32 = ${SLOT.owlBody}u;`,
  `const OWL_HEAD: u32 = ${SLOT.owlHead}u;`,
  `const OWL_LOD: f32 = ${OWL.lod.toFixed(1)};`,
  `const OWL_PIVOT: vec3f = vec3f(${OWL.pivot.map((d) => d.toFixed(4)).join(', ')});`,
  `const OWL_EYE: vec4f = vec4f(${OWL.eye.map((d) => d.toFixed(4)).join(', ')});`,
  `const OWL_SHINE: vec3f = vec3f(${OWL.shine.map((d) => d.toFixed(3)).join(', ')});`,
  `const JOSHUA_MESH_LOD: f32 = ${JOSHUA.meshLod.toFixed(1)};`,
  `const LEAF_N: vec3u = vec3u(${JOSHUA.leaves.map((n) => n + 'u').join(', ')});`,
  `const LEAF_ROWS: vec3u = vec3u(${JOSHUA.rows.map((n) => n + 'u').join(', ')});`,
  `const LEAF_LOD: vec2f = vec2f(${JOSHUA.leafLod.map((d) => d.toFixed(1)).join(', ')});`,
  `const WIND_DIR: vec2f = vec2f(${WIND.dir.map((d) => (d / Math.hypot(...WIND.dir)).toFixed(6)).join(', ')});`,
  `const WIND_SPEED: f32 = ${WIND.speed.toFixed(2)};`,
  `const WIND_GUST: f32 = ${WIND.gust.toFixed(2)};`,
  '',
].join('\n') + skyWgslConsts();

// bilinear height from the baked height map, the same lookup as heightAt() in height.wgsl
export const heightAt = (H, x, z) => {
  const n = WORLD.hres;
  let tx = (x / WORLD.size + 0.5) * n - 0.5, tz = (z / WORLD.size + 0.5) * n - 0.5;
  const ix = Math.floor(tx), iz = Math.floor(tz), fx = tx - ix, fz = tz - iz;
  const x0 = Math.min(Math.max(ix, 0), n - 1), x1 = Math.min(Math.max(ix + 1, 0), n - 1);
  const z0 = Math.min(Math.max(iz, 0), n - 1), z1 = Math.min(Math.max(iz + 1, 0), n - 1);
  const a = H[z0 * n + x0], b = H[z0 * n + x1], c = H[z1 * n + x0], d = H[z1 * n + x1];
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fz;
};
