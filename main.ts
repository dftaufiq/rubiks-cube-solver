// Rubik's Cube solver — two-phase Kociemba, ditulis dari nol di sesi ini.
//
// Algoritma: Herbert Kociemba two-phase (fase 1 -> subgroup <U,D,R2,F2,L2,B2>,
// fase 2 -> selesai di dalam subgroup), mengikuti struktur koordinat / tabel
// pruning yang dipopulerkan cubejs 1.3.2 (MIT; Petri Lehtinen, Ludovic Fernandez)
// dan dipakai house baseline two-phase 1.0.0 di kit bounty ini. Semua tabel
// dibangun saat runtime dari definisi move di bawah (deterministik, tanpa jam,
// tanpa random, tanpa network, tanpa membaca apa pun di luar /input).
// Bedanya dengan baseline: baseline berhenti di solusi pertama (<=22 move);
// solver ini lanjut mencari solusi yang LEBIH PENDEK dengan budget node tetap
// per kubus (node count, bukan wall clock), jadi dua eksekusi byte-identik.
//
// I/O persis RULES: baca /input/<id>/cube.txt, tulis /output/<id>/solution.txt.
// Node 22, erasable TS saja, stdlib-only (node:fs, node:path).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Node budget deterministik per kubus untuk pencarian pemendekan (di luar
// solusi pertama yang cepat). Disetel dari hasil ukur lokal (lihat laporan).
const NODES_PER_CUBE = 12000000; // per sisi (kubus + invers), total ~24M/kubus

// ---------------------------------------------------------------- model kubus
// Facelet string Kociemba: 54 huruf, faces U R F D L B, 9 facelet per face.
// Kubus solved: U*9 R*9 F*9 D*9 L*9 B*9. Corner URF UFL ULB UBR DFR DLF DBL DRB,
// edge UR UF UL UB DR DF DL DB FR FL BL BR.
const FACES = 'URFDLB';
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Enam face turn (U R F D L B) sebagai permutasi + perubahan orientasi cubie.
const BASIC = Object.freeze([
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

class Cube {
  cp: number[]; co: number[]; ep: number[]; eo: number[];
  constructor(o?: Cube) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  cornerMultiply(m: { cp: number[]; co: number[] }): Cube {
    const cp = new Array(8); const co = new Array(8);
    for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = this.cp[from]; co[to] = (this.co[from] + m.co[to]) % 3; }
    this.cp = cp; this.co = co; return this;
  }
  edgeMultiply(m: { ep: number[]; eo: number[] }): Cube {
    const ep = new Array(12); const eo = new Array(12);
    for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = this.ep[from]; eo[to] = (this.eo[from] + m.eo[to]) % 2; }
    this.ep = ep; this.eo = eo; return this;
  }
  // Move m: face*3 + power (0 = quarter, 1 = half, 2 = counter-quarter).
  turn(m: number): Cube {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }
  apply(moves: number[]): Cube { for (const m of moves) this.turn(m); return this; }
  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets(): string {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s: string): Cube | null {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set<number>();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j); c.cp[i] = j; c.co[i] = ori;
    }
    const seenE = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j); c.ep[i] = j; c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Invers kubus (posisi cubie dibalik): menyelesaikan invers = menyelesaikan
// kubus asal dengan move invers. Memberi sampel two-phase kedua yang independen.
function inverseCube(c: Cube): Cube {
  const r = new Cube();
  for (let i = 0; i < 8; i++) { r.cp[c.cp[i]] = i; r.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[c.ep[i]] = i; r.eo[c.ep[i]] = c.eo[i]; }
  return r;
}
// Invers urutan move: balik urutan, tiap move di-invers (power p -> (3-p)%3).
function invertMoves(moves: number[]): number[] {
  const invPower = [2, 1, 0]; // quarter <-> counter-quarter, half = dirinya sendiri
  return moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + invPower[m % 3]);
}

// ---------------------------------------------------------------- koordinat
const cnk = (n: number, k: number): number => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const fact = (n: number): number => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotL = (a: number[], l: number, r: number): void => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotR = (a: number[], l: number, r: number): void => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

// Indeks permutasi cubie start..end (corner atau edge), ala Kociemba/cubejs:
// indeks = a * (maxOur+1)! + b, a = indeks kombinasi posisi, b = indeks permutasi.
function permIndex(isCorner: boolean, start: number, end: number, fromEnd = false) {
  const maxOur = end - start;
  const maxB = fact(maxOur + 1);
  const maxAll = isCorner ? 7 : 11;
  const name = isCorner ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube: Cube, index: number): Cube {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = (cube as any)[name] as number[];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1); b = (b / (j + 1)) | 0;
        while (k > 0) { rotR(our, 0, j); k--; }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = cnk(maxAll - j, x + 1);
          if (a - c >= 0) { perm[j] = our[maxOur - x]; a -= c; x--; }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = cnk(j, x + 1);
          if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; }
        }
      }
      return cube;
    },
    get(cube: Cube): number {
      const perm = (cube as any)[name] as number[];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0; let b = 0; let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) { a += cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) { a += cnk(j, x + 1); our[x] = perm[j]; x++; }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) { rotL(our, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube: Cube, v: number): Cube {
      let parity = 0;
      for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; cube.co[i] = o; parity += o; }
      cube.co[7] = (3 - (parity % 3)) % 3; return cube;
    },
    get(cube: Cube): number { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube: Cube, v: number): Cube {
      let parity = 0;
      for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; cube.eo[i] = o; parity += o; }
      cube.eo[11] = (2 - (parity % 2)) % 2; return cube;
    },
    get(cube: Cube): number { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  urfToDlf: permIndex(true, 0, 5),
  urToUl: permIndex(false, 0, 2),
  ubToDf: permIndex(false, 3, 5),
  urToDf: permIndex(false, 0, 5),
  frToBr: permIndex(false, 8, 11, true),
};

