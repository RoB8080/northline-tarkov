use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Reverse;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
struct Rect {
    x: usize,
    y: usize,
    w: usize,
    h: usize,
}
impl Rect {
    fn area(self) -> usize {
        self.w * self.h
    }
    fn fits(self, c: usize, r: usize) -> bool {
        self.w > 0
            && self.h > 0
            && self.w <= c
            && self.h <= r
            && self.x <= c - self.w
            && self.y <= r - self.h
    }
    fn bits(self) -> u64 {
        ((1 << self.w) - 1) << self.x
    }
    fn intersects(self, b: Rect) -> bool {
        self.x < b.x + b.w && b.x < self.x + self.w && self.y < b.y + b.h && b.y < self.y + self.h
    }
    fn shape(self, b: Rect) -> bool {
        (self.w, self.h) == (b.w, b.h) || (self.h, self.w) == (b.w, b.h)
    }
}
#[derive(Deserialize, Clone)]
struct Item {
    #[serde(flatten)]
    rect: Rect,
    #[serde(default)]
    sale: bool,
    #[serde(default)]
    locked: bool,
    fir: Option<bool>,
    id: Option<String>,
    #[serde(default)]
    category: String,
    #[serde(default)]
    price: u64,
    strip: Option<Strip>,
}
#[derive(Deserialize, Clone)]
struct Strip {
    body: [usize; 2],
    parts: Vec<[usize; 2]>,
}
#[derive(Deserialize)]
struct Input {
    #[serde(default)]
    staging: bool,
    cols: usize,
    rows: usize,
    top: usize,
    bottom: usize,
    items: Vec<Item>,
    sort: String,
    protect: bool,
    strip: bool,
}
#[derive(Serialize, Clone, Debug)]
struct Move {
    i: usize,
    from: Rect,
    to: Rect,
    rotate: bool,
    buffer: bool,
}
type Board = Vec<u64>;
fn free(b: &Board, t: Rect) -> bool {
    b[t.y..t.y + t.h].iter().all(|r| r & t.bits() == 0)
}
fn flip(b: &mut Board, t: Rect) {
    for r in &mut b[t.y..t.y + t.h] {
        *r ^= t.bits()
    }
}
impl Input {
    fn frozen(&self, i: usize) -> bool {
        let a = &self.items[i];
        a.locked
            || a.id.as_deref().unwrap_or("").is_empty()
            || a.rect.y < self.top
            || a.rect.y + a.rect.h > self.rows - self.bottom
    }
    fn inside(&self, t: Rect) -> bool {
        t.fits(self.cols, self.rows) && t.y >= self.top && t.y + t.h <= self.rows - self.bottom
    }
    fn options(&self, t: Rect) -> impl Iterator<Item = Rect> + '_ {
        [(t.w, t.h), (t.h, t.w)]
            .into_iter()
            .take(if t.w == t.h { 1 } else { 2 })
            .flat_map(move |(w, h)| {
                (self.top..self.rows - self.bottom)
                    .flat_map(move |y| (0..self.cols).map(move |x| Rect { x, y, w, h }))
            })
            .filter(|&p| self.inside(p))
    }
    fn tier(&self, i: usize) -> usize {
        let a = &self.items[i];
        if self.frozen(i) {
            0
        } else if self.protect && a.fir != Some(false) {
            1
        } else if a.sale && a.fir == Some(false) {
            4
        } else if a.category == "barter" {
            3
        } else {
            2
        }
    }
    // Skyline preference, then first empty cells under overhangs. Backtrack with a finite search budget.
    fn exact(&self, b: &mut Board, dst: &mut [Rect], ids: &[usize], budget: &mut usize) -> bool {
        let Some((&i, tail)) = ids.split_first() else {
            return true;
        };
        if *budget == 0 {
            return false;
        }
        *budget -= 1;
        let old = self.items[i].rect;
        let mut opts = self
            .options(old)
            .filter(|&p| free(b, p))
            .collect::<Vec<_>>();
        opts.sort_by_key(|p| {
            let contact = if p.y == self.top {
                p.w
            } else {
                (b[p.y - 1] & p.bits()).count_ones() as usize
            };
            let adjacent = ids.len() < self.items.len()
                && ((p.x > 0 && b[p.y] & (1 << (p.x - 1)) != 0) || contact > 0);
            (p.y + p.h, !adjacent, p.w - contact, p.x, p.w != old.w)
        });
        for t in opts {
            flip(b, t);
            dst[i] = t;
            if self.exact(b, dst, tail, budget) {
                return true;
            }
            flip(b, t);
            if *budget == 0 {
                break;
            }
        }
        false
    }
    fn schedule(
        &self,
        start: &[Rect],
        dst: &[Rect],
        mut b: Board,
        ids: &[usize],
    ) -> Option<Vec<Move>> {
        if self.staging {
            b.extend([0; 6])
        }
        let mut now = start.to_vec();
        let mut moves = vec![];
        let mut parked = vec![false; start.len()];
        while now != dst {
            let mut next = None;
            for &i in ids {
                if now[i] == dst[i] {
                    continue;
                }
                flip(&mut b, now[i]);
                let ok = free(&b, dst[i]);
                flip(&mut b, now[i]);
                if ok {
                    next = Some((i, dst[i], false));
                    break;
                }
            }
            if next.is_none() {
                // Prefer a buffer outside all final footprints, nearest the item.
                for &i in ids {
                    if now[i] == dst[i]
                        || parked[i]
                        || self.staging
                            && parked
                                .iter()
                                .enumerate()
                                .any(|(j, &p)| p && now[j] != dst[j])
                    {
                        continue;
                    }
                    let v = self
                        .options(now[i])
                        .filter(|&p| free(&b, p))
                        .min_by_key(|p| {
                            (
                                dst.iter().any(|&q| q.intersects(*p)),
                                p.y.abs_diff(now[i].y) + p.x.abs_diff(now[i].x),
                            )
                        });
                    if let Some(p) = v {
                        next = Some((i, p, true));
                        parked[i] = true;
                        break;
                    }
                }
            }
            if next.is_none() && self.staging {
                let mut waiting = ids
                    .iter()
                    .copied()
                    .filter(|&j| now[j] != dst[j])
                    .collect::<Vec<_>>();
                waiting.sort_by_key(|&j| (!parked[j], Reverse(dst[j].area())));
                let blockers = waiting
                    .iter()
                    .flat_map(|&j| {
                        ids.iter()
                            .copied()
                            .filter(|&i| i != j && now[i].intersects(dst[j]))
                            .collect::<Vec<_>>()
                    })
                    .collect::<Vec<_>>();
                'park: for i in blockers {
                    if now[i] == dst[i] || parked[i] {
                        continue;
                    }
                    let p = now[i];
                    for (w, h) in [(p.w, p.h), (p.h, p.w)] {
                        for y in self.rows..self.rows + 6 {
                            for x in 0..self.cols {
                                let t = Rect { x, y, w, h };
                                if t.fits(self.cols, self.rows + 6) && free(&b, t) {
                                    next = Some((i, t, true));
                                    parked[i] = true;
                                    break 'park;
                                }
                            }
                        }
                    }
                }
            }
            let (i, to, buffer) = next?;
            let from = now[i];
            flip(&mut b, from);
            flip(&mut b, to);
            now[i] = to;
            moves.push(Move {
                i,
                from,
                to,
                rotate: from.w != to.w,
                buffer,
            })
        }
        Some(moves)
    }
    // Independent cell-owner replay; no bitmap or planner state reused.
    fn replay(&self, start: &[Rect], dst: &[Rect], moves: &[Move]) -> bool {
        let mut cells = vec![None; self.cols * (self.rows + 6)];
        let mut now = start.to_vec();
        let indices = |t: Rect| {
            (t.y..t.y + t.h).flat_map(move |y| (t.x..t.x + t.w).map(move |x| y * self.cols + x))
        };
        if start.len() != self.items.len() {
            return false;
        }
        for (i, &t) in start.iter().enumerate() {
            if t != self.items[i].rect
                || !t.fits(self.cols, self.rows)
                || indices(t).any(|k| cells[k].replace(i).is_some())
            {
                return false;
            }
        }
        for m in moves {
            if now.get(m.i) != Some(&m.from)
                || self.frozen(m.i)
                || !(self.inside(m.to)
                    || (self.staging
                        && m.buffer
                        && m.to.y >= self.rows
                        && m.to.fits(self.cols, self.rows + 6)))
                || !m.from.shape(m.to)
                || m.rotate != (m.from.w != m.to.w)
            {
                return false;
            }
            for k in indices(m.from) {
                if cells[k].take() != Some(m.i) {
                    return false;
                }
            }
            for k in indices(m.to) {
                if cells[k].replace(m.i).is_some() {
                    return false;
                }
            }
            now[m.i] = m.to;
        }
        now == dst
            && now.iter().all(|t| t.fits(self.cols, self.rows))
            && now
                .iter()
                .enumerate()
                .all(|(i, &t)| indices(t).all(|k| cells[k] == Some(i)))
            && cells.iter().flatten().count() == start.iter().map(|t| t.area()).sum::<usize>()
    }
    fn net(&self, i: usize) -> i64 {
        let a = &self.items[i];
        if !self.strip
            || self.frozen(i)
            || self.tier(i) == 1
            || !matches!(a.category.as_str(), "gun" | "preset")
        {
            return 0;
        }
        let Some(s) = &a.strip else { return 0 };
        if s.parts.is_empty()
            || s.parts.len() > 32
            || s.parts
                .iter()
                .chain([&s.body])
                .flatten()
                .any(|v| !(1..=128).contains(v))
        {
            return 0;
        }
        (a.rect.area() as i64
            - (s.body[0] * s.body[1] + s.parts.iter().map(|p| p[0] * p[1]).sum::<usize>()) as i64)
            .max(0)
    }
    fn solve(&self) -> Result<Value, &'static str> {
        if !(1..=32).contains(&self.cols)
            || !(1..=128).contains(&self.rows)
            || self.top >= self.rows
            || self.bottom >= self.rows - self.top
            || self.items.len() > 512
        {
            return Err("bounds");
        }
        let start = self.items.iter().map(|a| a.rect).collect::<Vec<_>>();
        let mut b = vec![0; self.rows];
        let mut fixed = b.clone();
        let mut ids = vec![];
        for (i, &p) in start.iter().enumerate() {
            if !p.fits(self.cols, self.rows) || !free(&b, p) {
                return Err("overlap");
            }
            flip(&mut b, p);
            if self.frozen(i) {
                flip(&mut fixed, p)
            } else {
                ids.push(i)
            }
        }
        ids.sort_by_key(|&i| {
            let a = &self.items[i];
            (
                self.tier(i),
                if self.sort == "category" {
                    a.category.as_str()
                } else {
                    ""
                },
                Reverse(if self.sort == "value" { a.price } else { 0 }),
                Reverse(a.rect.area()),
            )
        });
        let mut dst = start.clone();
        if !self.exact(&mut fixed, &mut dst, &ids, &mut 12000) {
            return Err("capacity");
        }
        let moves = self.schedule(&start, &dst, b, &ids).ok_or("buffer")?;
        if !self.replay(&start, &dst, &moves) {
            return Err("replay");
        }
        let stats = |a: &[Rect]| {
            let mut run = 0;
            let mut best = 0;
            for y in 0..self.rows {
                if a.iter().any(|p| p.y <= y && p.y + p.h > y) {
                    run = 0
                } else {
                    run += 1;
                    best = best.max(run)
                }
            }
            best
        };
        let area = start.iter().map(|p| p.area()).sum::<usize>();
        Ok(
            json!({"steps":moves,"target":dst,"before":stats(&start),"after":stats(&dst),"used":area,"free":self.cols*self.rows-area,"net":(0..start.len()).map(|i|self.net(i)).collect::<Vec<_>>(),"tiers":(0..start.len()).map(|i|self.tier(i)).collect::<Vec<_>>(),"verified":true}),
        )
    }
}
pub fn plan(data: Value) -> Result<Value, &'static str> {
    serde_json::from_value::<Input>(data)
        .map_err(|_| "invalid")?
        .solve()
}
#[cfg(test)]
mod tests {
    use super::*;
    fn input() -> Input {
        serde_json::from_value(json!({"items":[
 {"id":"a","x":0,"y":0,"w":1,"h":1,"fir":false,"category":"barter"},
 {"id":"b","x":1,"y":0,"w":1,"h":1,"fir":true}],
 "cols":2,"rows":1,"top":0,"bottom":0,"sort":"size","protect":true,"strip":true}))
        .unwrap()
    }
    #[test]
    fn full_cycle() {
        let mut p = input();
        assert_eq!(p.solve(), Err("buffer"));
        p.staging = true;
        let v = p.solve().unwrap();
        assert_eq!(v["steps"].as_array().unwrap().len(), 3);
        assert_eq!(v["target"][1]["x"], 0)
    }
    #[test]
    fn sale_is_explicit() {
        let mut p = input();
        p.items[0].sale = true;
        assert_eq!(p.tier(0), 4);
        p.items[0].fir = None;
        assert_eq!(p.tier(0), 1);
        p.protect = false;
        assert_eq!(p.tier(0), 3)
    }
    #[test]
    fn rotate_replay() {
        let mut p = input();
        p.items.truncate(1);
        p.rows = 3;
        p.items[0].rect.w = 2;
        let a = p.items[0].rect;
        let b = Rect {
            x: 0,
            y: 1,
            w: 1,
            h: 2,
        };
        let mut m = Move {
            i: 0,
            from: a,
            to: b,
            rotate: true,
            buffer: false,
        };
        assert!(p.replay(&[a], &[b], &[m.clone()]));
        m.rotate = false;
        assert!(!p.replay(&[a], &[b], &[m]))
    }
    #[test]
    fn locked_violation() {
        let mut p = input();
        p.rows = 3;
        p.bottom = 1;
        let s = [p.items[0].rect, p.items[1].rect];
        let d = [Rect { y: 2, ..s[0] }, s[1]];
        assert!(!p.replay(
            &s,
            &d,
            &[Move {
                i: 0,
                from: s[0],
                to: d[0],
                rotate: false,
                buffer: false
            }]
        ))
    }
    #[test]
    fn pinned_and_unknown() {
        let mut p = input();
        p.items[0].id = None;
        p.items[1].locked = true;
        assert_eq!(p.solve().unwrap()["tiers"], json!([0, 0]))
    }
    #[test]
    fn bands() {
        let mut p = input();
        p.rows = 4;
        p.top = 1;
        p.bottom = 1;
        p.items[1].rect.y = 3;
        assert_eq!(p.solve().unwrap()["steps"], json!([]))
    }
    #[test]
    fn invalid() {
        let mut p = input();
        p.items[1].rect.x = 0;
        assert_eq!(p.solve(), Err("overlap"));
        p.items[1].rect.x = usize::MAX;
        assert_eq!(p.solve(), Err("overlap"))
    }
    #[test]
    fn net_gain() {
        let mut p = input();
        p.cols = 6;
        p.rows = 3;
        p.items.truncate(1);
        p.items[0].category = "gun".into();
        p.items[0].rect.w = 5;
        p.items[0].rect.h = 2;
        p.items[0].strip = Some(Strip {
            body: [5, 1],
            parts: vec![[1, 1], [1, 2]],
        });
        assert_eq!(p.net(0), 2);
        p.items[0].fir = Some(true);
        assert_eq!(p.net(0), 0)
    }
    #[test]
    fn tampering() {
        let mut p = input();
        p.rows = 3;
        let start = p.items.iter().map(|a| a.rect).collect::<Vec<_>>();
        let end = [Rect { y: 1, ..start[0] }, start[1]];
        let mut m = Move {
            i: 0,
            from: start[0],
            to: end[0],
            rotate: false,
            buffer: false,
        };
        let check = |m: &Move| p.replay(&start, &end, std::slice::from_ref(m));
        assert!(check(&m));
        m.to = start[1];
        assert!(!check(&m));
        m.to.y = 3;
        assert!(!check(&m));
        m.to = end[0];
        m.rotate = true;
        assert!(!check(&m));
        m.rotate = false;
        m.from = start[1];
        assert!(!check(&m));
        assert!(!p.replay(&start, &end, &[]));
    }
    #[test]
    fn shapes() {
        for n in 2..30 {
            let mut p = input();
            p.rows = 12;
            p.cols = 10;
            p.staging = true;
            p.items = (0..n)
                .map(|j| {
                    let mut a = p.items[j % 2].clone();
                    a.rect = Rect {
                        x: (j % 5) * 2,
                        y: j / 5 * 2,
                        w: 1 + j % 2,
                        h: 1 + j % 3 % 2,
                    };
                    a
                })
                .collect();
            assert_eq!(p.solve().unwrap()["verified"], true)
        }
    }
}
