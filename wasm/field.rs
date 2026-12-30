// SPDX-License-Identifier: GPL-3.0-only
// Same ordered projection and f32 rounding as rim.mjs. No fast math.
/// Projects a single survey segment into the distance field.
///
/// # Safety
/// The host allocates a contiguous, aligned f32 grid, exclusively borrowed
/// for this call. It checks the inclusive rectangle against the grid size.
#[no_mangle]
pub unsafe extern "C" fn scan(
    ptr: *mut f32,
    width: usize,
    x0: f64,
    z0: f64,
    step: f64,
    a: f64,
    b: f64,
    dx: f64,
    dz: f64,
    len2: f64,
    left: usize,
    right: usize,
    top: usize,
    bottom: usize,
    limit: f64,
) {
    for j in top..=bottom {
        let v = z0 + j as f64 * step - b;
        for i in left..=right {
            let u = x0 + i as f64 * step - a;
            let t = ((u * dx + v * dz) / len2).clamp(0., 1.);
            let xx = u - t * dx;
            let zz = v - t * dz;
            let ds = xx * xx + zz * zz;
            let p = ptr.add(j * width + i);
            let near = (*p as f64) * 0.1;
            if ds > limit || ds >= near * near {
                continue;
            }
            let d = ds.sqrt() * 10.;
            if d < *p as f64 {
                *p = d as f32;
            }
        }
    }
}