const cornerParity = (cube: Cube): number => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tabel
const N_TWIST = 2187, N_FLIP = 2048, N_FRTOBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFTODLF = 20160, N_URTODF = 20160, N_URTOUL = 1320, N_UBTODF = 1320, N_PARITY = 2;
// Paritas corner setelah tiap move (baris 0 = paritas genap, 1 = ganjil).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
// Move fase 2: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Move yang boleh mengikuti move face `last` (tanpa face yang sama dua kali,
// face berlawanan hanya urutan U D, R L, F B). last=6 = awal.
const NEXT1: Int8Array[] = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2: Int8Array[] = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T: Record<string, any> = {};

function moveTable(isCorner: boolean, coord: string, size: number): Int32Array {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = isCorner ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    (COORD as any)[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        (cube as any)[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = (COORD as any)[coord].get(cube);
      }
      (cube as any)[apply](BASIC[j]);
    }
  }
  return table;
}

// BFS pruning table: jarak minimal (dalam move yang diizinkan) ke koordinat 0.
function pruningTable(size: number, moves: number[], next: (i: number, m: number) => number): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) { table[j] = depth + 1; done++; }
      }
    }
  }
  return table;
}

function initTables(): void {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.frToBr = moveTable(false, 'frToBr', N_FRTOBR);
  T.urfToDlf = moveTable(true, 'urfToDlf', N_URFTODLF);
  T.urToDf = moveTable(false, 'urToDf', N_URTODF);
  T.urToUl = moveTable(false, 'urToUl', N_URTOUL);
  T.ubToDf = moveTable(false, 'ubToDf', N_UBTODF);
  // Gabung URtoUL + UBtoDF -> URtoDF. Setelah fase 1, kedua koordinat < 336
  // (edge U/D hanya di posisi 0..7), jadi tabel 336x336 cukup.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(); const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.urToUl.set(a, x);
      COORD.ubToDf.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.urToDf.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1; const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.frToBr[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1; const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.frToBr[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceUrfParity = pruningTable(N_SLICE2 * N_URFTODLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2; const slice = ((i / 2) | 0) % N_SLICE2; const c = (i / 2 / N_SLICE2) | 0;
    return (T.urfToDlf[c * 18 + m] * N_SLICE2 + T.frToBr[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceUrParity = pruningTable(N_SLICE2 * N_URTODF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2; const slice = ((i / 2) | 0) % N_SLICE2; const c = (i / 2 / N_SLICE2) | 0;
    return (T.urToDf[c * 18 + m] * N_SLICE2 + T.frToBr[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- pencarian
// Solusi terpendek yang ditemukan dalam maxLength move dan budget `nodes`.
// first=true: berhenti di solusi pertama (cepat, seperti baseline).
// first=false: terus mencari yang lebih pendek sampai node habis.
function solveCube(cube: Cube, opts: { maxLength?: number; nodes?: number; first?: boolean } = {}): { moves: number[] | null; nodes: number } {
  const maxLength = opts.maxLength ?? 22;
  const nodeCap = opts.nodes ?? Infinity;
  const first = opts.first ?? false;
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.frToBr.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.urfToDlf.get(cube);
  const urtoul0 = COORD.urToUl.get(cube);
  const ubtodf0 = COORD.ubToDf.get(cube);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip: number, twist: number, slice: number): number =>
    Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf: number, urftodlf: number, frtobr: number, parity: number): number =>
    Math.max(T.sliceUrParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceUrfParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth: number, togo: number, urtodf: number, urftodlf: number, frtobr: number, parity: number, last: number): boolean {
    if (++spent > nodeCap) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.urToDf[urtodf * 18 + m], T.urfToDlf[urftodlf * 18 + m], T.frToBr[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    let urftodlf = urftodlf0; let frtobr = frtobr0; let parity = parity0;
    let urtoul = urtoul0; let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.urfToDlf[urftodlf * 18 + m];
      frtobr = T.frToBr[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.urToUl[urtoul * 18 + m];
      ubtodf = T.ubToDf[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > nodeCap) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.frToBr[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeCap) };
}

// ---------------------------------------------------------------- driver
const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(IN_DIR).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(IN_DIR, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // 1) Solusi pertama yang cepat (jaminan jawaban valid, seperti baseline).
  const solveOne = (cb: Cube): number[] | null => {
    let ans = solveCube(cb, { maxLength: 22, first: true }).moves;
    if (ans === null) ans = solveCube(cb, { maxLength: 26, first: true }).moves;
    if (ans === null) ans = solveCube(cb, { maxLength: 30, first: true }).moves;
    // 2) Pemendekan: cari solusi yang strictly lebih pendek dengan budget node tetap.
    if (ans !== null && ans.length > 0) {
      const shorter = solveCube(cb, { maxLength: ans.length - 1, nodes: NODES_PER_CUBE, first: false });
      if (shorter.moves !== null) ans = shorter.moves;
    }
    return ans;
  };
  // Dua sisi: kubus asal + kubus invers (sampel two-phase independen), ambil terpendek.
  let answer = solveOne(cube);
  const invAnswer = solveOne(inverseCube(cube));
  if (invAnswer !== null) {
    const invMoves = invertMoves(invAnswer);
    if (answer === null || invMoves.length < answer.length) answer = invMoves;
  }
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'solution.txt'), (answer ?? []).map(moveName).join(' ') + '\n');
}
