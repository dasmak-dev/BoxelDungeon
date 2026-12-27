// Navegación por capas (0.65): cada columna de la sala puede tener varios suelos transitables
// (planta baja, entreplanta, piso de arriba…). Los zombis buscan camino sobre esos suelos, que se
// unen por escaleras y rampas (saltos de altura de hasta STEP vóxeles entre columnas vecinas).
//
// Estructura (room.nav):
//   cs: Uint32Array(W·D + 1)  inicio de los nodos de cada columna (los nodos de la columna c van de cs[c] a cs[c+1])
//   h:  Uint8Array(N)         altura del suelo de cada nodo (en vóxeles)
//   w:  Uint8Array(N)         ¿transitable? (con margen alrededor y alcanzable desde el suelo de la sala)
//   ver: número de versión (cambia al reconstruir)
// El primer nodo de cada columna es el suelo de siempre (la pila de bloques desde abajo): room.hmap y
// room.walk siguen existiendo como antes y son esa capa, así que el resto del juego no cambia.
// En los mapas grandes de la Horda hay un nodo por columna (h = hmap, w = walk), sin coste extra.
(function () {
  const S = VX.S, B = VX.Blocks;
  const STEP = 2;      // diferencia de altura (vóxeles) que se sube o se baja andando
  const CLEAR = 6;     // hueco libre (vóxeles) que necesita un zombi encima del suelo
  const SOL = new Uint8Array(256);
  for (let t = 1; t < 256; t++) SOL[t] = B.info[t] && B.info[t].solid ? 1 : 0;

  let verSeq = 1;
  const identCache = new Map();
  function ident(n) {
    let a = identCache.get(n);
    if (!a) { a = new Uint32Array(n + 1); for (let i = 0; i <= n; i++) a[i] = i; identCache.set(n, a); }
    return a;
  }

  const Nav = {
    STEP, CLEAR, SOL,

    // ---------- construcción (salas de la mazmorra) ----------
    build(room) {
      const { W, D, H, grid } = room, WD = W * D, WDs = W * D;
      const top = H - 7;
      // 1) cuántos suelos tiene cada columna
      const cs = new Uint32Array(WD + 1);
      const g0 = new Uint8Array(WD);   // altura de la pila desde abajo (el suelo de siempre)
      let N = 0;
      for (let c = 0; c < WD; c++) {
        cs[c] = N;
        let h = 0, i = c;
        while (h < H && grid[i]) { h++; i += WDs; }
        g0[c] = h; N++;
        for (let y = h + 1; y <= top; y++) { i = y * WDs + c; if (SOL[grid[i - WDs]] && !SOL[grid[i]] && Nav.clear(grid, i, WDs)) N++; }
      }
      cs[WD] = N;
      const hh = new Uint8Array(N), bs = new Uint8Array(N);
      for (let c = 0; c < WD; c++) {
        let k = cs[c];
        const h0 = g0[c];
        hh[k] = h0;
        // el suelo de siempre: hueco libre de cualquier bloque (como antes)
        let ok = h0 <= top ? 1 : 0;
        if (ok) for (let y = h0; y < h0 + CLEAR; y++) if (grid[y * WDs + c]) { ok = 0; break; }
        bs[k++] = ok;
        for (let y = h0 + 1; y <= top; y++) { const i = y * WDs + c; if (SOL[grid[i - WDs]] && !SOL[grid[i]] && Nav.clear(grid, i, WDs)) { hh[k] = y; bs[k++] = 1; } }
      }
      // púas, ácido y lava: los zombis no pasan por encima al buscar camino (sólo en el suelo de abajo)
      for (const sp of room.spikes) if (sp.kind !== 'water')
        for (let z = sp.uz0 * 2; z < (sp.uz1 + 1) * 2; z++)
          for (let x = sp.ux0 * 2; x < (sp.ux1 + 1) * 2; x++) { const c = z * W + x; if (c >= 0 && c < WD) bs[cs[c]] = 0; }
      // 2) margen: un nodo vale si las 8 columnas de alrededor tienen un suelo a su altura
      const w = new Uint8Array(N);
      for (let z = 1; z < D - 1; z++)
        for (let x = 1; x < W - 1; x++) {
          const c = z * W + x;
          for (let k = cs[c]; k < cs[c + 1]; k++) {
            if (!bs[k]) continue;
            const h = hh[k];
            let ok = 1;
            for (let dz = -1; dz <= 1 && ok; dz++)
              for (let dx = -1; dx <= 1; dx++) {
                const n = c + dz * W + dx;
                let f = 0;
                for (let j = cs[n]; j < cs[n + 1]; j++) if (bs[j] && Math.abs(hh[j] - h) <= STEP) { f = 1; break; }
                if (!f) { ok = 0; break; }
              }
            w[k] = ok;
          }
        }
      // 3) sólo la zona principal: el mayor grupo de suelos unidos que toca el suelo de la sala
      //    (fuera los tejados de pilares, lo alto de los muros, recintos cerrados…)
      const comp = new Int32Array(N).fill(-1), q = new Int32Array(N), col = Nav.colOf(cs, WD, N);
      let best = -1, bestN = 0, id = 0;
      for (let s0 = 0; s0 < N; s0++) {
        if (!w[s0] || hh[s0] > 2 || comp[s0] >= 0) continue;
        let qh = 0, qt = 0;
        comp[s0] = id; q[qt++] = s0;
        while (qh < qt) {
          const a = q[qh++], c = col[a], cx = c % W, h = hh[a];
          for (let d = 0; d < 4; d++) {
            const n = d === 0 ? (cx < W - 1 ? c + 1 : -1) : d === 1 ? (cx > 0 ? c - 1 : -1) : d === 2 ? (c + W < WD ? c + W : -1) : (c >= W ? c - W : -1);
            if (n < 0) continue;
            for (let j = cs[n]; j < cs[n + 1]; j++)
              if (w[j] && comp[j] < 0 && Math.abs(hh[j] - h) <= STEP) { comp[j] = id; q[qt++] = j; }
          }
        }
        if (qt > bestN) { bestN = qt; best = id; }
        id++;
      }
      const w0 = room.keepNavAll ? w.slice() : null;   // (0.67) antes de quedarse con la zona principal (para revisar la sala)
      if (best >= 0) for (let i = 0; i < N; i++) if (comp[i] !== best) w[i] = 0;
      // capa de siempre (para el resto del juego)
      const hm = new Uint8Array(WD), wk = new Uint8Array(WD);
      let multi = false;
      for (let c = 0; c < WD; c++) { hm[c] = hh[cs[c]]; wk[c] = w[cs[c]]; if (!multi && cs[c + 1] - cs[c] > 1) for (let j = cs[c] + 1; j < cs[c + 1]; j++) if (w[j]) { multi = true; break; } }
      room.hmap = hm; room.walk = wk;
      return { cs, h: hh, w, col, n: N, ver: verSeq++, multi, w0 };
    },
    clear(grid, i, WDs) { for (let k = 0; k < CLEAR; k++, i += WDs) if (SOL[grid[i]]) return false; return true; },
    colOf(cs, WD, N) { const col = new Uint32Array(N); for (let c = 0; c < WD; c++) for (let k = cs[c]; k < cs[c + 1]; k++) col[k] = c; return col; },

    // mapas grandes: un nodo por columna, con los mismos arrays del mapa transitable
    single(room) {
      const WD = room.W * room.D;
      if (!room.nav || room.nav.h !== room.hmap || room.nav.w !== room.walk) {
        room.nav = { cs: ident(WD), h: room.hmap, w: room.walk, col: ident(WD), n: WD, ver: verSeq++, multi: false };
      }
      return room.nav;
    },
    touch(nav) { nav.ver = verSeq++; },

    // ---------- consultas ----------
    // nodo de la columna c más cercano a la altura h (vóxeles), sólo transitables si walk
    near(nav, c, h, walk) {
      const cs = nav.cs, hh = nav.h, w = nav.w;
      let best = -1, bd = STEP + 1;
      for (let k = cs[c], e = cs[c + 1]; k < e; k++) {
        if (walk && !w[k]) continue;
        const d = Math.abs(hh[k] - h);
        if (d < bd) { bd = d; best = k; }
      }
      return best;
    },
    // nodo donde está algo a la altura y (vóxeles): el suelo más alto que no le queda por encima
    at(nav, c, yv) {
      const cs = nav.cs, hh = nav.h, s = cs[c], e = cs[c + 1];
      if (yv === undefined || e - s === 1) return s;
      let best = s;
      for (let k = s; k < e; k++) if (hh[k] <= yv + STEP) best = k;
      return best;
    },

    // Altura del suelo (vóxeles) bajo una altura y (vóxeles) en la columna local (x, z) de una sala:
    // el primer suelo que hay por debajo de y + un escalón. Si y queda dentro de algo macizo, devuelve
    // lo alto de ese bloque (así un muro sigue «cortando el paso» como antes).
    surface(room, x, z, yv) {
      const { W, D, H, grid } = room, WDs = W * D, c = z * W + x;
      let y = Math.floor(yv + STEP + 0.4);
      if (y >= H) y = H - 1;
      if (y < 0) return 0;
      let i = y * WDs + c;
      if (SOL[grid[i]]) {
        while (y < H && SOL[grid[i]]) { y++; i += WDs; }
        return y;
      }
      while (y > 0) { i -= WDs; if (SOL[grid[i]]) return y; y--; }
      return 0;
    },
  };

  VX.Nav = Nav;
})();
