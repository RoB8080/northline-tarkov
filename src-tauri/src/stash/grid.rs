use super::Image;
#[derive(Debug, Clone, Copy)]
pub struct Grid {
    pub x: usize,
    pub y: usize,
    pub p: usize,
    pub cols: usize,
    pub rows: usize,
}
pub fn edge([r, g, b]: [u8; 3]) -> bool {
    let (r, g, b) = (r as i32, g as i32, b as i32);
    ((54..=110).contains(&b)
        && (6..=18).contains(&(b - r))
        && (4..=14).contains(&(g - r))
        && (b - g).abs() <= 7)
        || (r > 168 && r < 215 && g > 108 && g < 150 && b > 35 && b < 74)
}
fn corr(a: &[usize], p: usize) -> f64 {
    let mut sum = 0.;
    let mut ss = 0.;
    for i in 0..a.len() - p {
        let l = a[i] as f64;
        let r = a[i + p] as f64;
        sum += 2. * l * r;
        ss += l * l + r * r
    }
    sum / (ss + 1.)
}
pub fn manual(im: &Image, a: [usize; 6]) -> Option<Grid> {
    let [x, y, u, v, cols, rows] = a;
    if cols < 2 || rows < 2 || u <= x || v <= y || u > im.w || v > im.h {
        return None;
    }
    let (p, q) = ((u - x) as f64 / cols as f64, (v - y) as f64 / rows as f64);
    if (p - q).abs() > 1. || p < 16. {
        return None;
    }
    let p = ((p + q) * 0.5).round() as usize;
    (x + cols * p <= im.w && y + rows * p <= im.h).then_some(Grid {
        x,
        y,
        p,
        cols,
        rows,
    })
}
pub fn locate(im: &Image) -> Option<Grid> {
    let (w, h) = (im.w, im.h);
    let prior = h as f64 * 84. / 1440.;
    if prior < 16. || w < h / 2 {
        return None;
    }
    let mut xs = vec![0; w];
    let mut ys = vec![0; h];
    for (y, row) in im.rgb.chunks_exact(w * 3).enumerate() {
        for (x, p) in row.chunks_exact(3).enumerate() {
            if edge([p[0], p[1], p[2]]) {
                xs[x] += 1;
                ys[y] += 1
            }
        }
    }
    let score = |p: usize| {
        (corr(&xs, p) + corr(&ys, p)) * 0.7 + (corr(&xs, p * 2) + corr(&ys, p * 2)) * 0.3
            - 0.12 * (p as f64 / prior - 1.).abs()
    };
    let estimate = ((prior * 0.77) as usize..=(prior * 1.23) as usize)
        .max_by(|&a, &b| score(a).total_cmp(&score(b)))?;
    let period = if (estimate as f64 / prior - 1.).abs() > 0.13 {
        prior.round() as usize
    } else {
        estimate
    };
    let mut peaks: Vec<usize> = vec![];
    for x in 0..w {
        if xs[x] < h / 6 {
            continue;
        }
        if let Some(last) = peaks.last_mut() {
            if x - *last <= 4 {
                if xs[x] >= xs[*last] {
                    *last = x
                }
                continue;
            }
        }
        peaks.push(x)
    }
    let mut best = 0.;
    let mut grid = None;
    for (i, &x) in peaks.iter().enumerate() {
        let mut spans = vec![];
        let (mut start, mut last) = (0, 0);
        for y in 0..h {
            if edge(im.at(x, y)) {
                if y > last + 7 {
                    spans.push((start, last));
                    start = y
                }
                last = y
            }
        }
        spans.push((start, last));
        let (y, b) = spans.into_iter().max_by_key(|(a, b)| b - a)?;
        if b - y < period * 2 - 4 {
            continue;
        }
        for &u in &peaks[i + 1..] {
            let n = ((u - x) as f64 / period as f64).round() as usize;
            if n < 2 || n > 24 {
                continue;
            }
            let p = ((u - x) as f64 / n as f64).round() as usize;
            if p.abs_diff(period) > 2 || (x + n * p).abs_diff(u) > 3 || x + n * p > w {
                continue;
            }
            let full = b + 1 - y;
            let mut rows = full / p;
            if full % p >= p - 3 {
                rows += 1
            }
            if rows < 2 || y + p * rows > h {
                continue;
            }
            let v = (0..=n)
                .filter(|j| peaks.iter().any(|t| t.abs_diff(x + j * p) <= 3))
                .count();
            let hor = (0..=rows)
                .filter(|j| {
                    ((y + j * p).saturating_sub(2)..(y + j * p + 3).min(h))
                        .any(|t| ys[t] > n * p / 5)
                })
                .count();
            if v < 3 || hor < 2 {
                continue;
            }
            let strength = (xs[x].min(xs[u]) as f64 / full as f64).min(1.);
            let rank = (n * rows) as f64
                * strength
                * (1. + v as f64 / n as f64 + hor as f64 / rows as f64);
            if rank > best {
                let x = x + (u - x > n * p) as usize;
                let y = y + (full > rows * p + 1 && full <= rows * p + 4) as usize;
                if x + n * p <= w && y + rows * p <= h {
                    grid = Some(Grid {
                        x,
                        y,
                        p,
                        cols: n,
                        rows,
                    });
                    best = rank
                }
            }
        }
    }
    if let Some(g) = grid.as_mut() {
        // A scrolled viewport may start and end with partial cells. Vote in the fitted X span only.
        let mut votes = vec![0usize; g.p];
        for y in g.y..(g.y + (g.rows + 1) * g.p).min(h) {
            let count = (g.x..g.x + g.cols * g.p)
                .step_by(3)
                .filter(|x| divider(im.at(*x, y)))
                .count();
            if count * 15 > g.cols * g.p {
                votes[(y - g.y) % g.p] += count
            }
        }
        let p = g.p;
        let support = |i: usize| votes[i] + votes[(i + 1) % p] + votes[(i + p - 1) % p];
        let phase = (0..p).max_by_key(|i| support(*i)).unwrap();
        if phase > 3
            && phase + 3 < p
            && support(phase) > support(0) * 2
            && support(phase) > g.cols * p / 2
        {
            let end = g.y + g.rows * p;
            g.y += phase;
            g.rows = ((end - g.y + p - 1) / p).min((h - g.y) / p)
        }
    }
    grid
}
fn divider([r, g, b]: [u8; 3]) -> bool {
    (b >= 79
        && b <= 115
        && g >= 75
        && g <= 104
        && r >= 66
        && r <= 94
        && g > r
        && b >= g
        && b - g < 18)
        || (r > 165 && r < 220 && g > 105 && g < 155 && b > 30 && b < 85)
        || (b > 215 && g > 210 && r > 100 && r < 195)
}
pub fn boxes(im: &Image, g: Grid, dense: bool) -> Vec<[usize; 4]> {
    let Grid {
        x,
        y,
        p,
        rows,
        cols,
    } = g;
    let mut used = vec![false; cols * rows];
    for j in 0..rows {
        for i in 0..cols {
            let mut count = 0;
            for v in (4..p - 4).step_by(if p < 75 { 1 } else { 2 }) {
                for u in (4..p - 4).step_by(if p < 75 { 1 } else { 2 }) {
                    if im.at(x + i * p + u, y + j * p + v).iter().max().unwrap() > &47 {
                        count += 1
                    }
                }
            }
            used[j * cols + i] = count < 3;
        }
    }
    let use_ridge = dense
        || (0..cols * p)
            .filter(|k| divider(im.at(x + k, y.saturating_sub(1))))
            .count()
            * 2
            < cols * p
            && (0..rows * p)
                .filter(|k| divider(im.at(x.saturating_sub(1), y + k)))
                .count()
                * 2
                < rows * p;
    let border = |a: usize, b: usize, vertical: bool, len: usize| {
        (-2..=2).any(|d| {
            let mut ridge = 0;
            let mut coarse = [0usize; 256];
            let mut pure = 0;
            for k in 3..len - 3 {
                let pix = if vertical {
                    im.at(a.wrapping_add_signed(d), b + k)
                } else {
                    im.at(a + k, b.wrapping_add_signed(d))
                };
                let [r, g, blue] = pix;
                let q = |z| {
                    if vertical {
                        im.at(a.wrapping_add_signed(d + z), b + k)[1]
                    } else {
                        im.at(a + k, b.wrapping_add_signed(d + z))[1]
                    }
                };
                let delta = (p / 28).max(2) as isize;
                if g > 40
                    && g < 190
                    && g > q(-delta).saturating_add(9)
                    && g > q(delta).saturating_add(9)
                {
                    ridge += 1
                }
                if divider(pix) {
                    pure += 1
                }
                if r >= 51
                    && r <= 97
                    && g >= 60
                    && g <= 125
                    && g >= r + 3
                    && blue.saturating_add(5) >= g
                    && blue <= g + 11
                {
                    coarse[g as usize] += 1
                }
            }
            (use_ridge
                && p == 84
                && cols >= 6
                && rows >= 6
                && ridge * 100 > 55 * (len - 6)
                && d.abs() <= 1)
                || pure * 100 > 35 * (len - 6)
                || (p != 84
                    && d.abs() <= 1
                    && coarse[60..133]
                        .windows(7)
                        .any(|w| w.iter().sum::<usize>() * 100 > 64 * (len - 6)))
        })
    };
    let mut out = vec![];
    for j in 0..rows {
        for i in 0..cols {
            if used[j * cols + i] {
                continue;
            }
            let (mut w, mut h) = (1, 1);
            while i + w < cols
                && !used[j * cols + i + w]
                && !border(x + (i + w) * p, y + j * p, true, p)
            {
                w += 1
            }
            while j + h < rows
                && !(i..i + w).any(|k| used[(j + h) * cols + k])
                && !border(x + i * p, y + (j + h) * p, false, w * p)
            {
                h += 1
            }
            for v in j..j + h {
                used[v * cols + i..v * cols + i + w].fill(true)
            }
            out.push([i, j, w, h])
        }
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    fn blank() -> Image {
        Image {
            w: 840,
            h: 840,
            rgb: vec![0; 840 * 840 * 3],
        }
    }
    #[test]
    fn reject_single() {
        assert!(manual(&blank(), [0, 0, 588, 84, 7, 1]).is_none())
    }
    #[test]
    fn reject_skew() {
        assert!(manual(&blank(), [0, 0, 588, 560, 7, 7]).is_none())
    }
    #[test]
    fn cropped() {
        let im = blank();
        let g = manual(&im, [84, 84, 672, 672, 7, 7]).unwrap();
        assert_eq!(g.p, 84);
        assert!(boxes(&im, g, false).is_empty())
    }
    #[test]
    fn empty() {
        assert!(locate(&blank()).is_none())
    }
}
// High-density layouts: periodic luminance ridges survive hue shifts and JPEG chroma loss.
pub fn dense(im: &Image) -> Option<Grid> {
    let (w, h) = (im.w, im.h);
    let p = (h as f64 * 84. / 1440.).round() as usize;
    if p < 20 || w < 6 * p {
        return None;
    }
    let mut xx = vec![0usize; w];
    let mut yy = vec![0usize; h];
    let dist = (p / 28).max(2);
    let g = |x, y| im.at(x, y)[1] as i16;
    for y in dist..h - dist {
        for x in dist..w - dist {
            let l = g(x, y);
            if !(40..190).contains(&l) {
                continue;
            }
            if l > g(x - dist, y) + 9 && l > g(x + dist, y) + 9 {
                xx[x] += 1
            }
            if l > g(x, y - dist) + 9 && l > g(x, y + dist) + 9 {
                yy[y] += 1
            }
        }
    }
    let span = |a: &[usize]| {
        let mut best = None;
        let mut score = 0;
        for i in 0..a.len() {
            if a[i] * 2 < h {
                continue;
            }
            let mut sum = a[i];
            let mut n = 1;
            for j in 1..=20 {
                let u = i + j * p;
                if u + 3 >= a.len() {
                    break;
                }
                let q = *a[u - 2..=u + 2].iter().max().unwrap();
                if q * 3 >= h {
                    sum += q;
                    n += 1
                }
                if q * 2 >= h && j >= 6 && n * 5 >= (j + 1) * 4 && sum > score {
                    score = sum;
                    best = Some((i, j))
                }
            }
        }
        best
    };
    let (x, cols) = span(&xx)?;
    let (y, rows) = span(&yy)?;
    let x = x + 1;
    let y = y + 1;
    if x + cols * p > w || y + rows * p > h {
        return None;
    }
    Some(Grid {
        x,
        y,
        p,
        cols,
        rows,
    })
}
