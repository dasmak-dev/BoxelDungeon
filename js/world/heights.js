// Alturas para las salas de siempre (0.66): a algunas se les añade algo por encima del suelo, siempre
// con un porqué —una pasarela que cruza un lago (agua, ácido, lava… según el bioma), un balcón o una
// plataforma de vigía con un alijo arriba (oro y, a veces, un cofre)—, con su escalera y barandillas.
// (0.66.1) Esas salas salen 1,5 m más altas, y no se pone en salas ya llenas (columnas, pilares…).
// Se coloca sólo donde hay hueco libre y lejos de las puertas. Los zombis suben por la escalera (VX.Nav).
(function () {
  const M = VX.M;
  const Y = 12;          // suelo de arriba (vóxeles): 3 m
  const SLAB = 2;        // grosor de la losa
  const CLEAR = 7;       // hueco libre encima (vóxeles)
  const RAMP = Y / 2;    // largo de la escalera (unidades): un escalón por vóxel
  const RW = 4;          // (0.66.2) ancho de la escalera (unidades): 2 m, antes 1,5
  // salas que ya tienen sus alturas
  const SKIP = new Set(['Muralla', 'Depósito elevado', 'Andamios', 'Altos hornos', 'Terrazas', 'Gran biblioteca', 'Casa abandonada',
    'Galería con balcón', 'Puente del río', 'El gran árbol', 'Pasillo largo']);
  // materiales por bioma: cuerpo de la losa, canto, barandilla, postes
  const MAT = (B, z) => [
    [B.STONE, B.BRICK, B.STONE, B.STONE],        // cripta
    [B.BRICK, B.STONE, B.IRON, B.BRICK],         // cloacas
    [B.PLANK, B.WOOD, B.WOOD, B.WOOD],           // minas
    [B.IRON, B.STONE, B.IRON, B.IRON],           // forja
    [B.PLANK, B.MOSS, B.WOOD, B.WOOD],           // jardín
    [B.STONE, B.CRYSTAL, B.STONE, B.STONE],      // vacío
  ][z] || [B.STONE, B.BRICK, B.STONE, B.STONE];

  const Heights = {
    UP: 3,   // unidades (1,5 m) que se sube el techo de las salas con alturas
    // (al construir la sala, antes de saber su altura) ¿va a tener algo por encima?
    plan(r, tpl, type) {
      if (type !== 'normal' || !tpl || SKIP.has(tpl.name) || tpl.heights === false || tpl.event) return false;
      if (r.w < 34 || r.d < 34) return false;
      return (r.hPlan = Math.random() < 0.5);
    },
    add(r) {
      if (!r.hPlan || Y + CLEAR > r.ceilBase) return false;
      if (this.clutter(r) > 0.1) return false;   // sala ya llena de cosas: mejor sin más ruido
      // primero la pasarela sobre el lago; si no cabe, un balcón o una plataforma con su alijo
      const order = [['bridge', 14], ...M.shuffle([['balcony', 6], ['tower', 4]])];
      for (const [k, n] of order) for (let t = 0; t < n; t++) if (this[k](r)) { r.heights = k; return true; }
      return false;
    },
    // qué parte del suelo (lejos de las paredes) ya ocupa algo a 1 m de altura
    clutter(r) {
      let n = 0, c = 0;
      for (let z = 12; z < r.D - 12; z += 2) for (let x = 12; x < r.W - 12; x += 2) { n++; if (r.get(x, 4, z)) c++; }
      return n ? c / n : 0;
    },

    // ---------- comprobaciones ----------
    // ¿cerca de una puerta? (el pasillo de delante, con margen)
    nearDoor(r, ux, uz) {
      for (const s in r.doors) {
        if (s === 'zn' && Math.abs(ux + 0.5 - r.cu) <= 7 && uz < 12) return true;
        if (s === 'zp' && Math.abs(ux + 0.5 - r.cu) <= 7 && uz > r.d - 13) return true;
        if (s === 'xn' && Math.abs(uz + 0.5 - r.cuz) <= 7 && ux < 12) return true;
        if (s === 'xp' && Math.abs(uz + 0.5 - r.cuz) <= 7 && ux > r.w - 13) return true;
      }
      return false;
    },
    // ¿el volumen (unidades en planta, vóxeles en alto) está vacío y lejos de puertas y bordes?
    free(r, ux0, uz0, ux1, uz1, y0, y1) {
      if (ux0 < 3 || uz0 < 3 || ux1 > r.w - 4 || uz1 > r.d - 4) return false;
      for (let ux = ux0; ux <= ux1; ux++) for (let uz = uz0; uz <= uz1; uz++) {
        if (this.nearDoor(r, ux, uz)) return false;
        for (let x = ux * 2; x < ux * 2 + 2; x++) for (let z = uz * 2; z < uz * 2 + 2; z++)
          for (let y = y0; y < y1; y++) if (r.get(x, y, z)) return false;
      }
      // y ningún objeto pedido por la plantilla en esa planta
      const wx0 = r.uX(ux0) - 0.3, wx1 = r.uX(ux1 + 1) + 0.3, wz0 = r.uZ(uz0) - 0.3, wz1 = r.uZ(uz1 + 1) + 0.3;
      if (y0 < 4) for (const q of r.pending) if (q.x > wx0 && q.x < wx1 && q.z > wz0 && q.z < wz1 && !(q.opts && q.opts.y > 2)) return false;
      return true;
    },

    // ---------- piezas ----------
    fill(r, ux0, uz0, ux1, uz1, y0, y1, t) {
      for (let ux = ux0; ux <= ux1; ux++) for (let uz = uz0; uz <= uz1; uz++)
        for (let x = ux * 2; x < ux * 2 + 2; x++) for (let z = uz * 2; z < uz * 2 + 2; z++)
          for (let y = y0; y < y1; y++) if (r.inBounds(x, y, z) && !r.get(x, y, z)) r.set(x, y, z, t);
    },
    // losa con canto de otro material, postes cada 5 unidades por debajo (sólo donde el suelo está libre)
    deck(r, ux0, uz0, ux1, uz1, mat) {
      this.fill(r, ux0, uz0, ux1, uz1, Y - SLAB, Y, mat[0]);
      for (let ux = ux0; ux <= ux1; ux++) for (let uz = uz0; uz <= uz1; uz++) {
        if (ux !== ux0 && ux !== ux1 && uz !== uz0 && uz !== uz1) continue;
        for (let x = ux * 2; x < ux * 2 + 2; x++) for (let z = uz * 2; z < uz * 2 + 2; z++) r.set(x, Y - SLAB, z, mat[1]);   // canto
      }
      for (let ux = ux0; ux <= ux1; ux += Math.max(1, Math.min(5, ux1 - ux0)))
        for (let uz = uz0; uz <= uz1; uz += Math.max(1, Math.min(5, uz1 - uz0)))
          if (this.free(r, ux, uz, ux, uz, 0, Y - SLAB)) this.fill(r, ux, uz, ux, uz, 0, Y - SLAB, mat[3]);
    },
    // escalera de RW de ancho pegada al lado 'side' de la losa, en la posición 'at' (unidades a lo largo)
    // devuelve el rectángulo que ocupa o null si no cabe
    rampRect(ux0, uz0, ux1, uz1, side, at) {
      if (side === 'zn') return [at, uz0 - RAMP, at + RW - 1, uz0 - 1, 'zp'];
      if (side === 'zp') return [at, uz1 + 1, at + RW - 1, uz1 + RAMP, 'zn'];
      if (side === 'xn') return [ux0 - RAMP, at, ux0 - 1, at + RW - 1, 'xp'];
      return [ux1 + 1, at, ux1 + RAMP, at + RW - 1, 'xn'];
    },
    rampFits(r, q) {
      // el volumen de la escalera y un hueco al pie para llegar andando
      if (!this.free(r, q[0], q[1], q[2], q[3], 0, Y + CLEAR)) return false;
      const d = q[4], foot = d === 'zp' ? [q[0], q[1] - 2, q[2], q[1] - 1] : d === 'zn' ? [q[0], q[3] + 1, q[2], q[3] + 2] : d === 'xp' ? [q[0] - 2, q[1], q[0] - 1, q[3]] : [q[2] + 1, q[1], q[2] + 2, q[3]];
      return this.free(r, foot[0], foot[1], foot[2], foot[3], 0, 8);
    },
    ramp(r, q, mat) {
      const [ux0, uz0, ux1, uz1, dir] = q;
      for (let ux = ux0; ux <= ux1; ux++) for (let uz = uz0; uz <= uz1; uz++)
        for (let x = ux * 2; x < ux * 2 + 2; x++) for (let z = uz * 2; z < uz * 2 + 2; z++) {
          const k = dir === 'xp' ? x - ux0 * 2 : dir === 'xn' ? ux1 * 2 + 1 - x : dir === 'zp' ? z - uz0 * 2 : uz1 * 2 + 1 - z;
          const h = Math.min(Y, k + 1);
          for (let y = 0; y < h; y++) if (!r.get(x, y, z)) r.set(x, y, z, y === h - 1 ? mat[1] : mat[0]);
        }
    },
    // barandilla en el borde de la losa (un vóxel de grueso, 3 de alto, postes cada 2 unidades) salvo en los huecos
    rails(r, ux0, uz0, ux1, uz1, mat, gaps) {
      const gap = (ux, uz) => gaps.some((g) => ux >= g[0] && ux <= g[2] && uz >= g[1] && uz <= g[3]);
      const put = (ux, uz, dx, dz) => {
        if (gap(ux + dx, uz + dz)) return;
        for (let i = 0; i < 2; i++) {
          const x = dx ? ux * 2 + (dx > 0 ? 1 : 0) : ux * 2 + i, z = dz ? uz * 2 + (dz > 0 ? 1 : 0) : uz * 2 + i;
          const post = (dx ? uz : ux) % 2 === 0 && i === 0;
          for (let y = Y; y < Y + (post ? 4 : 3); y++) if (r.inBounds(x, y, z) && !r.get(x, y, z)) r.set(x, y, z, y === Y + 2 && !post ? mat[1] : mat[2]);
        }
      };
      for (let ux = ux0; ux <= ux1; ux++) { put(ux, uz0, 0, -1); put(ux, uz1, 0, 1); }
      for (let uz = uz0; uz <= uz1; uz++) { put(ux0, uz, -1, 0); put(ux1, uz, 1, 0); }
    },
    light(r, ux, uz, c) { r.features.push({ kind: 'light', x: r.uX(ux) + 0.25, y: Y * VX.S + 1.3, z: r.uZ(uz) + 0.25, r: 8, c: c || [1.1, 0.55, 0.18] }); },
    brazierUp(r, ux, uz) { r.queue('brazier', r.uX(ux) + 0.5, r.uZ(uz) + 0.5, { rot: 0, y: Y * VX.S, margin: 1, keep: true }); this.light(r, ux, uz); },

    // monta la losa con sus escaleras (prueba lados y posiciones hasta que caben 1 o 2)
    build(r, ux0, uz0, ux1, uz1, sides, want, avoid) {   // avoid: [a0, a1] tramo (a lo largo) donde no puede ir una escalera (el lago)
      if (!this.free(r, ux0, uz0, ux1, uz1, Y - SLAB, Y + CLEAR)) return false;
      const mat = MAT(VX.Blocks, r.zone || 0), ramps = [];
      for (const side of M.shuffle ? M.shuffle(sides.slice()) : sides) {
        const len = side === 'zn' || side === 'zp' ? ux1 - ux0 : uz1 - uz0;
        if (len < RW) continue;
        const a0 = side === 'zn' || side === 'zp' ? ux0 : uz0;
        for (const f of [0.15, 0.7, 0.4, 0, 1]) {
          const at = a0 + Math.round((len - RW + 1) * f), q = this.rampRect(ux0, uz0, ux1, uz1, side, at);
          if (avoid && at + RW - 1 >= avoid[0] - 1 && at <= avoid[1] + 1) continue;
          if (ramps.some((p) => !(q[2] + 1 < p[0] || q[0] > p[2] + 1 || q[3] + 1 < p[1] || q[1] > p[3] + 1))) continue;
          if (this.rampFits(r, q)) { ramps.push(q); break; }
        }
        if (ramps.length >= want) break;
      }
      if (!ramps.length) return false;
      this.deck(r, ux0, uz0, ux1, uz1, mat);
      for (const q of ramps) this.ramp(r, q, mat);
      this.rails(r, ux0, uz0, ux1, uz1, mat, ramps);
      return true;
    },

    // lo de debajo de la pasarela: según el bioma, agua (lago o fango), ácido, lava, esporas o vacío
    poolKind(r) {
      const z = r.zone || 0, Z = VX.ZONES[z], hz = Z && Z.hazard;
      if (z === 3) return 'lava';
      if (hz && hz !== 'spikes' && Math.random() < 0.45) return hz;
      return 'water';
    },
    pool(r, ux0, uz0, ux1, uz1) {
      const kind = this.poolKind(r);
      if (!r.addSpikes(ux0, uz0, ux1, uz1, kind)) return false;
      // fuera lo que la plantilla quería poner ahí
      const wx0 = r.uX(ux0) - 0.3, wx1 = r.uX(ux1 + 1) + 0.3, wz0 = r.uZ(uz0) - 0.3, wz1 = r.uZ(uz1 + 1) + 0.3;
      r.pending = r.pending.filter((q) => !(q.x > wx0 && q.x < wx1 && q.z > wz0 && q.z < wz1) || (q.opts && q.opts.y > 2));
      return true;
    },
    // ¿suelo libre a ras (sin bloques) para el lago?
    floorFree(r, ux0, uz0, ux1, uz1) {
      for (let ux = ux0; ux <= ux1; ux++) for (let uz = uz0; uz <= uz1; uz++) {
        if (ux < 3 || uz < 3 || ux > r.w - 4 || uz > r.d - 4 || this.nearDoor(r, ux, uz)) return false;
        for (let x = ux * 2; x < ux * 2 + 2; x++) for (let z = uz * 2; z < uz * 2 + 2; z++) for (let y = 0; y < 6; y++) { const t = r.get(x, y, z); if (t && t !== VX.Blocks.PROP) return false; }
      }
      return true;
    },
    // alijo arriba: oro y a veces un cofre (lo pone el spawner al entrar)
    stash(r, ux, uz) {
      r.features.push({ kind: 'stash', x: r.uX(ux) + 0.5, y: Y * VX.S, z: r.uZ(uz) + 0.5 });
      r.queue(M.choice(['sack', 'crate', 'barrel']), r.uX(ux + 2) + 0.25, r.uZ(uz) + 0.25, { y: Y * VX.S, margin: 1, keep: true });
      this.light(r, ux, uz, [1.1, 0.8, 0.35]);
    },

    // pasarela de lado a lado (4 de ancho) a un tercio de la sala, con dos escaleras, cruzando un lago
    bridge(r) {
      const alongX = Math.random() < 0.5, W = 3;
      if (alongX) {
        const uz = Math.round(r.d * M.rand(0.26, 0.74)) - 1, ux0 = 4, ux1 = r.w - 5;
        const L = ux1 - ux0, c0 = M.rand(0.3, 0.7), p0 = ux0 + Math.round(L * (c0 - 0.17)), p1 = ux0 + Math.round(L * (c0 + 0.17));
        if (!this.floorFree(r, p0, uz - 1, p1, uz + W + 1)) return false;
        if (!this.build(r, ux0, uz, ux1, uz + W, ['zn', 'zp'], 2, [p0, p1])) return false;
        this.pool(r, p0, uz - 1, p1, uz + W + 1);
        this.light(r, Math.round(r.w / 2) - 1, uz + 1, [0.9, 0.7, 0.4]);
        return true;
      }
      const ux = Math.round(r.w * M.rand(0.26, 0.74)) - 1, uz0 = 4, uz1 = r.d - 5;
      const L = uz1 - uz0, c0 = M.rand(0.3, 0.7), p0 = uz0 + Math.round(L * (c0 - 0.17)), p1 = uz0 + Math.round(L * (c0 + 0.17));
      if (!this.floorFree(r, ux - 1, p0, ux + W + 1, p1)) return false;
      if (!this.build(r, ux, uz0, ux + W, uz1, ['xn', 'xp'], 2, [p0, p1])) return false;
      this.pool(r, ux - 1, p0, ux + W + 1, p1);
      this.light(r, ux + 1, Math.round(r.d / 2) - 1, [0.9, 0.7, 0.4]);
      return true;
    },
    // balcón contra una pared (lejos de las puertas), 6 de fondo y media pared de largo, con su alijo
    balcony(r) {
      const side = M.choice(['zn', 'zp', 'xn', 'xp']), Dp = 5;
      if (side === 'zn' || side === 'zp') {
        const len = Math.round(r.w * M.rand(0.3, 0.42)), ux0 = M.choice([3, r.w - 4 - len]), ux1 = ux0 + len;
        const uz0 = side === 'zn' ? 3 : r.d - 4 - Dp, uz1 = uz0 + Dp;
        if (!this.build(r, ux0, uz0, ux1, uz1, [side === 'zn' ? 'zp' : 'zn', ux0 === 3 ? 'xp' : 'xn'], 1)) return false;
        this.stash(r, ux0 === 3 ? ux0 + 1 : ux1 - 3, side === 'zn' ? uz0 + 1 : uz1 - 2);
        return true;
      }
      const len = Math.round(r.d * M.rand(0.3, 0.42)), uz0 = M.choice([3, r.d - 4 - len]), uz1 = uz0 + len;
      const ux0 = side === 'xn' ? 3 : r.w - 4 - Dp, ux1 = ux0 + Dp;
      if (!this.build(r, ux0, uz0, ux1, uz1, [side === 'xn' ? 'xp' : 'xn', uz0 === 3 ? 'zp' : 'zn'], 1)) return false;
      this.stash(r, side === 'xn' ? ux0 + 1 : ux1 - 3, uz0 === 3 ? uz0 + 1 : uz1 - 2);
      return true;
    },
    // plataforma de vigía (8 × 8) con una escalera y el alijo arriba
    tower(r) {
      const s = 7, ux0 = M.randInt(8, r.w - 9 - s), uz0 = M.randInt(8, r.d - 9 - s);
      if (!this.build(r, ux0, uz0, ux0 + s, uz0 + s, ['zn', 'zp', 'xn', 'xp'], 1)) return false;
      this.stash(r, ux0 + 2, uz0 + 3);
      return true;
    },
  };

  VX.Heights = Heights;
})();
