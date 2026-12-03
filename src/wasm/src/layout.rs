//! The force-layout tick on structure-of-arrays buffers: centering pull, Barnes-Hut repulsion over index-based cells,
//! link springs over CSR adjacency, damped integration. Every floating-point operation runs in the same order as the
//! frozen JavaScript reference (tests/fixtures/layout-goldens.json), so positions are bit-identical.

const DAMPING: f64 = 0.82;
const MAX_VELOCITY: f64 = 60.0;
const THETA: f64 = 0.9;
const THETA2: f64 = THETA * THETA;
const MAX_DEPTH: u32 = 24;
const NONE: u32 = u32::MAX;

/// Cells the tree grows by when doubling it no longer fits.
const GROWTH: usize = 4096;

/// What a tick answers when its tree does not fit the module's memory.
pub const FAILED: f64 = -1.0;

/// Upper bounds checked before any allocation, so an oversized request answers 0 instead of aborting the module.
pub const MAX_NODES: u32 = 250_000;
pub const MAX_EDGES: u32 = 1_000_000;

/// One cell while the tree is built. A split cell holds its children; a leaf holds its first body, and the bodies that
/// share it at the depth limit follow from that body in `Scratch::next`.
#[derive(Clone, Copy)]
struct BuildCell {
    cx: f64,
    cy: f64,
    mass: u32,
    split: bool,
    children: [u32; 4],
}

impl BuildCell {
    fn leaf(node: u32, x: f64, y: f64) -> Self {
        Self { cx: x, cy: y, mass: 1, split: false, children: [node, NONE, NONE, NONE] }
    }
}

/// One cell as the repulsion pass reads it, in traversal order: the next cell is its first child, `skip` is the cell
/// after its subtree. A leaf's `skip` is simply the next cell and it has a `body`.
#[derive(Clone, Copy)]
struct Cell {
    cx: f64,
    cy: f64,
    /// `size * size`, the same product the reference computes per visit.
    size2: f64,
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
    mass: u32,
    skip: u32,
    body: u32,
}

/// A step of the flattening walk: enter a build cell at its square, or leave the flat cell it became.
#[derive(Clone, Copy)]
enum Walk {
    Enter { cell: u32, x0: f64, y0: f64, size: f64 },
    Leave { cell: usize },
}

/// Working memory of one tick, shared by every layout of the module: nothing in it outlives the tick.
#[derive(Default)]
pub struct Scratch {
    build: Vec<BuildCell>,
    next: Vec<u32>,
    walk: Vec<Walk>,
    cells: Vec<Cell>,
    deferred: Vec<u8>,
}

/// The module's memory is bounded by the host, so a tree that does not fit answers this instead of aborting.
struct OutOfMemory;

impl Scratch {
    fn cell(&mut self, entry: BuildCell) -> Result<u32, OutOfMemory> {
        if self.build.len() == self.build.capacity() && self.build.try_reserve(1).is_err() {
            self.build.try_reserve_exact(GROWTH).map_err(|_| OutOfMemory)?;
        }
        let id = index(self.build.len());
        self.build.push(entry);
        Ok(id)
    }

    /// Builds the tree over the bodies in index order.
    fn build(&mut self, x: &[f64], y: &[f64], x0: f64, y0: f64, size: f64) -> Result<(), OutOfMemory> {
        let n = x.len();
        self.next.clear();
        self.next.try_reserve_exact(n).map_err(|_| OutOfMemory)?;
        self.next.resize(n, NONE);
        self.deferred.clear();
        self.deferred.try_reserve_exact(n).map_err(|_| OutOfMemory)?;
        self.deferred.resize(n, 0);
        self.build.clear();
        if self.build.capacity() < 2 * n {
            self.build.try_reserve_exact(2 * n).map_err(|_| OutOfMemory)?;
        }
        self.cell(BuildCell::leaf(0, x[0], y[0]))?;
        for node in 1..n {
            self.insert(index(node), x, y, x0, y0, size)?;
        }
        Ok(())
    }

