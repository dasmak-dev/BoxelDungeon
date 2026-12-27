// Una habitación: rejilla de vóxeles (0,25 m) dividida en chunks para el render.
// Puede tener puertas en sus 4 lados: una de entrada y hasta 3 salidas.
// Las plantillas trabajan en "unidades" de 0,5 m (K = 2 vóxeles por unidad).
// Lados: 'zp' (+Z), 'zn' (-Z), 'xp' (+X), 'xn' (-X).
(function () {
  const S = VX.S, K = VX.K, CH = 16;
  const tmpCol = [0, 0, 0, 0];
  const ao8 = [1, 1, 1, 1, 1, 1, 1, 1];
  const OPP = { zp: 'zn', zn: 'zp', xp: 'xn', xn: 'xp' };
  const INWARD = { zn: [0, 1], zp: [0, -1], xn: [1, 0], xp: [-1, 0] };
  const DRAWQ = new Float64Array(8192);   // (0.67) cola de trozos visibles, para ordenarlos por distancia

  class Room {
    // opts: { entrance: lado | null, exits: [lados], maxD: unidades }
    constructor(index, type, template, opts = {}) {
      const M = VX.M;
      this.index = index;
      this.type = type;            // start | normal | shop | reward | boss | save
      this.template = template;
      this.name = template.name;
      this.w = M.randInt(template.w[0], template.w[1]) & ~1;
      if (opts.maxW && this.w > opts.maxW) this.w = Math.max(16, opts.maxW) & ~1;
      let d = M.randInt(template.d[0], template.d[1]);
      if (opts.maxD) d = Math.min(d, opts.maxD);
      this.d = Math.max(22, d) & ~1;
      // techo según el bioma (más alto en la Forja); algunas plantillas piden más
      const zh = (VX.ZONES && VX.ZONES[opts.zone || 0] && VX.ZONES[opts.zone || 0].ceil) || 12;
      this.h = Math.max(template.h || 10, (type === 'normal' || type === 'boss') ? zh : 11);
      // (0.66.1) las salas que van a tener una pasarela o un balcón, más altas (1,5 m)
      if (VX.Heights && VX.Heights.plan(this, template, type)) this.h += VX.Heights.UP;
      this.W = this.w * K; this.D = this.d * K; this.H = this.h * K;
      this.cu = this.w / 2; this.cuz = this.d / 2;
      this.cx = this.W / 2; this.cz = this.D / 2;
      this.ox = 0; this.oz = 0;
      this.entrance = opts.entrance || null;
      this.zone = opts.zone || 0;
      this.exits = opts.exits || [];
      this.doors = {};
      if (this.entrance) this.doors[this.entrance] = { role: 'entrance', closed: false, neighbor: null };
      for (const s of this.exits) this.doors[s] = { role: 'exit', closed: true, neighbor: null, type: null };
      // base del techo (donde acaban las paredes) y, en la mazmorra, techo de bloques con su relieve:
      // la rejilla crece hacia arriba lo que haga falta para la bóveda
      this.ceilBase = this.H - 4;
      if (type !== 'horde' && VX.Ceilings) { this.ceilPlan = VX.Ceilings.plan(this); this.H = this.ceilBase + 4 + this.ceilPlan.maxH; }
      const n = this.W * this.H * this.D;
      this.grid = new Uint8Array(n);
      this.hp = new Float32Array(n);
      this.CW = Math.ceil(this.W / CH); this.CD = Math.ceil(this.D / CH);
      this.chunkDirty = new Uint8Array(this.CW * this.CD).fill(1);
      this.chunks = [];
      this.anyDirty = true;
      this.ceiling = null;
      this.cleared = false;
      this.entered = false;
      this.features = [];
      this.torches = [];
      this.walk = null;
      this.hmap = null;
      this.nav = null; this.navDirty = false; this.navT = 0; this.navLive = false;
      this.mapVersion = 0;
      this.pendingWaves = 0;
      this.spikes = [];
      this.props = [];        // objetos destructibles (vóxel fino)
      this.decor = [];        // decoración estática
      this.pending = [];      // objetos pedidos por la plantilla (se colocan tras el relieve)
      this.propsDirty = true;
      this.decorBatch = null; this.propBatch = null;
      this.decorBoxes = [];   // cajas sueltas de decoración (vigas, etc.)
    }

    // La plantilla pide un objeto en (x, z) metros; se coloca al final de build()
    queue(type, x, z, opts, stack = 1) { this.pending.push({ type, x, z, opts, stack }); }

    // Trampa de púas en un rectángulo de unidades (sale y se esconde periódicamente)
    // kind: 'spikes' (salen y se esconden), 'lava' o 'acid' (siempre activos)
    addSpikes(ux0, uz0, ux1, uz1, kind = 'spikes') {
      const a = Math.max(2, Math.min(ux0, ux1)), b = Math.min(this.w - 3, Math.max(ux0, ux1));
      const c = Math.max(2, Math.min(uz0, uz1)), d = Math.min(this.d - 3, Math.max(uz0, uz1));
      for (let ux = a; ux <= b; ux++) for (let uz = c; uz <= d; uz++) if (this.isReservedU(ux, uz)) return false;
      this.spikes.push({ kind, ux0: a, uz0: c, ux1: b, uz1: d, phase: this.spikes.length * 0.9 + Math.random() * 0.4 });
      this.walk = null;
      return true;
    }

    // Charcos/trampas al azar en zonas llanas y libres
    addRandomHazards(kind, n, mn = 2, mx = 4) {
      for (let i = 0, tries = 0; i < n && tries < 60; tries++) {
        const sw = VX.M.randInt(mn, mx), sd = VX.M.randInt(mn, mx);
        if (sw + 9 > this.w || sd + 13 > this.d) continue;
        const ux = VX.M.randInt(4, this.w - 5 - sw), uz = VX.M.randInt(6, this.d - 7 - sd);
        let free = true;
        for (let x = ux; x < ux + sw && free; x++) for (let z = uz; z < uz + sd; z++) if (this.isReservedU(x, z)) { free = false; break; }
        for (let x = ux * 2; x < (ux + sw) * 2 && free; x++)
          for (let z = uz * 2; z < (uz + sd) * 2; z++) if (this.grid[this.idx(x, 0, z)]) { free = false; break; }
        if (free && this.addSpikes(ux, uz, ux + sw - 1, uz + sd - 1, kind)) i++;
      }
    }

    place(ox, oz) { this.ox = ox; this.oz = oz; }

    // Despeja un pasillo delante de cada puerta: ninguna estructura, relieve ni objeto puede tapar la
    // entrada o la salida. (0.66) Se hace dos veces: tras la plantilla y, al final de todo (final = true),
    // otra vez más ancho, por lo que se añade después (techo, trampas, objetos, detalle del suelo…).
    // Lo que pasa por encima de la puerta sin tocar el suelo (una galería, un puente) se queda.
    clearDoorways(final = false) {
      const BL = VX.Blocks, cu = Math.round(this.cu * 2), cuz = Math.round(this.cuz * 2);
      const half = 8, depth = 16, DH = 12;   // DH: alto de la puerta (vóxeles). (0.66.3) la segunda pasada, igual que la primera (más honda excavaba un foso)
      for (const s in this.doors) {
        let x0, x1, z0, z1;
        if (s === 'zn') { x0 = cu - half; x1 = cu + half; z0 = 2; z1 = 2 + depth; }
        else if (s === 'zp') { x0 = cu - half; x1 = cu + half; z0 = this.D - 2 - depth; z1 = this.D - 2; }
        else if (s === 'xn') { z0 = cuz - half; z1 = cuz + half; x0 = 2; x1 = 2 + depth; }
        else { z0 = cuz - half; z1 = cuz + half; x0 = this.W - 2 - depth; x1 = this.W - 2; }
        for (let z = Math.max(2, z0); z < Math.min(this.D - 2, z1); z++)
          for (let x = Math.max(2, x0); x < Math.min(this.W - 2, x1); x++) {
            // ¿la columna toca el suelo (hasta la altura de la puerta)? entonces fuera entera; si no, es algo que pasa por encima
            let low = false;
            for (let y = 0; y < DH && !low; y++) { const t = this.grid[this.idx(x, y, z)]; if (t && t !== BL.BEDROCK) low = true; }
            if (!low) continue;
            for (let y = 0; y < this.ceilBase; y++) {
              const i = this.idx(x, y, z), t = this.grid[i];
              if (t && t !== BL.BEDROCK) { this.grid[i] = 0; this.hp[i] = 0; }
            }
            if (final) this.markDirty(x, z);
          }
        // los objetos (de la plantilla, o ya colocados) que caigan en el pasillo, fuera
        const wx0 = (this.ox + x0) * S, wx1 = (this.ox + x1) * S, wz0 = (this.oz + z0) * S, wz1 = (this.oz + z1) * S;
        this.pending = this.pending.filter((q) => !(q.x > wx0 - 0.3 && q.x < wx1 + 0.3 && q.z > wz0 - 0.3 && q.z < wz1 + 0.3));
        if (final) {
          const PV = VX.PV;
          this.props = this.props.filter((p) => {
            if (p.dead || p.oy > 2.6) return true;   // lo colgado del techo no estorba
            const px0 = p.ox, px1 = p.ox + p.w * PV, pz0 = p.oz, pz1 = p.oz + p.d * PV;
            if (px1 <= wx0 || px0 >= wx1 || pz1 <= wz0 || pz0 >= wz1) return true;
            for (const n of p.cells) if (this.grid[n] === BL.PROP) this.grid[n] = 0;
            return false;
          });
          this.propsDirty = true;
          // trampas (púas, ácido…) que pisen el pasillo, fuera
          const ux0 = x0 / 2, ux1 = x1 / 2, uz0 = z0 / 2, uz1 = z1 / 2;
          this.spikes = this.spikes.filter((sp) => sp.ux1 + 1 <= ux0 || sp.ux0 >= ux1 || sp.uz1 + 1 <= uz0 || sp.uz0 >= uz1);
        }
      }
      this.walk = null;
    }

    // (0.66.3) El pasillo despejado delante de una puerta puede acabar contra una terraza, un cerro o una
    // plataforma (el despeje la corta en vertical): entrabas a un foso con un muro delante y tenías que romperlo.
    // Aquí se talla una rampa de escalones (1 vóxel por vóxel) desde el fondo del pasillo hasta arriba.
    doorRamps() {
      const BL = VX.Blocks, W = this.W, D = this.D, H = this.H, cu = Math.round(this.cu * 2), cuz = Math.round(this.cuz * 2);
      const D0 = 18, HALF = 8, RW = 6;   // fondo del pasillo (vóxeles desde la pared), medio ancho del pasillo y de la rampa
      const col = (x, z) => { let h = 0; while (h < H && this.grid[this.idx(x, h, z)]) h++; return h; };
      const hasProp = (x, z, h) => { for (let y = 0; y <= h && y < H; y++) if (this.grid[this.idx(x, y, z)] === BL.PROP) return true; return false; };
      let changed = false;
      for (const s in this.doors) {
        const at = (a, d) => s === 'zn' ? [cu + a, d] : s === 'zp' ? [cu + a, D - 1 - d] : s === 'xn' ? [d, cuz + a] : [W - 1 - d, cuz + a];
        const ok = (x, z) => x >= 2 && z >= 2 && x < W - 2 && z < D - 2;
        // ¿el pasillo acaba contra algo alto?
        let blocked = 0, n = 0;
        const hs = [];
        for (let a = -HALF; a < HALF; a++) {
          const [x, z] = at(a, D0); if (!ok(x, z)) continue;
          n++; if (col(x, z) > 2) blocked++;
          const [x2, z2] = at(a, D0 + 1); if (ok(x2, z2)) hs.push(col(x2, z2));
        }
        if (!n || blocked < n * 0.4 || !hs.length) continue;
        hs.sort((p, q) => p - q);
        const Hp = hs[Math.floor(hs.length / 2)];
        if (Hp <= 2 || Hp > 16) continue;   // llano, o un muro alto (no una terraza): se deja
        for (let a = -RW; a < RW; a++)
          for (let i = 0; i < Hp + 1; i++) {
            const [x, z] = at(a, D0 + i); if (!ok(x, z)) continue;
            const t = Math.min(Hp, i + 1), hc = col(x, z);
            if (hasProp(x, z, Math.max(hc, t))) continue;
            if (hc > t) {
              if (hc > Hp + 4) continue;   // un muro encima de la terraza: no se toca (la barandilla, sí)
              for (let y = t; y < hc; y++) { const k = this.idx(x, y, z); this.grid[k] = 0; this.hp[k] = 0; }
            } else if (hc < t) {
              const m = hc > 0 ? this.grid[this.idx(x, hc - 1, z)] : BL.STONE;
              for (let y = hc; y < t; y++) this.set(x, y, z, m || BL.STONE);
            }
            this.markDirty(x, z); changed = true;
          }
      }
      if (changed) this.walk = null;
    }

    // (0.67) Revisión de la sala ya hecha, sobre el mapa de caminos:
    //  - cada puerta tiene que dar a la zona principal (la que se recorre andando desde el suelo);
    //  - los suelos altos grandes (pisos, terrazas, pasarelas) tienen que estar unidos a ella.
    audit() {
      this.keepNavAll = true; this.walk = null;
      const nav = VX.Nav.build(this); this.nav = nav; this.keepNavAll = false; this.navDirty = false;
      const { cs, h, w, w0, n } = nav, W = this.W, STEP = VX.Nav.STEP;
      let mainN = 0; for (let i = 0; i < n; i++) if (w[i]) mainN++;
      const bad = [];
      for (const s in this.doors) {
        const c = this.doorCellCenter(s), k = INWARD[s];
        let ok = false;
        for (let d = 5; d <= 14 && !ok; d++) for (let a = -5; a <= 5 && !ok; a++) {
          const x = Math.round(c[0] + k[0] * d + (k[0] ? 0 : a)), z = Math.round(c[1] + k[1] * d + (k[1] ? 0 : a));
          if (x < 1 || z < 1 || x >= W - 1 || z >= this.D - 1) continue;
          const cc = z * W + x;
          for (let j = cs[cc]; j < cs[cc + 1]; j++) if (w[j] && h[j] <= 6) { ok = true; break; }
        }
        if (!ok) bad.push(s);
      }
      const ups = [];
      if (w0) {
        const comp = new Int32Array(n).fill(-1), col = nav.col, WD = W * this.D, PROP = VX.Blocks.PROP;
        const q = new Int32Array(n);
        // encima de un objeto (la fuente, un armario…) no es un piso
        for (let k = 0; k < n; k++) if (w0[k] && !w[k] && h[k] > 0 && this.grid[(h[k] - 1) * WD + col[k]] === PROP) comp[k] = -2;
        for (let s0 = 0; s0 < n; s0++) {
          if (!w0[s0] || w[s0] || h[s0] < 5 || h[s0] > Math.min(14, this.ceilBase - 7) || comp[s0] !== -1) continue;   // más de 3,5 m: lo alto de un hongo, de un crisol… no es un piso   // lo de encima del techo no cuenta
          let qh = 0, qt = 0; comp[s0] = ups.length; q[qt++] = s0;
          while (qh < qt) {
            const a = q[qh++], c = col[a], cx = c % W, ha = h[a];
            for (let d = 0; d < 4; d++) {
              const nb = d === 0 ? (cx < W - 1 ? c + 1 : -1) : d === 1 ? (cx > 0 ? c - 1 : -1) : d === 2 ? (c + W < WD ? c + W : -1) : (c >= W ? c - W : -1);
              if (nb < 0) continue;
              for (let j = cs[nb]; j < cs[nb + 1]; j++) if (w0[j] && !w[j] && comp[j] === -1 && Math.abs(h[j] - ha) <= STEP) { comp[j] = ups.length; q[qt++] = j; }
            }
          }
          let minH = 99; for (let i = 0; i < qt; i++) minH = Math.min(minH, h[q[i]]);
          ups.push({ nodes: Array.from(q.subarray(0, qt)), size: qt, minH });
        }
      }
      // sin pisos hechos a propósito (escaleras, pasarelas), lo alto suelto es decoración (calderas, raíces…): sólo cuenta lo que baja al suelo
      const floors = this.hasFloors || !!this.hPlan;
      return { bad, ups: ups.filter((u) => u.size >= 40 && (floors || u.minH <= 4)), mainN, nav };
    }

    // (0.67) Une una zona suelta (un piso alto sin subida, o media sala separada por un muro) con la zona
    // principal: busca el tramo recto más corto entre las dos y levanta ahí una escalera de 4 vóxeles de
    // ancho (sólo rellena: nunca excava). Devuelve false si no cabe en ningún sitio.
    stairBetween(up, nav, lowOnly = false) {
      const { cs, h, w, col } = nav, W = this.W, D = this.D, WD = W * D, BL = VX.Blocks, CLR = VX.Nav.CLEAR + 1;
      const inC = new Map(); for (const k of up.nodes) inC.set(col[k], h[k]);
      const mainAt = (c, hh) => { for (let j = cs[c]; j < cs[c + 1]; j++) if (w[j] && Math.abs(h[j] - hh) <= 1) return true; return false; };
      const mainH = (c) => { let best = -1; for (let j = cs[c]; j < cs[c + 1]; j++) if (w[j]) best = Math.max(best, h[j]); return best; };
      const g0 = (x, z) => h[cs[z * W + x]];
      const doorZone = (x, z) => { for (const s in this.doors) { const c = this.doorCellCenter(s), k = INWARD[s]; const dd = (x - c[0]) * k[0] + (z - c[1]) * k[1], lat = Math.abs(k[0] ? z - c[1] : x - c[0]); if (dd >= 0 && dd < 22 && lat < 11) return true; } return false; };
      const spikeAt = (x, z) => this.spikes.some((sp) => x >= sp.ux0 * 2 && x < (sp.ux1 + 1) * 2 && z >= sp.uz0 * 2 && z < (sp.uz1 + 1) * 2);
      const freeAbove = (x, z, t) => { for (let y = t; y < t + CLR && y < this.H; y++) { const b = this.grid[this.idx(x, y, z)]; if (b) return false; } return t + CLR < this.ceilBase; };
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let best = null;
      for (const [c0, he] of inC) {
        if (lowOnly && he > 4) continue;   // sala sin pisos: sólo se une un rincón del suelo, no lo alto de una raíz
        const ex = c0 % W, ez = (c0 / W) | 0;
        for (const [dx, dz] of DIRS) {
          const px = -dz, pz = dx;   // a lo ancho
          // los 4 carriles empiezan dentro de la zona suelta
          let okE = true;
          for (let o = 0; o < 4 && okE; o++) { const x = ex + px * o, z = ez + pz * o; const hv = inC.get(z * W + x); if (hv === undefined || Math.abs(hv - he) > 1) okE = false; }
          if (!okE) continue;
          for (let L = 2; L <= 26; L++) {
            if (best && L >= best.L) break;
            const mx = ex + dx * L, mz = ez + dz * L;
            if (mx < 3 || mz < 3 || mx >= W - 3 || mz >= D - 3) break;
            const hm = mainH(mz * W + mx);
            if (hm < 0 || Math.abs(hm - he) > L - 1 || (lowOnly && hm > 4)) continue;
            // los 4 carriles acaban en la zona principal
            let okM = true;
            for (let o = 0; o < 4 && okM; o++) { const x = mx + px * o, z = mz + pz * o; if (x < 3 || z < 3 || x >= W - 3 || z >= D - 3 || !mainAt(z * W + x, hm)) okM = false; }
            if (!okM) continue;
            // en medio: sólo se rellena hacia arriba, con hueco libre encima y lejos de puertas y trampas
            let okP = true;
            const cells = [];
            for (let i = 1; i < L && okP; i++) {
              const t = Math.round(he + (hm - he) * i / L);
              for (let o = 0; o < 4 && okP; o++) {
                const x = ex + dx * i + px * o, z = ez + dz * i + pz * o;
                if (x < 3 || z < 3 || x >= W - 3 || z >= D - 3 || doorZone(x, z) || spikeAt(x, z)) { okP = false; break; }
                const gh = g0(x, z);
                if (gh > t) { okP = false; break; }
                if (!freeAbove(x, z, Math.max(gh, t))) { okP = false; break; }
                cells.push([x, z, gh, t]);
              }
            }
            if (okP) best = { L, cells };
          }
        }
      }
      if (!best) return false;
      for (const [x, z, gh, t] of best.cells) {
        const m = gh > 0 ? this.grid[this.idx(x, gh - 1, z)] : 0;
        const mat = m && m !== BL.PROP && VX.Blocks.info[m] && VX.Blocks.info[m].solid ? m : BL.STONE;
        for (let y = gh; y < t; y++) this.set(x, y, z, mat);
        this.markDirty(x, z);
      }
      this.walk = null;
      (this.stairsAdded || (this.stairsAdded = [])).push(best.cells[0]);
      return true;
    }

    // (0.67) Revisa la sala y la arregla: une con escaleras lo que se haya quedado suelto. Si algo no
    // tiene arreglo (una puerta que no da a ninguna parte), lo apunta y la sala se vuelve a generar.
    validate() {
      const out = { fixed: 0, fatal: null };
      for (let pass = 0; pass < 6; pass++) {
        const a = this.audit();
        // la zona suelta que contiene una puerta mala va primero; luego los pisos sueltos, de mayor a menor
        let target = null;
        if (a.bad.length) {
          const s = a.bad[0], c = this.doorCellCenter(s), k = INWARD[s], nav = a.nav, W = this.W;
          const x = Math.round(c[0] + k[0] * 9), z = Math.round(c[1] + k[1] * 9), cc = z * W + x;
          const node = nav.cs[cc];
          target = a.ups.find((u) => u.nodes.includes(node));
          if (!target) {
            // la puerta da a una zona baja suelta: se busca su grupo a mano
            const grp = this.groupFrom(nav, node);
            if (grp && grp.size >= 20) target = grp;
          }
          if (!target) { out.fatal = 'puerta ' + s; break; }
        } else if (a.ups.length) target = a.ups.sort((p, q) => q.size - p.size)[0];
        else break;
        if (!this.stairBetween(target, a.nav, !(this.hasFloors || this.hPlan))) { if (a.bad.length) { out.fatal = 'puerta ' + a.bad[0]; break; } out.unfixed = (out.unfixed || 0) + 1; break; }
        out.fixed++;
      }
      this.walk = null; this.nav = null;
      return out;
    }
    groupFrom(nav, s0) {
      const { cs, h, w0, col } = nav, W = this.W, WD = W * this.D, STEP = VX.Nav.STEP;
      if (!w0 || !w0[s0] || nav.w[s0]) return null;
      const seen = new Set([s0]), q = [s0];
      for (let qh = 0; qh < q.length; qh++) {
        const a = q[qh], c = col[a], cx = c % W;
        for (const nb of [cx < W - 1 ? c + 1 : -1, cx > 0 ? c - 1 : -1, c + W < WD ? c + W : -1, c >= W ? c - W : -1]) {
          if (nb < 0) continue;
          for (let j = cs[nb]; j < cs[nb + 1]; j++) if (w0[j] && !nav.w[j] && !seen.has(j) && Math.abs(h[j] - h[a]) <= STEP) { seen.add(j); q.push(j); }
        }
      }
      return { nodes: q, size: q.length };
    }

    build() {
      this.buildShell();
      this.template.build(this);
      if (this.template.relief) this.template.relief(this);
      if (VX.BiomeDecor) VX.BiomeDecor.apply(this);   // pilastras, nichos, entibados, raíces… según el bioma
      if (VX.BiomeDecor && !this.gfog) this.gfog = VX.BiomeDecor.fogFor(this);   // niebla baja
      if (VX.Heights) VX.Heights.add(this);   // (0.66) una pasarela, un balcón o una plataforma, si caben
      this.clearDoorways();
      if (this.ceilPlan) VX.Ceilings.fill(this);   // el techo, de bloques (y los pilares suben hasta él)
      const Z = VX.ZONES[this.zone || 0];
      if (this.type === 'normal' && Z) {
        if (Z.hazard === 'spikes') { if (Math.random() < 0.3) this.addRandomHazards('spikes', VX.M.randInt(1, 2)); }
        else if (Z.hazard && Math.random() < 0.8) this.addRandomHazards(Z.hazard, VX.M.randInt(1, 3));
        // agua estancada en las Cloacas (y algo en el Jardín): frena y apaga el fuego
        if ((this.zone === 1 && Math.random() < 0.85) || (this.zone === 4 && Math.random() < 0.35)) this.addRandomHazards('water', VX.M.randInt(2, 4), 4, 9);
      }
      this.placeTorches();
      VX.Dress.dress(this);
      if (VX.FloorDetail) VX.FloorDetail.scatter(this);   // detalle del suelo, de bloques
      if (this.candleLit) this.addCandleLights();
      this.clearDoorways(true);   // (0.66) y otra vez al final: nada delante de las puertas
      this.doorRamps();           // (0.66.3) si el pasillo de la puerta acaba en una terraza o un cerro, una rampa para subir
      if (this.type !== 'horde') this.valid = this.validate();   // (0.67) revisión: puertas y pisos unidos
      for (const s in this.doors) this.setDoor(s, this.doors[s].closed);
    }

    // (0.67) cada candelabro de la sala alumbra de verdad (y se apaga si se rompe o con la corriente)
    addCandleLights() {
      const PV = VX.PV;
      let n = 0;
      for (const p of this.props) {
        if (p.type !== 'candles' || n >= 10) continue;
        n++;
        this.features.push({ kind: 'light', candle: p, x: p.ox + p.w * PV / 2, y: p.oy + p.h * PV + 0.08, z: p.oz + p.d * PV / 2, r: 3.6, c: [1.05, 0.58, 0.22], outT: 0, lit: 1 });
      }
    }

    idx(x, y, z) { return (y * this.D + z) * this.W + x; }
    inBounds(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < this.W && y < this.H && z < this.D; }
    get(x, y, z) { return this.inBounds(x, y, z) ? this.grid[this.idx(x, y, z)] : 0; }

    markDirty(x, z) {
      const cx = x >> 4, cz = z >> 4, lx = x & 15, lz = z & 15;
      for (let dz = (lz === 0 ? -1 : 0); dz <= (lz === 15 ? 1 : 0); dz++)
        for (let dx = (lx === 0 ? -1 : 0); dx <= (lx === 15 ? 1 : 0); dx++) {
          const a = cx + dx, b = cz + dz;
          if (a >= 0 && b >= 0 && a < this.CW && b < this.CD) this.chunkDirty[b * this.CW + a] = 1;
        }
      this.anyDirty = true;
    }

    set(x, y, z, t) {
      if (!this.inBounds(x, y, z)) return;
      const i = this.idx(x, y, z);
      this.grid[i] = t;
      this.hp[i] = t ? VX.Blocks.info[t].hp : 0;
      this.markDirty(x, z);
      this.dirtyWalk();
      this.mapVersion++;
    }

    // (0.65) el mapa de caminos se rehace entero (6-10 ms): en plena partida, como mucho cada 0,3 s
    // (cuando los zombis echan abajo una pared se rompen decenas de bloques seguidos); al generar la sala, al momento
    dirtyWalk() { if (this.navLive && this.walk) this.navDirty = true; else this.walk = null; }

    // ---- Ayudantes de diseño (unidades de 0,5 m) ----
    isReservedU(ux, uz) {
      for (const s in this.doors) {
        if (s === 'zn' && Math.abs(ux + 0.5 - this.cu) <= 4 && uz < 9) return true;
        if (s === 'zp' && Math.abs(ux + 0.5 - this.cu) <= 4 && uz > this.d - 10) return true;
        if (s === 'xn' && Math.abs(uz + 0.5 - this.cuz) <= 4 && ux < 9) return true;
        if (s === 'xp' && Math.abs(uz + 0.5 - this.cuz) <= 4 && ux > this.w - 10) return true;
      }
      return false;
    }

    box(x0, y0, z0, x1, y1, z1, t, ignoreReserve = false) {
      const xa = Math.max(2, Math.min(x0, x1)), xb = Math.min(this.w - 3, Math.max(x0, x1));
      const za = Math.max(2, Math.min(z0, z1)), zb = Math.min(this.d - 3, Math.max(z0, z1));
      const ya = Math.max(0, Math.min(y0, y1)), yb = Math.min(this.h - 1, Math.max(y0, y1));
      for (let ux = xa; ux <= xb; ux++)
        for (let uz = za; uz <= zb; uz++) {
          if (!ignoreReserve && this.isReservedU(ux, uz)) continue;
          for (let y = ya * K; y < (yb + 1) * K; y++)
            for (let x = ux * K; x < ux * K + K; x++)
              for (let z = uz * K; z < uz * K + K; z++) this.set(x, y, z, t);
        }
    }

    column(ux, uz, hv, t) {
      if (ux < 2 || uz < 2 || ux > this.w - 3 || uz > this.d - 3 || this.isReservedU(ux, uz)) return;
      for (let x = ux * K; x < ux * K + K; x++)
        for (let z = uz * K; z < uz * K + K; z++) {
          const h = Math.max(1, hv - (Math.random() < 0.35 ? 1 : 0));
          for (let y = 0; y < Math.min(h, this.ceilBase + 2); y++) this.set(x, y, z, t);
        }
    }

    // Columna de terreno (en vóxeles), solo rellena aire
    terrainColumn(x, z, hv) {
      const T = VX.Blocks.TERRAIN;
      for (let y = 0; y < hv; y++) if (!this.grid[this.idx(x, y, z)]) this.set(x, y, z, T);
    }

    // 0 junto a las puertas, 1 lejos de ellas (para que el relieve no bloquee el paso)
    doorMask(x, z) {
      let m = 1;
      for (const s in this.doors) {
        const p = this.doorCellCenter(s);
        const d = Math.hypot(x - p[0], z - p[1]);
        m = Math.min(m, VX.M.smoothstep(10, 26, d));
      }
      return m;
    }

    doorCellCenter(side) {
      if (side === 'zn') return [this.cx, 0];
      if (side === 'zp') return [this.cx, this.D - 1];
      if (side === 'xn') return [0, this.cz];
      return [this.W - 1, this.cz];
    }

    // Centro de la puerta en metros (en el borde interior) y normal hacia dentro
    doorWorld(side) {
      const n = INWARD[side];
      let x, z;
      if (side === 'zn' || side === 'zp') { x = (this.ox + this.cx) * S; z = (this.oz + (side === 'zn' ? 4 : this.D - 4)) * S; }
      else { z = (this.oz + this.cz) * S; x = (this.ox + (side === 'xn' ? 4 : this.W - 4)) * S; }
      return { x, z, nx: n[0], nz: n[1] };
    }

    buildShell() {
      const { W, H, D } = this;
      const BL = VX.Blocks;
      for (let y = 0; y < H; y++)
        for (let z = 0; z < D; z++)
          for (let x = 0; x < W; x++) {
            const m = Math.min(x, z, W - 1 - x, D - 1 - z);
            if (m >= K * 2) continue;
            const i = this.idx(x, y, z);
            let t;
            if (m === 0 || y >= this.ceilBase) t = BL.BEDROCK;
            else {
              // zócalo de sillares, ladrillo de piedra y alguna mancha de musgo
              t = VX.BiomeDecor ? VX.BiomeDecor.shellBlock(this.type === 'shop' ? -1 : (this.zone || 0), x, y, z, this.ceilBase, this.index)
                : (y < 2 ? BL.STONE : VX.M.hash3(x >> 3, y >> 2, (z >> 3) + this.index * 17) < 0.1 ? BL.MOSS : BL.BRICK);
            }
            this.grid[i] = t; this.hp[i] = BL.info[t].hp;
          }
    }

    doorRange(side) {
      if (side === 'zn' || side === 'zp') {
        const z0 = side === 'zn' ? 0 : this.D - 4;
        return { axis: 'z', a0: this.cx - 4, t0: z0, y1: 12 };
      }
      const x0 = side === 'xn' ? 0 : this.W - 4;
      return { axis: 'x', a0: this.cz - 4, t0: x0, y1: 12 };
    }

    // a: coordenada a lo ancho de la puerta, t: a lo grueso del muro
    doorCell(r, a, t, y, v) {
      if (r.axis === 'z') this.set(r.a0 + a, y, r.t0 + t, v);
      else this.set(r.t0 + t, y, r.a0 + a, v);
    }

    setDoor(side, closed) {
      const BL = VX.Blocks;
      const r = this.doorRange(side);
      const gold = this.doors[side] && this.doors[side].goldLock;   // puerta dorada: los herrajes son de oro y brillan
      // portón de dos hojas que ocupa todo el hueco: tablones de madera con
      // herrajes de hierro (bordes, dos bandas y la junta central), simétrico
      for (let a = 0; a < 8; a++)
        for (let y = 0; y < r.y1; y++)
          for (let t = 0; t < 4; t++) {
            const mid = t === 1 || t === 2;
            let v = BL.AIR;
            if (closed && mid) v = Room.doorIron(a, y, r.y1) ? (gold ? BL.LOCKY : BL.DOOR) : (gold && (a === 3 || a === 4) && Math.abs(y - Math.floor(r.y1 / 2)) <= 1 ? BL.LOCKY : BL.DOORWOOD);
            this.doorCell(r, a, t, y, v);
          }
      for (let t = 0; t < 4; t++)
        for (let y = 0; y <= r.y1; y++) {
          this.doorCell(r, -1, t, y, BL.BEDROCK);
          this.doorCell(r, 8, t, y, BL.BEDROCK);
          if (y === r.y1) for (let a = 0; a < 8; a++) this.doorCell(r, a, t, y, BL.BEDROCK);
        }
      if (this.doors[side]) this.doors[side].closed = closed;
    }

    // ¿Este vóxel del portón es hierro? (para el bloque y para la animación)
    static doorIron(a, y, y1) {
      if (a === 0 || a === 7) return true;                        // cantoneras
      if (y === 2 || y === y1 - 3 || y === Math.floor(y1 / 2)) return a !== 3 && a !== 4 ? true : y !== Math.floor(y1 / 2);   // bandas
      if ((a === 3 || a === 4) && y > 3 && y < y1 - 4 && y % 3 === 0) return true;   // remaches de la junta
      if ((a === 2 || a === 5) && y === Math.floor(y1 / 2) - 1) return true;          // tiradores
      return false;
    }

    placeTorches() {
      const BL = VX.Blocks;
      if (this.template && this.template.noTorches) return;   // la tienda se ilumina a su manera
      // algunas salas están a oscuras: sin antorchas, hace falta la linterna (más cuanto más bajas)
      if (this.type === 'normal' && !this.template.lit && Math.random() < 0.28 + Math.min(0.22, this.index * 0.012)) { this.dark = true; return; }
      const y = 8, step = 44;   // pocas antorchas: la linterna es tu luz principal
      const wall = K * 2 - 1;
      const tryAdd = (ax, az, nx, nz) => {
        const tx = ax + nx, tz = az + nz;
        if (Math.random() < 0.3) return;
        if (!this.inBounds(tx, y, tz) || this.get(tx, y, tz) !== 0 || !BL.isSolid(this.get(ax, y, az))) return;
        if (this.get(tx, y - 1, tz) !== 0) return; // enterrada por el relieve
        this.torches.push({
          x: (this.ox + ax + 0.5 + nx * 1.4) * S, y: (y + 0.5) * S + 0.2, z: (this.oz + az + 0.5 + nz * 1.4) * S,
          nx, nz, anchor: [ax, y, az], alive: true, phase: Math.random() * 10,
        });
      };
      for (let z = 12; z < this.D - 12; z += step) {
        if (!(this.doors.xn && Math.abs(z - this.cz) < 12)) tryAdd(wall, z, 1, 0);
        if (!(this.doors.xp && Math.abs(z - this.cz) < 12)) tryAdd(this.W - 1 - wall, z, -1, 0);
      }
      for (let x = 12; x < this.W - 12; x += step) {
        if (!(this.doors.zn && Math.abs(x - this.cx) < 12)) tryAdd(x, wall, 0, 1);
        if (!(this.doors.zp && Math.abs(x - this.cx) < 12)) tryAdd(x, this.D - 1 - wall, 0, -1);
      }
    }

    // ---- Coordenadas ----
    containsG(gx, gz) {
      return gz >= this.oz && gz < this.oz + this.D && gx >= this.ox && gx < this.ox + this.W;
    }
    contains(x, z) { return this.containsG(Math.floor(x / S), Math.floor(z / S)); }
    worldX(x) { return (this.ox + x + 0.5) * S; }
    worldZ(z) { return (this.oz + z + 0.5) * S; }
    uX(ux) { return (this.ox + ux * K) * S; }
    uZ(uz) { return (this.oz + uz * K) * S; }
    centerX() { return (this.ox + this.cx) * S; }
    centerZ() { return (this.oz + this.cz) * S; }

    // ¿El punto está ya bien dentro (pasada la puerta de entrada)?
    insideDeep(x, z) {
      if (!this.contains(x, z)) return false;
      const lx = x / S - this.ox, lz = z / S - this.oz;
      switch (this.entrance) {
        case 'zn': return lz > 6;
        case 'zp': return lz < this.D - 6;
        case 'xn': return lx > 6;
        case 'xp': return lx < this.W - 6;
        default: return true;
      }
    }

    // Mapa transitable. (0.65) Lo construye la navegación por capas (VX.Nav): this.nav tiene todos los
    // suelos de cada columna; this.hmap / this.walk siguen siendo el suelo de abajo, como antes.
    getWalk() {
      if (this.walk) {
        if (!this.navDirty) return this.walk;
        const now = performance.now();
        if (now - this.navT < 300) return this.walk;
      }
      this.nav = VX.Nav.build(this);
      this.navDirty = false; this.navT = performance.now();
      return this.walk;
    }
    getNav() { if (!this.walk) this.getWalk(); return this.nav; }

    // Superficie transitable de la sala (m²)
    walkArea() {
      if (this._area) return this._area;
      const w = this.getWalk();
      let n = 0;
      for (let i = 0; i < w.length; i++) n += w[i];
      return (this._area = n * S * S);
    }

    // Altura del suelo (m) en una posición local de vóxel
    // (0.65) con y (m): el suelo que hay bajo esa altura (pisos de arriba, entreplantas, bajo un puente…)
    groundL(x, z, y) {
      if (x < 0 || z < 0 || x >= this.W || z >= this.D) return 0;
      if (y !== undefined && !this.big) return VX.Nav.surface(this, x, z, y / S) * S;
      this.getWalk();
      return this.hmap[z * this.W + x] * S;
    }

    randomFreeCell(minDistFromPlayer, px, pz, marginU = 3) {
      const walk = this.getWalk();
      const m = marginU * K;
      for (let tries = 0; tries < 400; tries++) {
        const x = VX.M.randInt(m, this.W - 1 - m);
        const z = VX.M.randInt(m, this.D - 1 - m);
        if (!walk[z * this.W + x] || !walk[z * this.W + x + 2] || !walk[z * this.W + x - 2] ||
            !walk[(z + 2) * this.W + x] || !walk[(z - 2) * this.W + x]) continue;
        const wx = this.worldX(x), wz = this.worldZ(z);
        if (Math.hypot(wx - px, wz - pz) < minDistFromPlayer) continue;
        return { x: wx, z: wz };
      }
      return { x: this.centerX(), z: this.centerZ() };
    }

    // ---------------- Malla ----------------
    solidL(x, y, z) {
      if (x < 0 || z < 0 || x >= this.W || z >= this.D || y < 0 || y >= this.H) return 1;
      const t = this.grid[(y * this.D + z) * this.W + x];
      return t && !VX.Blocks.invisible[t] && !VX.Blocks.transparent[t] ? 1 : 0;   // PROP / BARRIER no se ven; el cristal deja ver
    }

    computeAO(x, y, z, out) {
      for (let sz = 0; sz < 2; sz++)
        for (let sy = 0; sy < 2; sy++)
          for (let sx = 0; sx < 2; sx++) {
            let c = -1;
            for (let a = sx - 1; a <= sx; a++)
              for (let b = sy - 1; b <= sy; b++)
                for (let d = sz - 1; d <= sz; d++) c += this.solidL(x + a, y + b, z + d);
            out[sz * 4 + sy * 2 + sx] = Math.max(0.32, Math.min(1.05, 1 - (c - 3) * 0.17));
          }
      return out;
    }

    floorAO(px, pz) {
      let c = 0;
      for (let z = pz - 2; z < pz + 2; z++)
        for (let x = px - 2; x < px + 2; x++) c += this.solidL(x, 0, z);
      return 1 - (c / 16) * 0.85;
    }

    floorTint(c) {
      const Z = VX.ZONES[this.zone || 0].floor;
      let r = c * Z[0], g = c * 0.95 * Z[1], b = c * 1.05 * Z[2];
      if (this.type === 'boss') { r *= 1.25; g *= 0.82; b *= 0.8; }
      else if (this.type === 'shop') { r *= 1.12; g *= 1.04; b *= 0.82; }
      else if (this.type === 'reward' || this.type === 'save') { r *= 0.9; b *= 1.15; }
      return [r, g, b];
    }

    // Lámina de agua encima de una losa con charco: la orilla sale redondeada y mordida
    // (mezcla con las losas vecinas y ruido) en vez de cuadrada. Franjas finas en un lote fijo.
    emitPuddleFilm(batch, gx, gz, T, isP, r, g, b) {
      const I = [];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) I.push(i === 0 && j === 0 ? 1 : isP(gx + i * T, gz + j * T) ? 1 : 0);
      const at = (i, j) => I[(j + 1) * 3 + i + 1];
      const N = T * 4, st = T * S / N, x0 = gx * S, z0 = gz * S;
      for (let vj = 0; vj < N; vj++) {
        const v = (vj + 0.5) / N, fv = v - 0.5, j0 = fv < 0 ? -1 : 0, bv = fv < 0 ? fv + 1 : fv;
        let run = -1, lv = 0;
        const flush = (e) => {
          if (run < 0) return;
          const k = lv === 2 ? 0.34 : lv === 1 ? 0.46 : 0.6;
          batch.box(x0 + (run + e) / 2 * st, 0.004, z0 + (vj + 0.5) * st, (e - run) * st, 0.008, st, r * k, g * k * 1.02, b * k * 1.1, lv ? -1.32 : -1.18);
          run = -1;
        };
        for (let ui = 0; ui <= N; ui++) {
          let lvl = -1;
          if (ui < N) {
            const u = (ui + 0.5) / N, fu = u - 0.5, i0 = fu < 0 ? -1 : 0, au = fu < 0 ? fu + 1 : fu;
            const f = (at(i0, j0) * (1 - au) + at(i0 + 1, j0) * au) * (1 - bv) + (at(i0, j0 + 1) * (1 - au) + at(i0 + 1, j0 + 1) * au) * bv;
            const px = x0 + (ui + 0.5) * st, pz = z0 + (vj + 0.5) * st;
            const e = f - VX.M.vnoise(px * 2.3, pz * 2.3, 17) * 0.3 - VX.M.vnoise(px * 6, pz * 6, 23) * 0.08;
            lvl = e > 0.78 ? 2 : e > 0.6 ? 1 : e > 0.48 ? 0 : -1;
          }
          if (lvl !== lv || lvl < 0) flush(ui);
          if (lvl >= 0 && run < 0) { run = ui; lv = lvl; }
        }
      }
    }

    // ¿Hay charco en esta losa? (manchas grandes y redondeadas, lejos de las paredes)
    isPuddle(gx, gz, damp) {
      const H = VX.M.hash3;
      const n = H(gx >> 3, 91, gz >> 3) * 0.55 + H((gx + 4) >> 2, 92, (gz + 4) >> 2) * 0.3 + H(gx >> 1, 93, gz >> 1) * 0.15;
      return n < 0.12 + damp * 0.16;
    }

    // Desgaste de las paredes: variación de tono a gran escala, musgo en las juntas
    // de abajo y chorretones de humedad que bajan desde el techo
    weather(gx, y, gz, c, damp, inf) {
      const H = VX.M.hash3;
      const big = H(gx >> 3, y >> 2, gz >> 3) * 0.6 + H(gx >> 2, (y >> 1) + 50, gz >> 2) * 0.4;
      const k = 0.86 + big * 0.26;
      c[0] *= k; c[1] *= k; c[2] *= k;
      // musgo: abajo, en las juntas, más en zonas húmedas
      const low = Math.max(0, 1 - y / (4 + damp * 6));
      if (inf.brick && low > 0 && H(gx, y + 7, gz) < low * (0.25 + damp * 0.45) * (0.5 + big)) {
        const m = 0.55 + H(gx, y, gz + 3) * 0.3;
        c[0] = c[0] * (1 - m) + 0.2 * m; c[1] = c[1] * (1 - m) + 0.3 * m; c[2] = c[2] * (1 - m) + 0.12 * m;
      }
      // chorretones verticales de humedad / hollín
      const col = H(gx, 777, gz);
      if (col < 0.1 + damp * 0.1) {
        const len = 5 + Math.floor(H(gx, 778, gz) * 18);
        const top = this.ceilBase;
        if (y >= top - len) {
          const f = 1 - (top - y) / len;
          const d = 0.72 + (1 - f) * 0.2;
          c[0] *= d; c[1] *= d; c[2] *= d * (damp > 0.5 ? 1.04 : 1);
        }
      }
    }

    rebuildChunk(ci, R) {
      let batch = this.chunks[ci];
      if (!batch) batch = this.chunks[ci] = R.createBatch(512, false);
      batch.clear();
      const BL = VX.Blocks;
      const cxi = ci % this.CW, czi = (ci - cxi) / this.CW;
      const x0 = cxi * CH, z0 = czi * CH;
      const x1 = Math.min(this.W, x0 + CH), z1 = Math.min(this.D, z0 + CH);
      this.emitFloor(batch, x0, z0, x1, z1);
      this.emitVoxels(batch, x0, z0, x1, z1);
      batch.upload();
      // cristales del chunk (paneles fusionados, se dibujan con transparencia)
      if (this.hasGlass) {
        if (!this.glassChunks) this.glassChunks = [];
        let gb = this.glassChunks[ci];
        if (!gb) gb = this.glassChunks[ci] = R.createBatch(64, false);
        gb.clear();
        this.emitGlass(gb, x0, z0, x1, z1);
        gb.upload();
      }
      this.chunkDirty[ci] = 0;
    }

    // Fusión voraz de las celdas de cristal en cajas grandes (un panel = una caja)
    emitGlass(batch, x0, z0, x1, z1) {
      const { W, D, H, grid } = this, TR = VX.Blocks.transparent;
      const sx = x1 - x0, sz = z1 - z0;
      const seen = new Uint8Array(sx * sz * H);
      const at = (x, y, z) => (y * sz + (z - z0)) * sx + (x - x0);
      const isG = (x, y, z, t) => grid[(y * D + z) * W + x] === t && !seen[at(x, y, z)];
      const col = [0, 0, 0];
      for (let y = 0; y < H; y++)
        for (let z = z0; z < z1; z++)
          for (let x = x0; x < x1; x++) {
            const t = grid[(y * D + z) * W + x];
            if (!TR[t] || seen[at(x, y, z)]) continue;
            let ex = x + 1; while (ex < x1 && isG(ex, y, z, t)) ex++;
            let ez = z + 1;
            grow: while (ez < z1) { for (let k = x; k < ex; k++) if (!isG(k, y, ez, t)) break grow; ez++; }
            let ey = y + 1;
            growY: while (ey < H) { for (let kz = z; kz < ez; kz++) for (let k = x; k < ex; k++) if (!isG(k, ey, kz, t)) break growY; ey++; }
            for (let yy = y; yy < ey; yy++) for (let kz = z; kz < ez; kz++) for (let k = x; k < ex; k++) seen[at(k, yy, kz)] = 1;
            VX.Blocks.color(t, this.ox + x, y, this.oz + z, col);
            batch.box((this.ox + (x + ex) / 2) * S, ((y + ey) / 2) * S, (this.oz + (z + ez) / 2) * S, (ex - x) * S, (ey - y) * S, (ez - z) * S, col[0], col[1], col[2], -0.95);
          }
    }

    drawGlass(R) {
      if (!this.glassChunks) return;
      for (let i = 0; i < this.glassChunks.length; i++) {
        const b = this.glassChunks[i];
        if (!b || !b.count) continue;
        const cxi = i % this.CW, czi = (i - cxi) / this.CW;
        const cx = (this.ox + cxi * CH + CH / 2) * S, cz = (this.oz + czi * CH + CH / 2) * S;
        if (this.drawDist && Math.hypot(cx - R.camPos[0], cz - R.camPos[2]) > this.drawDist * (R.cullMul || 1)) continue;
        if (!R.visible(cx, this.H * S / 2, cz, CH * S + this.H * S)) continue;
        b.draw();
      }
    }

    // Losas del suelo de un chunk
    inFloorHole(wx, wz) {
      if (!this.floorHoles) return false;
      for (const h of this.floorHoles) if (wx > h.x0 && wx < h.x1 && wz > h.z0 && wz < h.z1) return true;
      return false;
    }

    emitFloor(batch, x0, z0, x1, z1) {
      for (let z = z0; z < z1; z += K)
        for (let x = x0; x < x1; x += K) {
          if (this.solidL(x, 0, z) && this.solidL(x + 1, 0, z + 1) && this.solidL(x + 1, 0, z) && this.solidL(x, 0, z + 1)) continue;
          const gx = this.ox + x, gz = this.oz + z;
          if (this.floorHoles && this.inFloorHole((gx + K / 2) * S, (gz + K / 2) * S)) continue;   // foso de la escalera
          const h = VX.M.hash3(gx, 3, gz), h2 = VX.M.hash3(gx >> 2, 5, gz >> 2);
          let [r, g, b] = this.floorTint(0.24 + h * 0.06 + h2 * 0.04);
          const a00 = this.floorAO(x, z), a10 = this.floorAO(x + K, z), a01 = this.floorAO(x, z + K), a11 = this.floorAO(x + K, z + K);
          ao8[0] = a00; ao8[1] = a10; ao8[2] = a00; ao8[3] = a10;
          ao8[4] = a01; ao8[5] = a11; ao8[6] = a01; ao8[7] = a11;
          // charcos: losas oscuras y brillantes que reflejan las antorchas (zonas húmedas)
          let mat = 0;
          const damp = (VX.ZONES[this.zone || 0].damp || 0);
          if (damp > 0 && this.isPuddle(gx, gz, damp)) {
            const edge = !this.isPuddle(gx + K, gz, damp) || !this.isPuddle(gx - K, gz, damp) || !this.isPuddle(gx, gz + K, damp) || !this.isPuddle(gx, gz - K, damp);
            r *= 0.72; g *= 0.74; b *= 0.8; mat = -0.45; void edge;
            this.emitPuddleFilm(batch, gx, gz, K, (x, z) => this.isPuddle(x, z, damp), r, g, b);
          }
          batch.aobox((gx + K / 2) * S, -0.12, (gz + K / 2) * S, K * S, 0.24, K * S, r, g, b, mat, ao8);
        }
    }

    // Vóxeles visibles de un chunk
    emitVoxels(batch, x0, z0, x1, z1) {
      const BL = VX.Blocks, INV = BL.invisible, TRANS = BL.transparent;
      const { W, D, H, grid } = this;
      for (let y = 0; y < H; y++)
        for (let z = z0; z < z1; z++)
          for (let x = x0; x < x1; x++) {
            const t = grid[(y * D + z) * W + x];
            if (!t || INV[t] || TRANS[t]) continue;
            // en la losa del techo la cara de arriba no se ve nunca (nadie mira desde encima)
            const up = this.solidL(x, y + 1, z) || (y >= this.ceilBase && this.ceilPlan && this.solidL(x, y - 1, z));
            if (this.solidL(x + 1, y, z) && this.solidL(x - 1, y, z) && up &&
                this.solidL(x, y - 1, z) && this.solidL(x, y, z + 1) && this.solidL(x, y, z - 1)) continue;
            const gx = this.ox + x, gz = this.oz + z;
            BL.color(t, gx, y, gz, tmpCol);
            const inf = BL.info[t];
            if (inf.terrain && !up) {
              // superficie del relieve: losas como el suelo
              const hh = VX.M.hash3(gx >> 1, 3, gz >> 1);
              const c = this.floorTint(0.2 + hh * 0.05 + (y * 0.004));
              tmpCol[0] = c[0]; tmpCol[1] = c[1]; tmpCol[2] = c[2];
            }
            if (t === BL.BRICK || t === BL.MOSS || t === BL.BEDROCK || t === BL.STONE || t === BL.CSTONE || t === BL.CROCK || t === BL.CRIB || (inf.terrain && up)) {
              const Zn = VX.ZONES[this.zone || 0], Z = Zn.tint;
              tmpCol[0] *= Z[0]; tmpCol[1] *= Z[1]; tmpCol[2] *= Z[2];
              this.weather(gx, y, gz, tmpCol, Zn.damp || 0, inf);
            }
            if (inf.hp !== Infinity) {
              const k = 0.6 + 0.4 * (this.hp[(y * D + z) * W + x] / inf.hp);
              tmpCol[0] *= k; tmpCol[1] *= k; tmpCol[2] *= k;
            }
            this.computeAO(x, y, z, ao8);
            batch.aobox((gx + 0.5) * S, (y + 0.5) * S, (gz + 0.5) * S, S, S, S, tmpCol[0], tmpCol[1], tmpCol[2], tmpCol[3], ao8);
          }
    }

    // Techo: cada sala tiene un estilo según su bioma y su tipo
    // Estilo de techo de la sala (fijo según su posición, bioma y tipo)
    // Altura (m) de la cara inferior del techo en un punto del mundo
    ceilY(wx, wz) { return this.ceilPlan ? VX.Ceilings.ceilY(this, wx, wz) : this.ceilBase * S; }

    // El techo es parte de la rejilla (ver ceilings.js): no hay lote aparte
    buildCeiling() { this.ceiling = { draw() {}, dispose() {} }; this.ceilingStale = false; this.ceilStyle = this.ceilPlan ? this.ceilPlan.style : null; }

    // Objetos y decoración (vóxel fino)
    updateProps(R) {
      const PV = VX.PV;
      if (!this.decorBatch) {
        const b = this.decorBatch = R.createBatch(4096, false);
        for (const d of this.decor) VX.Props.emitGrid(b, d.m.w, d.m.h, d.m.d, d.m.fill, d.m.col, d.ox, d.oy, d.oz);
        for (const x of this.decorBoxes) b.box(...x);
        b.upload();
      }
      if (this.propsDirty) {
        // Rendimiento: los objetos intactos se agrupan por sectores de 8 m en un solo lote;
        // al tocar uno sale de su sector y pasa a tener lote propio (sólo se rehace ése)
        if (!this.sectors) {
          this.sectors = new Map();
          for (const p of this.props) {
            if (p.touched || p.dead) continue;
            const key = Math.floor(p.cx / 8) + ':' + Math.floor(p.cz / 8);
            let sec = this.sectors.get(key);
            if (!sec) { sec = { list: [], dirty: true, batch: null, x0: 1e9, x1: -1e9, y1: 0, z0: 1e9, z1: -1e9 }; this.sectors.set(key, sec); }
            sec.list.push(p); p.sector = sec; p.dirty = false;
            sec.x0 = Math.min(sec.x0, p.ox); sec.x1 = Math.max(sec.x1, p.ox + p.w * VX.PV);
            sec.z0 = Math.min(sec.z0, p.oz); sec.z1 = Math.max(sec.z1, p.oz + p.d * VX.PV);
            sec.y1 = Math.max(sec.y1, p.oy + p.h * VX.PV);
          }
          for (const sec of this.sectors.values()) {
            sec.cx = (sec.x0 + sec.x1) / 2; sec.cz = (sec.z0 + sec.z1) / 2; sec.cy = sec.y1 / 2;
            sec.rad = Math.hypot(sec.x1 - sec.x0, sec.y1, sec.z1 - sec.z0) / 2;
          }
        }
        for (const p of this.props) {
          if (p.touched && p.sector) { p.sector.list.splice(p.sector.list.indexOf(p), 1); p.sector.dirty = true; p.sector = null; p.dirty = true; }
          if (!p.dirty || p.sector) continue;
          p.dirty = false;
          if (p.dead) { if (p.batch) { p.batch.dispose(); p.batch = null; } continue; }
          const b = p.batch || (p.batch = R.createBatch(256, true));
          b.clear(); p.emit(b); b.upload();
        }
        for (const sec of this.sectors.values()) {
          if (!sec.dirty) continue;
          sec.dirty = false;
          const b = sec.batch || (sec.batch = R.createBatch(2048, false));
          b.clear();
          for (const p of sec.list) p.emit(b);
          b.upload();
        }
        this.propsDirty = false;
      }
    }

    updateMeshes(R, budget) {
      if (this.ceiling && this.ceilingStale) { this.ceiling.dispose(); this.ceiling = null; }
      if (!this.ceiling) this.buildCeiling(R);
      this.updateProps(R);
      if (!this.anyDirty) return 0;
      let n = 0;
      for (let i = 0; i < this.chunkDirty.length; i++) {
        if (!this.chunkDirty[i]) continue;
        if (n >= budget) return n;
        this.rebuildChunk(i, R);
        n++;
      }
      this.anyDirty = false;
      return n;
    }

    draw(R) {
      // en la pasada de sombras de la linterna basta con lo cercano (mapas grandes)
      const far = R.shadowPass && this.drawDist ? 30 : this.drawDist && this.drawDist * (R.cullMul || 1);
      // (0.67) de cerca a lejos: lo de delante tapa lo de detrás y la tarjeta se ahorra pintar lo que no
      // se ve (en la ciudad o el coliseo, con edificios y gradas, hay mucho tapado). Mucho mejor en el móvil
      const vis = DRAWQ; let nv = 0;
      const rad = Math.hypot(CH * S * 0.5, CH * S * 0.5, this.H * S * 0.5) + 0.1, far2 = far ? far * far : 0;
      for (let i = 0; i < this.chunks.length; i++) {
        const b = this.chunks[i];
        if (!b) continue;
        const cxi = i % this.CW, czi = (i - cxi) / this.CW;
        const cx = (this.ox + cxi * CH + CH / 2) * S, cz = (this.oz + czi * CH + CH / 2) * S;
        const d2 = (cx - R.camPos[0]) ** 2 + (cz - R.camPos[2]) ** 2;
        if (far && d2 > far2) continue;
        if (!R.visible(cx, this.H * S * 0.5, cz, rad)) continue;
        if (nv < vis.length) vis[nv++] = Math.floor(d2 * 4) * 65536 + i;   // distancia y número de trozo en un solo número (sin crear objetos)
        else b.draw();
      }
      const list = vis.subarray(0, nv).sort();
      for (let k = 0; k < nv; k++) this.chunks[list[k] % 65536].draw();
      if (this.ceiling) this.ceiling.draw();
      if (this.decorBatch && !(R.shadowPass && this.city)) this.decorBatch.draw();
      if (this.sectors) for (const sec of this.sectors.values()) if (sec.batch && sec.list.length && R.visible(sec.cx, sec.cy, sec.cz, sec.rad)) sec.batch.draw();
      for (const p of this.props) if (p.batch && !p.dead && !p.sector && R.visible(p.cx, p.cy, p.cz, p.rad)) p.batch.draw();
    }

    dispose() {
      if (this.waterBatch) { this.waterBatch.dispose(); this.waterBatch = null; }
      for (const b of this.chunks) if (b) b.dispose();
      if (this.glassChunks) for (const b of this.glassChunks) if (b) b.dispose();
      this.glassChunks = null;
      if (this.ceiling) this.ceiling.dispose();
      if (this.decorBatch) this.decorBatch.dispose();
      for (const p of this.props) { if (p.batch) { p.batch.dispose(); p.batch = null; } p.dirty = true; p.sector = null; }
      if (this.sectors) for (const sec of this.sectors.values()) if (sec.batch) sec.batch.dispose();
      this.sectors = null;
      this.chunks = []; this.ceiling = null; this.decorBatch = null; this.propBatch = null;
      this.propsDirty = true;
    }
  }

  Room.OPP = OPP;
  Room.INWARD = INWARD;
  Room.SIDES = ['zp', 'xn', 'xp', 'zn'];
  VX.Room = Room;
})();
