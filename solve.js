// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly make.fun's own
// makefun-diff/1 patch of input { old, new }, as one JSON string.
//
// How it stays identical: lines are interned to integer ids (two lines are equal
// exactly when their code units, newline included, match, so ids compare equal
// exactly when the lines do), the common prefix and suffix are trimmed the same
// way, and the edit script is Myers's greedy search with make.fun's own rule:
// for d = 0, 1, 2, ... and each diagonal k from -d to d in steps of 2, the
// furthest point a path of d edits reaches on k is one old line past the
// furthest (d-1)-point on k - 1 (a deletion) or one new line past the furthest
// (d-1)-point on k + 1 (an insertion), whichever lies further into the old
// text, the deletion when both reach the same point; a move past the end of
// either text is no candidate; no edge diagonal is pruned; every run of lines
// equal in both is followed as far as it goes; the first path to reach both
// ends is the script. The search is run forward with plain integer arrays
// (one V row per d, kept for the backtrack) instead of jsdiff's linked path
// objects, and the script is rebuilt by walking the rows back down. The patch
// is then built by the same hunk rule: up to 3 kept lines before and after
// each change run, runs at most 6 kept lines apart sharing a hunk, deletions
// before insertions, "%" after a line that ends its text with no newline,
// identical texts the first line alone.
//
// Deterministic, no network, no clock, no environment reads.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * A text's lines as integer ids. The empty text has no lines; "\n" has one,
 * an empty line. A line keeps its "\n", the last one without when the text
 * does not end in one. ids and strs share one map, so the same line in both
 * texts gets the same id, and strs[id] is the line's text for the patch.
 */
function tokenize(text, map, strs) {
  let count = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++;
  const ids = new Int32Array(count + (text.length > 0 && text.charCodeAt(text.length - 1) !== 10 ? 1 : 0));
  let start = 0;
  let j = 0;
  while (start < text.length) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) break;
    const line = text.slice(start, idx + 1);
    let id = map.get(line);
    if (id === undefined) {
      id = strs.length;
      map.set(line, id);
      strs.push(line);
    }
    ids[j++] = id;
    start = idx + 1;
  }
  if (start < text.length) {
    const line = text.slice(start);
    let id = map.get(line);
    if (id === undefined) {
      id = strs.length;
      map.set(line, id);
      strs.push(line);
    }
    ids[j++] = id;
  }
  return ids;
}

/**
 * The runs of the edit script of a into b: [kind, count] in order, kind 0 kept,
 * 1 deleted, 2 inserted. a and b are the interned middle slices (after the
 * common prefix and suffix are trimmed). The V rows are stored with x + 2, so
 * 0 means "no path on this diagonal" and needs no fill.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  const rows = [];
  // d = 0: the snake from (-1, -1) on diagonal 0.
  let x = -1;
  while (x + 1 < n && x + 1 < m && a[x + 1] === b[x + 1]) x++;
  const v0 = new Int32Array(1);
  v0[0] = x + 2;
  rows.push(v0);
  if (x + 1 >= n && x + 1 >= m) return x >= 0 ? [[KEEP, x + 1]] : [];
  const maxEdit = n + m;
  let D = -1;
  let kFinal = 0;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const row = new Int32Array(2 * d + 1);
    const prev = rows[d - 1];
    const pw = 2 * d - 1;
    for (let k = -d; k <= d; k += 2) {
      // Deletion: one old line past the (d-1)-point on k - 1.
      let byDel = -2;
      const iDel = k - 1 + (d - 1);
      if (iDel >= 0 && iDel < pw) {
        const pv = prev[iDel];
        if (pv !== 0 && pv - 1 < n) byDel = pv - 1;
      }
      // Insertion: one new line past the (d-1)-point on k + 1 (same old point).
      let byIns = -2;
      const iIns = k + 1 + (d - 1);
      if (iIns >= 0 && iIns < pw) {
        const pv = prev[iIns];
        if (pv !== 0 && pv - 2 - k < m) byIns = pv - 2;
      }
      let xx;
      if (byDel >= byIns) {
        if (byDel === -2) continue;
        xx = byDel;
      } else {
        xx = byIns;
      }
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
        xx++;
        yy++;
      }
      row[k + d] = xx + 2;
      if (xx + 1 >= n && yy + 1 >= m) {
        D = d;
        kFinal = k;
        rows.push(row);
        break outer;
      }
    }
    rows.push(row);
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Walk the rows back down: at each d the move that led here (deletion on a
  // tie, as forward), then the snake that followed it.
  const segs = [];
  let k = kFinal;
  let xx = rows[D][kFinal + D] - 2;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const pw = 2 * d - 1;
    let byDel = -2;
    const iDel = k - 1 + (d - 1);
    if (iDel >= 0 && iDel < pw) {
      const pv = prev[iDel];
      if (pv !== 0 && pv - 1 < n) byDel = pv - 1;
    }
    let byIns = -2;
    const iIns = k + 1 + (d - 1);
    if (iIns >= 0 && iIns < pw) {
      const pv = prev[iIns];
      if (pv !== 0 && pv - 2 - k < m) byIns = pv - 2;
    }
    let xMove;
    let kPrev;
    let moveKind;
    if (byDel >= byIns) {
      moveKind = DELETE;
      xMove = byDel;
      kPrev = k - 1;
    } else {
      moveKind = INSERT;
      xMove = byIns;
      kPrev = k + 1;
    }
    const snake = xx - xMove;
    if (snake > 0) segs.push([KEEP, snake]);
    segs.push([moveKind, 1]);
    xx = prev[kPrev + (d - 1)] - 2;
    k = kPrev;
  }
  const init = rows[0][0] - 2 + 1;
  if (init > 0) segs.push([KEEP, init]);
  const runs = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === s[0]) last[1] += s[1];
    else runs.push([s[0], s[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const strs = [];
  const a = tokenize(input.old, map, strs);
  const b = tokenize(input.new, map, strs);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const mid = editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', strs[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', strs[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', strs[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', strs[a[at]]));
  }
  return out.join('');
}