    fn insert(&mut self, node: u32, x: &[f64], y: &[f64], mut x0: f64, mut y0: f64, mut size: f64) -> Result<(), OutOfMemory> {
        let (nx, ny) = (x[node as usize], y[node as usize]);
        let mut c = 0;
        for depth in 0.. {
            let half = size / 2.0;
            let mut entry = self.build[c];
            if depth >= MAX_DEPTH {
                let body = entry.children[0] as usize;
                self.next[node as usize] = self.next[body];
                self.next[body] = node;
                self.build[c].mass += 1;
                return Ok(());
            }
            if !entry.split {
                let body = entry.children[0];
                let (bx, by) = (x[body as usize], y[body as usize]);
                let child = self.cell(BuildCell::leaf(body, bx, by))?;
                entry.split = true;
                entry.children = [NONE; 4];
                entry.children[slot(bx, by, x0, y0, half)] = child;
            }
            let mass = f64::from(entry.mass);
            let m = mass + 1.0;
            entry.cx = (entry.cx * mass + nx) / m;
            entry.cy = (entry.cy * mass + ny) / m;
            entry.mass += 1;
            let quadrant = slot(nx, ny, x0, y0, half);
            let child = entry.children[quadrant];
            if child == NONE {
                entry.children[quadrant] = self.cell(BuildCell::leaf(node, nx, ny))?;
                self.build[c] = entry;
                return Ok(());
            }
            self.build[c] = entry;
            c = child as usize;
            x0 += if quadrant & 1 == 1 { half } else { 0.0 };
            y0 += if quadrant & 2 == 2 { half } else { 0.0 };
            size = half;
        }
        Ok(())
    }

    /// Lays the cells out in traversal order (children 3..0), so a repulsion pass walks memory forward without a stack.
    fn flatten(&mut self, x0: f64, y0: f64, size: f64) -> Result<(), OutOfMemory> {
        self.cells.clear();
        self.cells.try_reserve_exact(self.build.len()).map_err(|_| OutOfMemory)?;
        self.walk.clear();
        self.walk.push(Walk::Enter { cell: 0, x0, y0, size });
        while let Some(step) = self.walk.pop() {
            let (cell, x0, y0, size) = match step {
                Walk::Leave { cell } => {
                    self.cells[cell].skip = index(self.cells.len());
                    continue;
                }
                Walk::Enter { cell, x0, y0, size } => (cell, x0, y0, size),
            };
            let entry = self.build[cell as usize];
            let at = self.cells.len();
            self.cells.push(Cell {
                cx: entry.cx,
                cy: entry.cy,
                size2: size * size,
                x0,
                y0,
                x1: x0 + size,
                y1: y0 + size,
                mass: entry.mass,
                skip: index(at + 1),
                body: if entry.split { NONE } else { entry.children[0] },
            });
            if !entry.split {
                continue;
            }
            self.walk.push(Walk::Leave { cell: at });
            let half = size / 2.0;
            for (quadrant, &child) in entry.children.iter().enumerate() {
                if child != NONE {
                    let x0 = x0 + if quadrant & 1 == 1 { half } else { 0.0 };
                    let y0 = y0 + if quadrant & 2 == 2 { half } else { 0.0 };
                    self.walk.push(Walk::Enter { cell: child, x0, y0, size: half });
                }
            }
        }
        Ok(())
    }

}

/// The flattened tree the repulsion pass reads.
struct Tree<'a> {
    cells: &'a [Cell],
    next: &'a [u32],
}

