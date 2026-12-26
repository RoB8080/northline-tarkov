use super::Image;
pub struct Tile<'a> {
    pub im: &'a Image,
    pub x: usize,
    pub y: usize,
    pub w: usize,
    pub h: usize,
    pub step: usize,
}
fn gray(c: [f32; 3]) -> f32 {
    c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114
}
fn area(a: &[[f32; 3]], n: usize, m: usize) -> Vec<[f32; 3]> {
    let mut dst = vec![[0.; 3]; m * m];
    for i in 0..n {
        for j in 0..n {
            for y in i * m / n..=(i * m + m - 1) / n {
                for x in j * m / n..=(j * m + m - 1) / n {
                    let overlap = |u: usize, v: usize| {
                        ((u * m + m).min(v * n + n) - (u * m).max(v * n)) as f32 / n as f32
                    };
                    let weight = overlap(i, y) * overlap(j, x);
                    for k in 0..3 {
                        dst[y * m + x][k] += a[i * n + j][k] * weight
                    }
                }
            }
        }
    }
    dst
}
fn append(out: &mut Vec<f32>, mut v: Vec<f32>, weight: f32) {
    let factor = weight / (v.iter().map(|x| x * x).sum::<f32>().sqrt() + 1e-6);
    v.iter_mut().for_each(|x| *x *= factor);
    out.extend(v)
}
impl Tile<'_> {
    fn sample(&self, u: f32, v: f32) -> [f32; 3] {
        let x = u.clamp(0., (self.w - 1) as f32);
        let y = v.clamp(0., (self.h - 1) as f32);
        let i = x as usize;
        let j = y as usize;
        let a = x - i as f32;
        let b = y - j as f32;
        let p = |dx: usize, dy: usize| {
            self.im.at(
                self.x + (i + dx).min(self.w - 1),
                self.y + (j + dy).min(self.h - 1),
            )
        };
        let l = p(0, 0);
        let r = p(1, 0);
        let ll = p(0, 1);
        let rr = p(1, 1);
        std::array::from_fn(|k| {
            ((1. - a) * l[k] as f32 + a * r[k] as f32) * (1. - b)
                + ((1. - a) * ll[k] as f32 + a * rr[k] as f32) * b
        })
    }
    pub fn describe(&self, tensor: &mut Vec<f32>) -> Vec<f32> {
        let start = tensor.len();
        let embed = tensor.capacity() > 0;
        if embed {
            tensor.resize(start + 3 * 96 * 96, 0.);
        }
        let pos = |n: usize, j: usize| {
            let b = (n / 23).max(1);
            b as f32 + (j as f32 + 0.5) * (n - 2 * b) as f32 / 96. - 0.5
        };
        let mut a = vec![[0.; 3]; 24 * 24];
        for y in 0..96 {
            for x in 0..96 {
                let c = if y >= 76 || (y < 20 && x >= 32) {
                    [35.; 3]
                } else {
                    self.sample(pos(self.w, x), pos(self.h, y))
                };
                for k in 0..3 {
                    if embed {
                        tensor[start + (k * 96 + y) * 96 + x] =
                            (c[k] / 255. - [0.485, 0.456, 0.406][k]) / [0.229, 0.224, 0.225][k];
                    }
                    a[y / 4 * 24 + x / 4][k] += c[k] / 16.;
                }
            }
        }
        let g: Vec<_> = a.iter().copied().map(gray).collect();
        let mut hist = vec![0f32; 48];
        for &[r, g, b] in &a {
            let hi = r.max(g).max(b);
            let lo = r.min(g).min(b);
            let d = hi - lo;
            let hue = if d < 0.5 {
                0.
            } else if hi == r {
                ((g - b) / d).rem_euclid(6.)
            } else if hi == g {
                2. + (b - r) / d
            } else {
                4. + (r - g) / d
            };
            hist[((hue * 2.) as usize % 12) * 4 + ((d * 4. / hi.max(1.)) as usize).min(3)] += 1.;
        }
        let mut grad = vec![];
        for i in 0..576i32 {
            let px = |x: i32, y: i32| {
                g[((i / 24 + y).clamp(0, 23) * 24 + (i % 24 + x).clamp(0, 23)) as usize]
            };
            let d = |x, y| px(x, y) - px(-x, -y);
            let dx = d(1, 1) + 2. * d(1, 0) + d(1, -1);
            let dy = d(1, 1) + 2. * d(0, 1) + d(-1, 1);
            grad.push([(dx * dx + dy * dy).sqrt(); 3])
        }
        let mut f = vec![];
        let avg = g.iter().sum::<f32>() / 576.;
        append(&mut f, g.iter().map(|v| v - avg).collect(), 1.);
        append(
            &mut f,
            area(&a, 24, 10)
                .into_iter()
                .flat_map(|[r, g, b]| [b - 35., g - 35., r - 35.])
                .collect(),
            0.78,
        );
        append(
            &mut f,
            area(&grad, 24, 10).iter().map(|a| a[0]).collect(),
            0.38,
        );
        append(&mut f, hist.iter().map(|v| v.sqrt()).collect(), 0.26);
        f
    }
    pub fn fir(&self) -> f32 {
        // Normalized local contrast, sampled in 84-pixel canonical coordinates.
        let template = include_bytes!("fir.bin");
        let s = self.step as f32 / 84.;
        let mut best = 0f32;
        for shift in [0., 16.] {
            let mut tile = [0f32; 25 * 25];
            for j in 0..25 {
                for i in 0..25 {
                    let [r, g, b] = self.sample(
                        self.w as f32 + (i as f32 - 24.5) * s - 0.5,
                        self.h as f32 + (j as f32 - 22.5 - shift) * s - 0.5,
                    );
                    tile[j * 25 + i] = (0.5 * (r + g) + 0.12 * (r - b).max(0.)).min(178.);
                }
            }
            for dy in 1..=5 {
                for dx in 1..=5 {
                    let (mut dot, mut xx, mut yy) = (0., 0., 0.);
                    for j in 2..17 {
                        for i in 2..17 {
                            let k = j * 19 + i;
                            let q = (j + dy) * 25 + i + dx;
                            let a = template[k] as f32
                                - 0.25
                                    * (template[k - 2] as f32
                                        + template[k + 2] as f32
                                        + template[k - 38] as f32
                                        + template[k + 38] as f32);
                            let b = tile[q]
                                - 0.25 * (tile[q - 2] + tile[q + 2] + tile[q - 50] + tile[q + 50]);
                            dot += a * b;
                            xx += a * a;
                            yy += b * b
                        }
                    }
                    if yy > 11000. {
                        best = best.max(dot / (xx * yy + 1.).sqrt())
                    }
                }
            }
        }
        best
    }
    pub fn band(&self, bottom: bool, left: bool) -> Option<Vec<f32>> {
        let mut out = vec![0.; 128 * 48 * 3];
        let s = self.step as f32 / 84.;
        let h = if bottom { 18. } else { 19. };
        let y0 = if bottom {
            self.h as f32 - h * s
        } else {
            s * 1.5
        };
        let len = (self.w as f32 / s - 3.).min(if bottom { 64. } else { 138. }) as usize;
        let origin = if left {
            0.
        } else {
            self.w as f32 - s * (len + 2) as f32
        };
        let money = bottom
            && (0..len)
                .filter(|&u| {
                    (4..16).any(|j| {
                        let [r, g, b] = self.sample(origin + s * u as f32, y0 + j as f32 * s);
                        g > 98. && g > r + 12. && b < g * 0.65
                    })
                })
                .count()
                > 20;
        let mut l = len;
        let mut r = 0;
        for u in (0..len).rev() {
            let x = origin + s * u as f32;
            if (2..16).any(|j| {
                let c = self.sample(x, y0 + j as f32 * s);
                if money {
                    c[1] > 95. && c[1] > c[0] + 9. && c[2] < c[1] * 0.72
                } else {
                    gray(c)
                        > if bottom {
                            126.
                        } else if s < 1. {
                            99.
                        } else {
                            142.
                        }
                }
            }) {
                if r > 0 && l - u > 10 {
                    if left {
                        r = 0
                    } else {
                        break;
                    }
                }
                l = u;
                r = r.max(u + 1)
            }
        }
        if r <= l + 2 || (!left && r + 9 < len) || (left && l > 10) {
            return None;
        }
        let (y0, h) = if bottom && !money {
            let mut lo = 18;
            let mut hi = 0;
            for j in 1..17 {
                if (l..r).any(|u| self.sample(origin + s * u as f32, y0 + s * j as f32)[1] > 148.) {
                    lo = lo.min(j);
                    hi = hi.max(j)
                }
            }
            if hi >= lo + 6 {
                (y0 + (lo as f32 - 3.) * s, (hi + 7 - lo) as f32)
            } else {
                (y0, h)
            }
        } else {
            (y0, h)
        };
        let w = ((r - l + 5) as f32 * 48. / h).min(128.) as usize;
        for y in 0..48 {
            for x in 0..w {
                let px = origin
                    + s * (l as f32 - 2.)
                    + s * (x as f32 + 0.5) * (r - l + 5) as f32 / w as f32;
                let pixel = self.sample(px, y0 + s * (y as f32 + 0.5) * h / 48.);
                let c = if money {
                    ((pixel[1] - pixel[2]) * 1.55).clamp(0., 255.)
                } else if bottom && s < 1. {
                    ((pixel[1] - 70.) * 1.95 + 22.).clamp(0., 255.)
                } else if bottom {
                    pixel[1]
                } else if s < 1. {
                    ((gray(pixel) - 50.) * 2.35).clamp(0., 255.)
                } else {
                    gray(pixel)
                };
                for k in 0..3 {
                    out[(k * 48 + y) * 128 + x] = c / 127.5 - 1.
                }
            }
        }
        Some(out)
    }
}
