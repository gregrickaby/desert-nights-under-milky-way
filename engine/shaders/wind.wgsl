// the one wind shared by every plant that moves. WIND_DIR, WIND_SPEED and WIND_GUST come from the world layout.

// gust strength in 0..1 at a place and time: slow swells carried downwind at the wind speed
fn windGust(xz: vec2f, t: f32) -> f32 {
  let s = dot(xz, WIND_DIR) - WIND_SPEED * t;
  let c = dot(xz, vec2f(-WIND_DIR.y, WIND_DIR.x));
  let g = 0.5 + 0.3 * sin(s * 0.09 + 0.4 * sin(c * 0.05)) + 0.2 * sin(s * 0.23 + c * 0.07 + 1.3);
  return clamp(mix(1.0 - WIND_GUST, 1.0, g), 0.0, 1.0);
}

// how far the free end of a plant part at p moves, per metre of its length: a lean downwind, a sway along it
// and a flutter across it. h in 0..1 sets the part's own phase and rate; stiff 1 is a stiff yucca leaf.
fn windBend(p: vec3f, h: f32, t: f32, stiff: f32) -> vec3f {
  let g = windGust(p.xz, t);
  let w = vec3f(WIND_DIR.x, 0.0, WIND_DIR.y);
  let x = vec3f(-WIND_DIR.y, 0.0, WIND_DIR.x);
  let sway = sin(t * (2.1 + h * 0.8) + h * 6.2831853 + dot(p.xz, vec2f(0.7, 0.3)));
  let flutter = sin(t * (7.3 + h * 3.0) + h * 17.0);
  return (w * g * (0.6 + 0.4 * sway) + x * 0.25 * g * flutter) * (WIND_SPEED * WIND_SPEED * 0.004 / stiff);
}