impl Tree<'_> {
    fn shares_leaf(&self, body: u32, node: u32) -> bool {
        let mut i = body;
        while i != NONE {
            if i == node {
                return true;
            }
            i = self.next[i as usize];
        }
        false
    }

    /// Adds the repulsion on `node` to its velocity. Bodies that coincide are jittered apart with `jitter`; without
    /// one, `None` is returned at the first such body.
    #[inline]
    fn repel(&self, node: u32, (nx, ny): (f64, f64), strength: f64, (mut fvx, mut fvy): (f64, f64), mut jitter: Option<&mut u32>) -> Option<(f64, f64)> {
        let mut i = 0;
        while let Some(entry) = self.cells.get(i) {
            let mut dx = nx - entry.cx;
            let mut dy = ny - entry.cy;
            let mut d2 = dx * dx + dy * dy;
            let mut mass = entry.mass;
            if entry.body == NONE {
                if !opens_below_theta(entry.size2, d2) || (nx >= entry.x0 && nx < entry.x1 && ny >= entry.y0 && ny < entry.y1) {
                    i += 1;
                    continue;
                }
                i = entry.skip as usize;
            } else {
                i += 1;
                if entry.mass == 1 {
                    if entry.body == node {
                        continue;
                    }
                } else if self.shares_leaf(entry.body, node) {
                    mass -= 1;
                }
            }
            if d2 < 0.01 {
                let seed = jitter.as_deref_mut()?;
                dx = (random(seed) - 0.5) * 0.1;
                dy = (random(seed) - 0.5) * 0.1;
                d2 = dx * dx + dy * dy;
            }
            let d = d2.sqrt();
            let f = (strength * f64::from(mass)) / d2;
            fvx += (dx / d) * f;
            fvy += (dy / d) * f;
        }
        Some((fvx, fvy))
    }
}

/// One layout: the buffers JavaScript reads and writes through the exported pointers.
#[derive(Default)]
pub struct Layout {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub vx: Vec<f64>,
    pub vy: Vec<f64>,
    pub pinned: Vec<u8>,
    pub offsets: Vec<u32>,
    pub targets: Vec<u32>,
    pub forces: [f64; 4],
    pub seed: u32,
}

impl Layout {
    /// Sizes the buffers for `n` nodes and `m` edges (zero-filled); false when a bound or the memory is exceeded.
    pub fn resize(&mut self, n: u32, m: u32) -> bool {
        if n > MAX_NODES || m > MAX_EDGES {
            return false;
        }
        let (n, m) = (n as usize, m as usize);
        [&mut self.x, &mut self.y, &mut self.vx, &mut self.vy].into_iter().all(|values| zeroed(values, n, 0.0))
            && zeroed(&mut self.pinned, n, 0)
            && zeroed(&mut self.offsets, n + 1, 0)
            && zeroed(&mut self.targets, m, 0)
    }

    /// One tick; `pinned_index` (the dragged node, negative for none) and pinned nodes exert forces but never move.
    /// Answers the decayed alpha, or [`FAILED`] with the buffers untouched when the tree does not fit the memory.
    pub fn tick(&mut self, scratch: &mut Scratch, alpha: f64, pinned_index: i32) -> f64 {
        let n = self.x.len();
        if n == 0 {
            return 0.0;
        }
        if n == 1 {
            self.vx[0] = 0.0;
            self.vy[0] = 0.0;
            return 0.0;
        }
        if self.plant(scratch).is_err() {
            return FAILED;
        }
        let [center, repel, link, link_dist] = self.forces;
        self.pull(center * 0.012, alpha);
        self.repel(scratch, repel * 2500.0 * alpha);
        self.spring(link * 0.04, link_dist, alpha);
        self.step(usize::try_from(pinned_index).ok());
        alpha * 0.98
    }

    fn plant(&self, scratch: &mut Scratch) -> Result<(), OutOfMemory> {
        let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for (&x, &y) in self.x.iter().zip(&self.y) {
            if x < min_x {
                min_x = x;
            }
            if y < min_y {
                min_y = y;
            }
            if x > max_x {
                max_x = x;
            }
            if y > max_y {
                max_y = y;
            }
        }
        // Math.max(a, b, 1) of the reference: NaN-propagating, so compare explicitly.
        let size = js_max(js_max(max_x - min_x, max_y - min_y), 1.0);
        scratch.build(&self.x, &self.y, min_x, min_y, size)?;
        scratch.flatten(min_x, min_y, size)
    }

    fn pull(&mut self, center: f64, alpha: f64) {
        for (v, x) in self.vx.iter_mut().zip(&self.x).chain(self.vy.iter_mut().zip(&self.y)) {
            *v -= x * center * alpha;
        }
    }

    /// Walks the nodes leaf by leaf, so neighbours read the same cells. Only coincident nodes draw from the seed and
    /// they do so in index order afterwards; a node's force depends on positions alone, so the order changes nothing.
    fn repel(&mut self, scratch: &mut Scratch, strength: f64) {
        let Scratch { cells, next, deferred, .. } = scratch;
        let tree = Tree { cells, next };
        for leaf in tree.cells {
            let mut node = leaf.body;
            while node != NONE {
                let i = node as usize;
                if let Some((vx, vy)) = tree.repel(node, (self.x[i], self.y[i]), strength, (self.vx[i], self.vy[i]), None) {
                    self.vx[i] = vx;
                    self.vy[i] = vy;
                } else {
                    deferred[i] = 1;
                }
                node = tree.next[i];
            }
        }
        for i in (0..deferred.len()).filter(|&i| deferred[i] != 0) {
            if let Some((vx, vy)) = tree.repel(index(i), (self.x[i], self.y[i]), strength, (self.vx[i], self.vy[i]), Some(&mut self.seed)) {
                self.vx[i] = vx;
                self.vy[i] = vy;
            }
        }
    }

    fn spring(&mut self, link: f64, link_dist: f64, alpha: f64) {
        for a in 0..self.x.len() {
            for e in self.offsets[a] as usize..self.offsets[a + 1] as usize {
                let b = self.targets[e] as usize;
                let dx = self.x[b] - self.x[a];
                let dy = self.y[b] - self.y[a];
                let mut d = (dx * dx + dy * dy).sqrt();
                if d == 0.0 || d.is_nan() {
                    d = 0.01;
                }
                let f = (d - link_dist) * link * alpha;
                let fx = (dx / d) * f;
                let fy = (dy / d) * f;
                self.vx[a] += fx;
                self.vy[a] += fy;
                self.vx[b] -= fx;
                self.vy[b] -= fy;
            }
        }
    }

    fn step(&mut self, dragged: Option<usize>) {
        for i in 0..self.x.len() {
            if Some(i) == dragged || self.pinned[i] != 0 {
                self.vx[i] = 0.0;
                self.vy[i] = 0.0;
                continue;
            }
            self.vx[i] *= DAMPING;
            self.vy[i] *= DAMPING;
            let speed = (self.vx[i] * self.vx[i] + self.vy[i] * self.vy[i]).sqrt();
            if speed > MAX_VELOCITY {
                self.vx[i] = (self.vx[i] / speed) * MAX_VELOCITY;
                self.vy[i] = (self.vy[i] / speed) * MAX_VELOCITY;
            }
            self.x[i] += self.vx[i];
            self.y[i] += self.vy[i];
        }
    }
}

fn index(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(NONE)
}

fn zeroed<T: Clone>(values: &mut Vec<T>, len: usize, zero: T) -> bool {
    values.clear();
    let fits = values.try_reserve_exact(len).is_ok();
    if fits {
        values.resize(len, zero);
    }
    fits
}

/// The quadrant (bit 0 right, bit 1 bottom) of a point in the square at `x0`, `y0`.
#[inline]
fn slot(x: f64, y: f64, x0: f64, y0: f64, half: f64) -> usize {
    usize::from(x >= x0 + half) | usize::from(y >= y0 + half) << 1
}

/// xorshift32 in [0, 1).
fn random(seed: &mut u32) -> f64 {
    let mut s = *seed;
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    *seed = s;
    f64::from(s) / 4_294_967_296.0
}

/// Exactly `size2 / d2 < THETA2` as the reference rounds it, without a division unless the quotient lies within
/// 2^-48 (relative) of THETA2: outside that band the rounded product decides the same way, inside it divides.
#[inline]
fn opens_below_theta(size2: f64, d2: f64) -> bool {
    const MARGIN: f64 = 1.0 / 281_474_976_710_656.0;
    let p = THETA2 * d2;
    if size2 < p * (1.0 - MARGIN) {
        true
    } else if size2 > p * (1.0 + MARGIN) {
        false
    } else {
        size2 / d2 < THETA2
    }
}

/// JavaScript's two-argument `Math.max`: NaN if either side is NaN.
fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}
