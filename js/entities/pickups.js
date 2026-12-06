// Oro, objetos de mejora y artículos de la tienda.
(function () {
  const M = VX.M;
  const tmp = [0, 0, 0];

  const SHAPES = {
    heart: ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'],
    quest: ['.XXX.', 'X...X', '..XX.', '.....', '..X..'],
    plus: ['..X..', '..X..', 'XXXXX', '..X..', '..X..'],
    bullet: ['..X..', '.XXX.', '.XXX.', '.XXX.', '.XXX.'],
    bolt: ['...XX', '..XX.', '.XXXX', '..XX.', '.XX..'],
    arrow: ['..X..', '.XXX.', 'X.X.X', '..X..', '..X..'],
    star: ['X.X.X', '.XXX.', 'XXXXX', '.XXX.', 'X.X.X'],
    scroll: ['XXXXX', 'X.X.X', 'XX.XX', 'X.X.X', 'XXXXX'],
    boot: ['.XX..', '.XX..', '.XX..', '.XXXX', '.XXXX'],
    clock: ['.XXX.', 'X.X.X', 'X.XXX', 'X...X', '.XXX.'],
    multi: ['X...X', '.....', '..X..', '.....', 'X...X'],
    mag: ['XXXX.', 'XXXX.', '.XXX.', '.XXX.', '..XX.'],
    pierce: ['.....', '...X.', 'XXXXX', '...X.', '.....'],
    eye: ['.....', '.XXX.', 'XX.XX', '.XXX.', '.....'],
    crystal: ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
    auto: ['XXXX.', 'XX...', 'XXXX.', 'XX...', 'XXXX.'],
    skull: ['.XXX.', 'XXXXX', 'X.X.X', 'XXXXX', '.X.X.'],
    coin: ['.XXX.', 'XX.XX', 'X.X.X', 'XX.XX', '.XXX.'],
    chest: ['.XXX.', 'XXXXX', 'XX.XX', 'XXXXX', 'XXXXX'],
    key: ['.XXX.', '.X.X.', '.XXX.', '..X..', '..XX.'],
    grenade: ['..XX.', '.XX.X', 'XXXX.', 'XXXX.', '.XX..'],
    bottle: ['..X..', '..X..', '.XXX.', '.XXX.', '.XXX.'],
    decoy: ['X...X', '.X.X.', '..X..', '.XXX.', '.XXX.'],
    scope: ['.....', 'XXXXX', 'X.X.X', 'XXXXX', '..X..'],
    blade: ['....X', '...X.', '..X..', 'XX...', 'X....'],
    flame: ['..X..', '.XX..', '.XXX.', 'XXXXX', '.XXX.'],
    drop: ['..X..', '.XXX.', 'XXXXX', 'XXXXX', '.XXX.'],
    bell: ['..X..', '.XXX.', '.XXX.', 'XXXXX', '..X..'],
  };
  // Precalcular offsets
  const SHAPE_VOX = {};
  for (const k in SHAPES) {
    const rows = SHAPES[k], out = [];
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] === 'X') {
        out.push([i - 2, 2 - j, -0.5]); out.push([i - 2, 2 - j, 0.5]);
      }
    });
    SHAPE_VOX[k] = out;
  }

  // ---------------- Objetos en 3D (0.41) ----------------
  // En vez de un icono plano, cada objeto es una pieza de vóxeles con volumen, en el mismo estilo
  // robusto que las armas: botiquín con asa, caja de munición con balas, llave de verdad, granada
  // de piña, molotov con la mecha encendida, pergamino, cofre con herrajes… Las mejoras van en un
  // medallón de hierro (dorado si es rara) con su símbolo dentro.
  const MODEL_CACHE = {};
  function build(fn) {
    const V = new Map();
    const put = (x, y, z, c, e = 0) => V.set(x + ',' + y + ',' + z, [x, y, z, c[0], c[1], c[2], e]);
    const box = (x0, y0, z0, x1, y1, z1, col, e = 0, shell = false) => {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        if (shell && x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1) continue;
        const cc = typeof col === 'function' ? col(x, y, z) : col;
        if (cc) put(x, y, z, cc, e);
      }
    };
    fn(put, box);
    const out = [...V.values()];
    let mx = 0, mz = 0, my = 1e9;
    for (const v of out) { mx += v[0]; mz += v[2]; my = Math.min(my, v[1]); }
    mx /= out.length; mz /= out.length;
    for (const v of out) { v[0] -= mx; v[2] -= mz; v[1] -= my; }
    return out;
  }
  const J = (c, x, y, z, a = 0.08) => { const h = (M.hash3(x, y * 3, z * 7) - 0.5) * a; return [c[0] + h, c[1] + h, c[2] + h]; };
  const IRON = [0.28, 0.28, 0.31], DIRON = [0.16, 0.16, 0.18], BRASS = [0.85, 0.64, 0.25], WOOD = [0.42, 0.26, 0.13];
  const ITEM_MODELS = {
    // (0.64.2) bote de spray pintado con el camuflaje que vende
    spray: (pat) => build((put, box) => {
      for (let y = 0; y <= 10; y++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
        const d = Math.hypot(x, z); if (d > 3.3 || d < 2.2) continue;
        if (y === 0 || y === 10) { put(x, y, z, [0.55, 0.56, 0.6]); continue; }
        const c = VX.Weapons.patColor(pat, { x: 0, y: y, z: Math.round(Math.atan2(z, x) * 4), tag: 'main' }, 0.82);
        put(x, y, z, [c[0], c[1], c[2]], c[3] || 0);
      }
      box(-1, 1, -1, 1, 9, 1, [0.2, 0.2, 0.22]);   // relleno
      box(-2, 11, -2, 2, 12, 2, [0.7, 0.71, 0.75]); box(-1, 13, -1, 1, 13, 1, [0.85, 0.86, 0.9]);   // tapa
      box(0, 14, 0, 0, 14, 1, [0.15, 0.15, 0.17]);   // boquilla
    }),
    medkit: () => build((put, box) => {
      const R = [0.72, 0.1, 0.1];
      box(-6, 0, -3, 6, 7, 3, (x, y, z) => (Math.abs(x) === 6 && (y === 0 || y === 7)) || ((y === 0 || y === 7) && Math.abs(z) === 3) ? [0.5, 0.06, 0.06] : y === 5 ? [0.55, 0.07, 0.07] : J(R, x, y, z));
      for (const z of [-4, 4]) { box(-1, 2, z, 1, 6, z, [0.95, 0.95, 0.92]); box(-3, 3, z, 3, 5, z, [0.95, 0.95, 0.92]); }   // cruz blanca
      box(-3, 8, -1, -3, 9, 1, DIRON); box(3, 8, -1, 3, 9, 1, DIRON); box(-3, 10, -1, 3, 10, 1, [0.2, 0.2, 0.22]);   // asa
      for (const x of [-5, 5]) box(x, 5, -4, x, 6, -4, [0.7, 0.7, 0.72]), box(x, 5, 4, x, 6, 4, [0.7, 0.7, 0.72]);   // cierres
    }),
    ammo: () => build((put, box) => {
      const O = [0.3, 0.34, 0.18];
      box(-6, 0, -3, 6, 6, 3, (x, y, z) => y === 4 ? [0.2, 0.22, 0.12] : (Math.abs(x) === 6 && Math.abs(z) === 3) ? [0.22, 0.25, 0.13] : J(O, x, y, z, 0.05));
      box(-4, 2, -4, 4, 2, -4, [0.85, 0.7, 0.15]); box(-4, 2, 4, 4, 2, 4, [0.85, 0.7, 0.15]);   // franja amarilla
      box(-1, 7, -1, 1, 7, 1, DIRON);   // asa
      for (let i = 0; i < 5; i++) { const x = -4 + i * 2; box(x, 7, 0, x, 9, 0, BRASS); put(x, 10, 0, [0.72, 0.38, 0.18]); }   // balas
    }),
    key: (col) => build((put, box) => {
      const C = col;
      for (let x = -3; x <= 3; x++) for (let y = 8; y <= 14; y++) { const d = Math.hypot(x, y - 11); if (d <= 3.4 && d >= 1.6) for (const z of [0, 1]) put(x, y, z, J(C, x, y, z, 0.1)); }   // ojo
      put(0, 11, 0, [1, 1, 1], 1); put(0, 11, 1, [1, 1, 1], 1);   // gema que brilla
      box(-1, 1, 0, 0, 7, 1, (x, y, z) => J(C, x, y, z, 0.1));   // caña
      box(1, 1, 0, 2, 2, 1, C); box(1, 4, 0, 3, 5, 1, C);        // dientes
      box(-2, 7, 0, 1, 7, 1, (x, y, z) => J(C, x, y, z, 0.2));
    }),
    frag: () => build((put, box) => {
      const O = [0.32, 0.38, 0.2];
      for (let x = -3; x <= 3; x++) for (let y = 0; y <= 8; y++) for (let z = -3; z <= 3; z++) {
        const d = Math.hypot(x / 3.4, (y - 4) / 4.4, z / 3.4);
        if (d > 1) continue;
        put(x, y, z, (y % 2 === 0 || (x + z) % 3 === 0) && d > 0.75 ? [0.2, 0.24, 0.12] : J(O, x, y, z, 0.06));
      }
      box(-1, 9, -1, 1, 10, 1, IRON); box(-1, 11, -1, 1, 11, 1, DIRON);   // espoleta
      box(2, 5, 0, 2, 10, 0, [0.5, 0.5, 0.52]); put(2, 10, 0, [0.5, 0.5, 0.52]); put(1, 10, 0, [0.5, 0.5, 0.52]);   // palanca
      for (const [x, y] of [[-2, 10], [-3, 10], [-3, 9], [-3, 8], [-2, 8]]) put(x, y, 0, BRASS);   // anilla
    }),
    molotov: () => build((put, box) => {
      const G = [0.22, 0.45, 0.22];
      box(-2, 0, -2, 2, 6, 2, (x, y, z) => (Math.abs(x) < 2 && Math.abs(z) < 2) ? [0.85, 0.5, 0.1] : y > 4 ? J(G, x, y, z) : J(mix3(G, [0.85, 0.5, 0.1], 0.45), x, y, z), 0.15);
      box(-1, 7, -1, 1, 9, 1, (x, y, z) => J(G, x, y, z), 0.1);
      box(-1, 10, -1, 1, 11, 1, [0.85, 0.8, 0.68]); put(0, 12, 0, [0.85, 0.8, 0.68]); put(1, 12, 0, [0.85, 0.8, 0.68]);   // trapo
      put(0, 13, 0, [1, 0.6, 0.15], 1); put(1, 13, 0, [1, 0.85, 0.3], 1); put(0, 14, 0, [1, 0.45, 0.1], 1);   // llama
    }),
    decoy: () => build((put, box) => {
      box(-3, 0, -2, 3, 4, 2, (x, y, z) => (y === 4 || Math.abs(x) === 3) ? [0.18, 0.18, 0.2] : J([0.3, 0.3, 0.33], x, y, z));
      box(-2, 1, 3, 2, 3, 3, (x, y) => (y === 2 && x !== 0) ? [0.1, 0.1, 0.1] : [0.2, 0.2, 0.22]);   // altavoz
      put(2, 5, 0, [1, 0.15, 0.1], 1);   // piloto rojo
      box(-2, 5, 0, -2, 10, 0, [0.15, 0.15, 0.15]); put(-2, 11, 0, [1, 0.2, 0.15], 0.8);   // antena
    }),
    scope: () => build((put, box) => {
      for (let x = -6; x <= 6; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
        const r = Math.hypot(y, z), rr = Math.abs(x) >= 5 ? 2.4 : 1.8;
        if (r > rr) continue;
        if (Math.abs(x) === 6 && r < 1.2) put(x, y + 4, z, [0.3, 0.85, 1], 0.9);
        else put(x, y + 4, z, Math.abs(x) === 3 ? [0.3, 0.3, 0.32] : J([0.12, 0.12, 0.14], x, y, z, 0.04));
      }
      box(-1, 6, -1, 1, 7, 1, [0.2, 0.2, 0.22]);   // rueda
      box(-3, 0, -1, -3, 1, 1, DIRON); box(3, 0, -1, 3, 1, 1, DIRON); box(-4, 0, -1, 4, 0, 1, DIRON);   // montura
    }),
    scroll: () => build((put, box) => {
      const P = [0.85, 0.75, 0.52];
      for (let x = -5; x <= 5; x++) for (let y = 0; y <= 4; y++) for (let z = -2; z <= 2; z++) {
        if (Math.hypot(y - 2, z) > 2.4) continue;
        put(x, y, z, Math.abs(x) === 5 ? WOOD : x === 0 || x === 1 ? [0.7, 0.12, 0.1] : J(P, x, y, z, 0.07));
      }
      box(-7, 1, -1, -6, 3, 1, [0.32, 0.2, 0.1]); box(6, 1, -1, 7, 3, 1, [0.32, 0.2, 0.1]);   // pomos
      put(0, -1, 2, [0.7, 0.12, 0.1]); put(1, -2, 2, [0.7, 0.12, 0.1]);   // cinta colgando
      box(-4, 0, 3, 3, 0, 3, (x) => J(P, x, 0, 3, 0.07));   // borde desenrollado
    }),
    chest: () => build((put, box) => {
      box(-6, 0, -4, 6, 6, 4, (x, y, z) => (Math.abs(x) === 6 || x === 0 || y === 0) ? J(IRON, x, y, z, 0.05) : J(WOOD, x, y, z, 0.1));
      for (let x = -6; x <= 6; x++) for (let y = 7; y <= 9; y++) for (let z = -4; z <= 4; z++) {   // tapa abombada
        if (Math.hypot((y - 6) / 3.2, z / 4.6) > 1) continue;
        put(x, y, z, (Math.abs(x) === 6 || x === 0) ? J(IRON, x, y, z, 0.05) : J(mul3(WOOD, 1.1), x, y, z, 0.1));
      }
      box(-1, 5, 5, 1, 7, 5, BRASS, 0.25); put(0, 5, 5, [0.15, 0.1, 0.05]);   // cerradura
    }),
    crystal: () => build((put, box) => {
      box(-4, 0, -4, 4, 1, 4, (x, y, z) => (Math.abs(x) === 4 && Math.abs(z) === 4) ? null : J([0.32, 0.3, 0.34], x, y, z, 0.1));
      const spike = (cx, cz, h, r) => { for (let y = 0; y < h; y++) { const rr = r * (y < h * 0.6 ? 1 : (h - y) / (h * 0.4)); for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (Math.abs(x) + Math.abs(z) <= rr) put(cx + x, y + 2, cz + z, mix3([0.3, 0.8, 1], [0.8, 1, 1], y / h), 0.75); } };
      spike(0, 0, 11, 1.6); spike(-2, 1, 6, 1.1); spike(2, -1, 7, 1.1);
    }),
  };
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function mul3(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  // medallón para las mejoras: aro de hierro (oro si es rara) y el símbolo dentro
  function medallion(shape, color, rare) {
    return build((put) => {
      const rim = rare ? [0.95, 0.72, 0.2] : [0.32, 0.31, 0.34];
      for (let x = -5; x <= 5; x++) for (let y = -5; y <= 5; y++) {
        const d = Math.hypot(x, y);
        if (d > 5.4 || d < 4.2) continue;
        for (const z of [0, 1]) put(x, y + 5, z, J(rim, x, y, z, rare ? 0.08 : 0.06), rare ? 0.25 : 0);
      }
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) put(Math.round(Math.cos(a) * 4.8), Math.round(Math.sin(a) * 4.8) + 5, 2, rare ? [1, 0.9, 0.5] : [0.5, 0.5, 0.55], rare ? 0.6 : 0);   // remaches
      const rows = SHAPES[shape] || SHAPES.star;
      rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === 'X') for (const z of [0, 1]) put(i - 2, 2 - j + 5, z, color, 0.6); });
    });
  }
  function itemModel(it) {
    if (VX.OLD_ITEMS) return null;
    let key = null, make = null;
    if (it.kind === 'heal') key = 'medkit';
    else if (it.kind === 'refill') key = 'ammo';
    else if (it.kind === 'key' || it.kind === 'keyAltar') { key = 'key:' + it.color3; make = () => ITEM_MODELS.key({ wood: [0.46, 0.29, 0.14], silver: [0.62, 0.64, 0.7], gold: [0.85, 0.6, 0.17] }[it.color3] || [0.85, 0.6, 0.17]); }
    else if (it.kind === 'map') key = 'scroll';
    else if (it.kind === 'chest') key = 'chest';
    else if (it.kind === 'rest') key = 'crystal';
    else if (it.kind === 'throw') key = it.type === 'molotov' ? 'molotov' : it.type === 'decoy' ? 'decoy' : 'frag';
    else if (it.kind === 'attach') key = 'scope';
    else if (it.kind === 'camo') { key = 'camo:' + it.pat; make = () => ITEM_MODELS.spray(it.pat); }
    else if (it.kind === 'upgrade' || it.kind === 'offering' || it.kind === 'restock' || it.kind === 'mystery') {
      const rare = !!(it.up && (it.up.rare || it.up.curse === undefined && it.title && it.title.includes('★')));
      key = 'med:' + it.shape + ':' + (it.color || []).join(',') + (rare ? ':r' : '');
      make = () => medallion(it.shape, it.color || [1, 1, 1], rare);
    }
    if (!key) return null;
    if (!MODEL_CACHE[key]) MODEL_CACHE[key] = make ? make() : ITEM_MODELS[key]();
    return MODEL_CACHE[key];
  }

  // (0.63.1) cifras 3×5 para el marcador de la hucha
  const GLYPH = { 0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'], 3: ['###', '..#', '.##', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'],
    5: ['###', '#..', '###', '..#', '###'], 6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'], 9: ['###', '#.#', '###', '..#', '###'] };
  const tmpV = [0, 0, 0];
  class Pickups {
    constructor() { this.gold = []; this.items = []; this.focus = null; }

    clear() { this.gold = []; this.items = []; this.focus = null; }

    dropGold(x, y, z, n) {
      { const mu = VX.Daily && VX.Daily.mut(); if (mu && mu.gold) n = Math.round(n * mu.gold); }   // mutador «Fiebre del oro»
      for (let i = 0; i < n; i++) {
        this.gold.push({
          x, y, z, vx: M.rand(-2.5, 2.5), vy: M.rand(3, 6), vz: M.rand(-2.5, 2.5),
          t: M.rand(0, 6), value: 1, delay: 0.5,
        });
      }
    }

    // Caja de munición (modo Horda): reparte balas a todas las armas
    // Corazón pequeño (cura al recogerlo)
    dropHeart(x, y, z, amount = 10, regen = false) {
      { const mu = VX.Daily && VX.Daily.mut(); if (mu && mu.noHearts) return; }   // mutador «Vampiro»
      this.gold.push({ x, y, z, vx: M.rand(-1.5, 1.5), vy: M.rand(3, 5), vz: M.rand(-1.5, 1.5), t: 0, value: 0, heal: amount, delay: 0.5, regen });
    }

    // item: { kind:'upgrade'|'heal', up?, price, x,y,z, title, desc, color, shape }
    addItem(item) {
      // bendición «Regateo» del Santuario
      if (item.price > 0 && VX.game && VX.game.priceMul) item.price = Math.max(1, Math.round(item.price * VX.game.priceMul));
      item.t = M.rand(0, 6);
      item.taken = false;
      this.items.push(item);
      return item;
    }

    update(dt, game) {
      const P = game.player;
      const ex = P.x, ey = P.y + 0.9, ez = P.z;
      // --- Oro ---
      for (let i = this.gold.length - 1; i >= 0; i--) {
        const g = this.gold[i];
        g.t += dt; g.delay -= dt;
        const dx = ex - g.x, dy = ey - g.y, dz = ez - g.z, d = Math.hypot(dx, dy, dz);
        const homing = g.delay <= 0 && (g.homing || d < 3.6 + game.player.magnet);
        if (homing) {
          // atraída hacia el jugador: vuela directa (atraviesa lo que haya en medio, no se queda pegada en el aire)
          const pull = 14 / Math.max(d, 0.3);
          g.vx += (dx / d) * pull * dt * 6; g.vy += (dy / d) * pull * dt * 6; g.vz += (dz / d) * pull * dt * 6;
          g.vx *= 0.9; g.vy *= 0.9; g.vz *= 0.9;
          g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; g.rest = false;
        } else {
          if (!g.rest) g.vy -= 18 * dt;
          const nx = g.x + g.vx * dt, nz = g.z + g.vz * dt;
          if (!game.world.isSolidAt(nx, g.y, g.z)) g.x = nx; else g.vx *= -0.4;
          if (!game.world.isSolidAt(g.x, g.y, nz)) g.z = nz; else g.vz *= -0.4;
          g.y += g.vy * dt;
          const gr = game.world.groundAt(g.x, g.z, g.y + 0.3) + (g.heal || g.ammo ? 0.05 : 0.015);
          if (g.y <= gr) {
            // cae al suelo (si quedó dentro de algo, sube a su superficie) y se queda quieta
            g.y = gr;
            if (Math.abs(g.vy) < 2.2) { g.vy = 0; g.vx *= 0.5; g.vz *= 0.5; if (Math.hypot(g.vx, g.vz) < 0.15) { g.rest = true; g.vx = g.vz = 0; } }
            else { g.vy *= -0.35; g.vx *= 0.7; g.vz *= 0.7; }
          } else if (g.rest && g.y > gr + 0.02) g.rest = false;   // lo de debajo se rompió: vuelve a caer
        }
        if (g.delay <= 0 && d < 0.7) {
          this.gold.splice(i, 1);
          if (g.regen) { game.player.heal(g.heal); game.player.regenT = 8; VX.Audio.orb(); game.hud.toast('Corazón de hidra: regeneras vida unos segundos'); continue; }
          if (g.heal) { game.player.heal(g.heal); VX.Audio.orb(); game.hud.toast(`+${g.heal} de vida`); continue; }
          if (g.ammo) {
            if (game.weapon.addAmmo(g.ammo)) { (VX.Audio.ammoPickup || VX.Audio.reload)(); game.hud.toast('+munición'); }
            else { VX.Audio.click(); game.hud.toast('Munición al máximo'); }
            continue;
          }
          game.stats.gold += g.value; game.stats.totalGold += g.value;
          if (game.weapon.mods.goldHeal) game.player.heal(1);
          VX.Audio.gold();
          game.hud.pulseGold();
        }
      }

      // --- Objetos ---
      this.focus = null;
      let best = 2.0;
      for (const it of this.items) {
        if (it.taken) continue;
        it.t += dt;
        if (it.fall) {   // llave que cae (de un zombi o de una vasija rota)
          it.vy = (it.vy || 0) - 14 * dt; it.y += it.vy * dt;
          const gnd = game.world.groundAt(it.x, it.z, it.y + 0.3);
          if (it.y <= gnd) { it.y = gnd; if (it.vy < -3) { it.vy *= -0.3; } else { it.fall = false; it.vy = 0; } }
        }
        // (0.59) un arma que ya llevas no se ofrece: se cambia por otra que no tengas (o se esconde)
        if (it.kind === 'weapon' && !it.droppedGun && game.weapon.has(it.weapon)) {
          const alt = VX.Weapons.GUNS.filter((id) => !game.weapon.has(id) && VX.Profile.weaponUnlocked(id) && !this.items.some((o) => o !== it && !o.taken && o.kind === 'weapon' && o.weapon === id));
          if (alt.length) {
            const id = M.choice(alt), D = VX.Weapons.DEFS[id], old = VX.Weapons.DEFS[it.weapon];
            if (it.price > 0) { it.price = Math.max(1, Math.round(it.price * D.price / Math.max(1, old.price))); it.basePrice = it.price; }
            it.weapon = id; it.title = D.name; it.desc = VX.weaponDesc(id); it.hiddenOwned = false;
          } else it.hiddenOwned = true;
        } else if (it.hiddenOwned && !game.weapon.has(it.weapon)) it.hiddenOwned = false;
        if (it.hiddenOwned) continue;
        if (it.kind === 'vault') this.vaultTick(it, dt, game);
        if (it.kind === 'keyAltar' && (it.spinT > 0 || (it.candyQ && it.candyQ.length) || (it.candies && it.candies.length) || it.flap > 0)) this.spinTick(it, dt, game);
        const d = Math.hypot(it.x - P.x, it.z - P.z);
        if (d < best) { best = d; this.focus = it; }
      }
      if (this.focus && VX.Input.wasPressed(VX.Settings.key('use'))) this.interact(this.focus, game);
      // (0.63.1) hucha: se mete oro mientras mantienes pulsado [E]
      const useDown = VX.Input.keys[VX.Settings.key('use')] || (VX.Pad && VX.Pad.useHeld);
      if (this.focus && this.focus.kind === 'vault' && useDown) this.vaultHold(this.focus, dt, game);
      else if (this.vaultHoldT || this.vaultEmptyMsg) this.vaultRelease(game);
      // (0.57) en la Horda, el arma lanzada que no recoges desaparece a los 90 s
      if (game.mode === 'horde') for (const i of this.items) if (i.droppedGun && !i.taken && game.time - i.born > 90) { i.taken = true; game.hud.toast('Has perdido: ' + VX.Weapons.DEFS[i.weapon].name); }
      this.items = VX.M.compact(this.items, (i) => !i.taken);
    }

    // ---- (0.63.1) Hucha del mercader: una máquina contadora de latón con un marcador de números que
    // enseña todo el oro que has dejado en ella (entre partidas). Mantén pulsado [E]: al principio mete
    // las monedas de una en una y, cuanto más tiempo lo mantienes, más deprisa, hasta vaciarte los
    // bolsillos. El número sube rodando. Con lo acumulado la tienda prospera y, con el arma en la mano,
    // ganas su skin de oro.
    vaultDesc(it, game) {
      const P = VX.Profile, nx = P.nextMilestone();
      const wid = game.weapon.slot.id, ws = (P.data.wstats[wid] || {}).invested || 0, gold = P.isUnlocked(wid, 'oro');
      it.desc = (nx ? `Siguiente (${nx.n}): ${nx.txt}` : 'Lo tienes todo') + (P.investAt(P.RESCUE_COST) ? ` · Rescate al morir: ${P.RESCUE_COST}` : '') +
        (gold ? '' : ` · Skin de oro (${VX.Weapons.DEFS[wid].name}): ${Math.min(ws, 500)}/500${P.goldReady(wid) ? '' : ' (antes, sus otros camuflajes)'}`) + ' · mantén pulsado';
    }
    vaultTalkDesc() {
      const caja = VX.Profile.data.vaultSkin === 'caja';
      for (const o of this.items) if (o.kind === 'vaultTalk') { o.desc = caja ? 'Volver a la caja registradora' : 'Cambiar la máquina por una caja fuerte'; o.action = caja ? 'Pedir la registradora' : 'Pedir la caja fuerte'; }
    }
    vaultHold(it, dt, game) {
      const P = VX.Profile;
      if ((game.stats.gold || 0) <= 0) { if (!this.vaultEmptyMsg) { this.vaultEmptyMsg = true; VX.Audio.deny && VX.Audio.deny(); game.hud.toast('No llevas oro'); } return; }
      this.vaultHoldT = (this.vaultHoldT || 0) + dt;
      const h = this.vaultHoldT;
      // de una en una al principio (≈3 por segundo) y cada vez más deprisa (hasta ≈250 por segundo)
      const rate = Math.min(250, 3 + h * 8 + h * h * 30);
      this.vaultAcc = (this.vaultAcc || 0) + rate * dt;
      let n = Math.min(Math.floor(this.vaultAcc), game.stats.gold);
      if (h < dt * 1.5 && n < 1) n = 1;   // la primera sale al pulsar
      if (n <= 0) return;
      this.vaultAcc = Math.max(0, this.vaultAcc - n);
      const t0 = P.investTier(), wid = game.weapon.slot.id, ws = P.data.wstats[wid];
      game.stats.gold -= n;
      P.data.invest = (P.data.invest || 0) + n;
      if (ws) { const b = ws.invested || 0; ws.invested = b + n; if (b < 500 && ws.invested >= 500) P.checkUnlocks(game, wid); }
      P.dirty = true;
      // monedas que vuelan hacia la ranura (no todas: a mucha velocidad sería una nube)
      it.coins = it.coins || [];
      this.vaultCoinT = (this.vaultCoinT || 0) - dt;
      if (this.vaultCoinT <= 0 && it.coins.length < 14) {
        this.vaultCoinT = Math.max(0.035, 0.3 - h * 0.12);
        const pl = game.player;
        it.coins.push({ t: 0, x0: pl.x + M.rand(-0.15, 0.15), y0: pl.y + 1.05, z0: pl.z + M.rand(-0.15, 0.15) });
      }
      const t1 = P.investTier();
      if (t1 > t0) {
        game.hud.banner('¡LA TIENDA PROSPERA!', `Nivel ${t1}: ${P.INVEST[t1 - 1].txt} (desde la próxima tienda)`, 4);
        VX.Audio.upgrade();
        for (let i = 0; i < 40; i++) game.particles.spawn(it.x, it.y + 1.4, it.z, M.rand(-2, 2), M.rand(1, 4), M.rand(-2, 2), 1, 0.8, 0.25, 0.04, 1.2, 1, 1);
      }
      this.vaultDesc(it, game);
    }
    vaultRelease(game) {
      this.vaultHoldT = 0; this.vaultAcc = 0; this.vaultEmptyMsg = false;
      if (VX.Profile.dirty) VX.Profile.save();
    }
    vaultTick(it, dt, game) {
      const inv = VX.Profile.data.invest || 0;
      // el marcador rueda hacia la cifra real (deprisa si va muy por detrás)
      if (it.shown == null) it.shown = inv;
      const gap = inv - it.shown;
      if (gap > 0) { const before = Math.floor(it.shown); it.shown = Math.min(inv, it.shown + Math.max(gap * dt * 7, dt * 12)); if (Math.floor(it.shown) !== before) { it.tick = 1; VX.Audio.beltClick && VX.Audio.beltClick(); } }
      else it.shown = inv;
      it.tick = Math.max(0, (it.tick || 0) - dt * 8);
      it.flash = Math.max(0, (it.flash || 0) - dt * 3);
      if (!it.coins || !it.coins.length) return;
      const f = it.face || 0, sx = it.x + Math.sin(f) * 0.12, sz = it.z + Math.cos(f) * 0.12, sy = it.y + 1.18;
      for (const c of it.coins) {
        c.t += dt * 3;
        if (c.t >= 1 && !c.done) { c.done = true; it.flash = 1; const n = performance.now(); if (n - (this._coinSnd || 0) > 70) { this._coinSnd = n; VX.Audio.gold(); } }
        const k = Math.max(0, Math.min(1, c.t));
        c.x = c.x0 + (sx - c.x0) * k; c.z = c.z0 + (sz - c.z0) * k; c.y = c.y0 + (sy - c.y0) * k + Math.sin(k * Math.PI) * 0.45;
      }
      it.coins = it.coins.filter((c) => !c.done);
    }
    // (0.63.2) variantes de la máquina (para elegir): VX.VAULT_STYLE = 'contador' | 'registradora' | 'tarro' | 'caja'
    renderVault(batch, it) {
      const st = VX.VAULT_STYLE || VX.Profile.data.vaultSkin || 'registradora';
      if (st === 'registradora') return this.renderVaultRegister(batch, it);
      if (st === 'tarro') return this.renderVaultJar(batch, it);
      if (st === 'caja') return this.renderVaultSafe(batch, it);
      return this.renderVaultCounter(batch, it);
    }
    // ayudas comunes: caja local orientada, inclinada (rx) alrededor de un pivote, y cifras 3×5
    vaultKit(batch, it, rx = 0, piv = [0, 0, 0]) {
      const f = it.face || 0, cf = Math.cos(f), sf = Math.sin(f), q0 = M.qY(f), qt = rx ? M.qMul(q0, M.qX(rx)) : q0, qx = rx ? M.qX(rx) : null;
      const W = (lx, ly, lz) => [it.x + lx * cf + lz * sf, it.y + ly, it.z - lx * sf + lz * cf];
      const box = (lx, ly, lz, sx, sy, sz, r, g, b, e = 0) => { const p = W(lx, ly, lz); batch.rbox(p[0], p[1], p[2], sx, sy, sz, q0, r, g, b, e); };
      const tb = (lx, ly, lz, sx, sy, sz, r, g, b, e = 0) => { if (!qx) return box(lx, ly, lz, sx, sy, sz, r, g, b, e); M.qRot(qx, lx - piv[0], ly - piv[1], lz - piv[2], tmpV); const p = W(tmpV[0] + piv[0], tmpV[1] + piv[1], tmpV[2] + piv[2]); batch.rbox(p[0], p[1], p[2], sx, sy, sz, qt, r, g, b, e); };
      const P = VX.Profile, inv = P.data.invest || 0, t = P.investTier(), nx = P.INVEST[t], prev = t ? P.INVEST[t - 1].n : 0;
      const prog = nx ? Math.min(1, (inv - prev) / (nx.n - prev)) : 1;
      const val = Math.min(9999999, Math.floor(it.shown != null ? it.shown : inv));
      // cifras: n dígitos centrados en (cx, cy, z) con píxel px; tile = fondo de cada cifra (rodillo)
      const digits = (n, cx, cy, z, px, col, e, tile, lead) => {
        const str = String(val).padStart(n, lead ? '0' : ' '), DW = px * 4.2, x0 = cx - DW * (n - 1) / 2;
        for (let i = 0; i < n; i++) {
          const ch = str[str.length - n + i], dx = x0 + i * DW, lift = i === n - 1 ? (it.tick || 0) * px * 0.6 : 0;
          if (tile) tb(dx, cy, z - 0.004, px * 3.8, px * 6.4, 0.006, ...tile);
          if (ch === ' ' || ch == null) continue;
          const gl = GLYPH[ch];
          for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (gl[r][c] === '#') tb(dx + (c - 1) * px, cy + (2 - r) * px + lift, z, px * 0.88, px * 0.88, 0.006, ...col, e);
        }
      };
      const coins = () => { for (const c of it.coins || []) if (c.t > 0 && c.x != null) batch.rbox(c.x, c.y, c.z, 0.07, 0.07, 0.015, M.qY(c.t * 12), 1, 0.82, 0.25, 0.5); };
      return { box, tb, t, prog, val, digits, coins, fl: it.flash || 0 };
    }
    // A) caja registradora antigua, hecha de vóxeles como la máquina de chicles: mueble de madera con
    // cajón, cuerpo de latón con teclas, cabezal con los rodillos de cifras, copete con los pilotos de
    // nivel, manivela que gira al meter monedas y campanilla
    renderVaultRegister(batch, it) {
      const f = it.face || 0, cf = Math.cos(f), sf = Math.sin(f), q = M.qY(f);
      const V = 0.055;
      const put = (lx, ly, lz, s, r, g, b, e = 0) => batch.rbox(it.x + lx * cf + lz * sf, it.y + ly, it.z - lx * sf + lz * cf, s, s, s, q, r, g, b, e);
      const hsh = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 1000 / 1000;
      // bloque de vóxeles (sólo la cáscara), con un poco de variación de color por vóxel y cantos más oscuros
      const vb = (x0, x1, y0, y1, z0, z1, c, e = 0, jit = 0.12, edge = 0.75) => {
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
          const sx = x === x0 || x === x1, sy = y === y0 || y === y1, sz = z === z0 || z === z1;
          if (!(sx || sy || sz)) continue;
          const k = (1 - jit / 2 + hsh(x, y, z) * jit) * ((sx && sy) || (sx && sz) || (sy && sz) ? edge : 1);
          put(x * V, y * V + V / 2, z * V, V, c[0] * k, c[1] * k, c[2] * k, e);
        }
      };
      const P = VX.Profile, t = P.investTier(), fl = it.flash || 0;
      const WOOD = [0.42, 0.22, 0.1], WOODD = [0.27, 0.13, 0.06], BR = [0.62, 0.43, 0.15], BRL = [0.78, 0.58, 0.22], CREAM = [0.9, 0.85, 0.7];
      // mueble de madera y zócalo
      vb(-6, 6, 0, 0, -5, 5, WOODD);
      vb(-5, 5, 1, 10, -4, 4, WOOD);
      vb(-4, 4, 6, 9, 5, 5, WOODD, 0, 0.1, 0.85);                    // cajón
      put(0, 7.5 * V, 6 * V, V, ...BRL, 0.15);                         // tirador
      vb(-6, 6, 11, 11, -5, 5, BR, 0.04);                              // tapa de latón
      // cuerpo de latón con la fila de teclas cremosas
      vb(-5, 5, 12, 15, -4, 2, BR, 0.04);
      for (let i = -4; i <= 4; i += 2) { put(i * V, 13.5 * V, 3 * V, V, ...CREAM, 0.03); put(i * V, 12.5 * V, 3 * V, V, 0.3, 0.22, 0.12); }
      // ranura de las monedas (brilla al tragar)
      for (let x = -1; x <= 1; x++) put(x * V, 15.5 * V, 1.6 * V, V * 0.9, 0.95 * (0.25 + fl * 0.75), 0.75 * (0.25 + fl * 0.75), 0.3 * (0.25 + fl * 0.75), 0.2 + fl * 0.8);
      // cabezal: marco de latón alrededor de la pantalla de rodillos (la pantalla, lisa)
      vb(-5, 5, 16, 21, -3, 0, BR, 0.04);
      const sy = 18.5 * V, sz = 0.5 * V + 0.006;
      batch.rbox(it.x + 0 * cf + sz * sf, it.y + sy, it.z - 0 * sf + sz * cf, 8.6 * V, 3.6 * V, 0.01, q, 0.05, 0.035, 0.02, 0);
      const K = this.vaultKit(batch, it);
      K.digits(6, 0, sy, sz + 0.008, 0.014, [0.12, 0.08, 0.05], 0, [0.92, 0.86, 0.7, 0.05], true);
      // copete con los 5 pilotos de nivel
      vb(-4, 4, 22, 23, -2, -1, BRL, 0.06);
      vb(-2, 2, 24, 24, -2, -1, BRL, 0.06);
      for (let i = 0; i < 5; i++) { const on = i < t, x = (i - 2) * 1.6; put(x * V, 22.5 * V, 0, V * 0.8, on ? 1 : 0.22, on ? 0.82 : 0.16, on ? 0.3 : 0.1, on ? 0.9 : 0); }
      // manivela a la derecha: eje, brazo y pomo que giran
      const a = it.crank || 0;
      put(6 * V, 13.5 * V, 0, V, ...BR, 0.04);
      for (let k = 1; k <= 3; k++) put(7 * V, 13.5 * V + Math.cos(a) * k * V, Math.sin(a) * k * V, V * 0.9, ...BR, 0.04);
      put(7.8 * V, 13.5 * V + Math.cos(a) * 3.6 * V, Math.sin(a) * 3.6 * V, V * 1.1, 0.16, 0.09, 0.05);
      // campanilla a la izquierda
      vb(-5, -4, 16, 16, 1, 2, BRL, 0.08 + fl * 0.5);
      put(-4.5 * V, 17.5 * V, 1.5 * V, V, ...BRL, 0.08 + fl * 0.5);
      it.crank = (it.crank || 0) + fl * 0.4;
      K.coins();
    }
    // B) tarro de monedas: pedestal de piedra, una urna de cristal que se va llenando de monedas (el
    // siguiente nivel) y una plaquita con las cifras en naranja
    renderVaultJar(batch, it) {
      const K = this.vaultKit(batch, it), { box } = K;
      const ST = [0.4, 0.38, 0.35], ST2 = [0.3, 0.28, 0.26], GO = [0.9, 0.68, 0.22];
      box(0, 0.06, 0, 0.62, 0.12, 0.62, ...ST2); box(0, 0.4, 0, 0.46, 0.56, 0.46, ...ST); box(0, 0.72, 0, 0.58, 0.08, 0.58, ...ST2);
      box(0, 0.79, 0, 0.5, 0.04, 0.5, ...GO, 0.1);
      // urna: aristas de latón y cristal tenue; dentro, monedas hasta el nivel de progreso
      const H = 0.62, y0 = 0.81, R = 0.22;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * R, y0 + H / 2, sz * R, 0.03, H, 0.03, ...GO, 0.1);
      box(0, y0 + H + 0.02, 0, 0.5, 0.04, 0.5, ...GO, 0.1);
      box(0, y0 + H + 0.08, 0, 0.18, 0.08, 0.18, ...GO, 0.1);
      box(0, y0 + H + 0.125, 0, 0.12, 0.012, 0.03, 0.05, 0.04, 0.02);       // ranura en la tapa
      // (el cristal no se dibuja: sólo varillas de latón, así se ven las monedas)
      for (const k of [-1, 1]) { box(k * 0.07, y0 + H / 2, R, 0.012, H, 0.012, ...GO, 0.05); box(R, y0 + H / 2, k * 0.07, 0.012, H, 0.012, ...GO, 0.05); box(-R, y0 + H / 2, k * 0.07, 0.012, H, 0.012, ...GO, 0.05); }
      const fill = Math.max(0.02, K.prog) * (H - 0.06), V = 0.06;
      for (let yy = 0; yy * V < fill; yy++) for (let ix = -3; ix <= 3; ix++) for (let iz = -3; iz <= 3; iz++) {
        if (((ix * 7 + iz * 13 + yy * 5) & 3) === 0 && yy * V > fill - V) continue;
        const sh = 0.75 + ((ix * 3 + iz * 5 + yy) % 3) * 0.1;
        box(ix * V, y0 + 0.03 + yy * V, iz * V, V * 0.96, V * 0.5, V * 0.96, GO[0] * sh * 0.8, GO[1] * sh * 0.8, GO[2] * sh * 0.8, 0.03 + (yy * V > fill - V ? K.fl * 0.4 : 0));
      }
      // placa con las cifras y los pilotos de nivel
      box(0, 0.48, 0.235, 0.4, 0.17, 0.02, 0.06, 0.04, 0.03);
      K.digits(6, 0, 0.5, 0.248, 0.014, [1, 0.5, 0.12], 0.95);
      for (let i = 0; i < 5; i++) { const on = i < K.t; box(-0.12 + i * 0.06, 0.42, 0.248, 0.03, 0.02, 0.008, on ? 1 : 0.25, on ? 0.75 : 0.15, on ? 0.25 : 0.1, on ? 0.9 : 0); }
      K.coins();
    }
    // C) caja fuerte de vóxeles: acero remachado con puerta redonda, bisagras y rueda dorada que gira al
    // meter monedas, ranura de latón y un visor verde de cifras (liso) arriba
    renderVaultSafe(batch, it) {
      const f = it.face || 0, cf = Math.cos(f), sf = Math.sin(f), q = M.qY(f), V = 0.055;
      const put = (lx, ly, lz, s, r, g, b, e = 0) => batch.rbox(it.x + lx * cf + lz * sf, it.y + ly, it.z - lx * sf + lz * cf, s, s, s, q, r, g, b, e);
      const hsh = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 1000 / 1000;
      const vb = (x0, x1, y0, y1, z0, z1, c, e = 0, jit = 0.1, edge = 0.72) => {
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
          const sx = x === x0 || x === x1, sy = y === y0 || y === y1, sz = z === z0 || z === z1;
          if (!(sx || sy || sz)) continue;
          const k = (1 - jit / 2 + hsh(x, y, z) * jit) * ((sx && sy) || (sx && sz) || (sy && sz) ? edge : 1);
          put(x * V, y * V + V / 2, z * V, V, c[0] * k, c[1] * k, c[2] * k, e);
        }
      };
      const t = VX.Profile.investTier(), fl = it.flash || 0;
      const ST = [0.34, 0.36, 0.39], STL = [0.46, 0.48, 0.52], STD = [0.2, 0.21, 0.23], GO = [0.78, 0.58, 0.2];
      vb(-7, 7, 0, 0, -5, 5, STD);                                        // zócalo
      vb(-6, 6, 1, 18, -5, 4, ST);                                        // cuerpo
      for (const x of [-6, 6]) for (const y of [2, 17]) put(x * V, (y + 0.5) * V, 5 * V, V * 0.7, ...GO, 0.05);   // remaches
      // puerta redonda: aro claro, disco oscuro, bisagras
      const cy = 8;
      for (let x = -5; x <= 5; x++) for (let y = -5; y <= 5; y++) {
        const d = Math.hypot(x, y);
        if (d > 5.3) continue;
        const ring = d > 3.9, k = 0.92 + hsh(x, y, 5) * 0.12;
        const c = ring ? STL : ST;
        put(x * V, (cy + y + 0.5) * V, (ring ? 5 : 4.85) * V, V, c[0] * k, c[1] * k, c[2] * k, ring ? 0.02 : 0);
      }
      for (const y of [cy - 3, cy + 3]) { put(-6 * V, (y + 0.5) * V, 5 * V, V, ...GO, 0.05); put(-6 * V, (y + 1.5) * V, 5 * V, V, ...GO, 0.05); }
      // rueda dorada de tres radios que gira
      const a = it.crank || 0;
      put(0, (cy + 0.5) * V, 6 * V, V * 1.2, ...GO, 0.15);
      for (let k = 0; k < 3; k++) { const an = a + k * Math.PI / 3; for (const s of [-3, -2, -1, 1, 2, 3]) put(Math.cos(an) * s * V, (cy + 0.5 + Math.sin(an) * s) * V, 6 * V, V * 0.8, ...GO, 0.1); }
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const an = a + k * Math.PI / 3; put(Math.cos(an) * s * 3.6 * V, (cy + 0.5 + Math.sin(an) * s * 3.6) * V, 6 * V, V * 1.1, ...GO, 0.12); }
      it.crank = (it.crank || 0) + fl * 0.25;
      // ranura de latón sobre la puerta
      vb(-2, 2, 14, 14, 5, 5, GO, 0.04, 0.05, 0.9);
      for (let x = -1; x <= 1; x++) put(x * V, 14.5 * V, 5.6 * V, V * 0.8, 0.95 * (0.25 + fl * 0.75), 0.75 * (0.25 + fl * 0.75), 0.3 * (0.25 + fl * 0.75), 0.2 + fl * 0.8);
      // visor verde (liso) con las cifras y la barra hacia el siguiente nivel
      const sy = 16.5 * V, sz = 5 * V + 0.03;
      batch.rbox(it.x + sz * sf, it.y + sy, it.z + sz * cf, 9 * V, 2.4 * V, 0.01, q, 0.02, 0.05, 0.03, 0);
      const K = this.vaultKit(batch, it);
      K.digits(7, 0, sy + 0.006, sz + 0.008, 0.012, [0.35, 1, 0.45], 0.95);
      // pilotos de nivel encima
      for (let i = 0; i < 5; i++) { const on = i < t; put((i - 2) * 2 * V, 19.5 * V, 3 * V, V * 0.8, on ? 1 : 0.22, on ? 0.82 : 0.16, on ? 0.3 : 0.1, on ? 0.9 : 0); }
      K.coins();
    }
    renderVaultCounter(batch, it) {
      const f = it.face || 0, cf = Math.cos(f), sf = Math.sin(f), q = M.qY(f);
      const W = (lx, ly, lz) => [it.x + lx * cf + lz * sf, it.y + ly, it.z - lx * sf + lz * cf];
      const box = (lx, ly, lz, sx, sy, sz, r, g, b, e = 0) => { const p = W(lx, ly, lz); batch.rbox(p[0], p[1], p[2], sx, sy, sz, q, r, g, b, e); };
      const P = VX.Profile, inv = P.data.invest || 0, t = P.investTier(), nx = P.INVEST[t], prev = t ? P.INVEST[t - 1].n : 0;
      const prog = nx ? Math.min(1, (inv - prev) / (nx.n - prev)) : 1;
      const IRON = [0.16, 0.15, 0.14], IRON2 = [0.24, 0.22, 0.2], BRASS = [0.85, 0.62, 0.22], BRASS2 = [0.6, 0.42, 0.13], WOOD = [0.3, 0.16, 0.08];
      // zócalo de madera, cuerpo de hierro con cantos de latón
      box(0, 0.06, 0, 0.74, 0.12, 0.56, ...WOOD);
      box(0, 0.5, 0, 0.66, 0.76, 0.5, ...IRON);
      for (const sx of [-1, 1]) box(sx * 0.335, 0.5, 0.255, 0.035, 0.78, 0.035, ...BRASS, 0.06);
      box(0, 0.14, 0.255, 0.7, 0.04, 0.035, ...BRASS2, 0.04);
      box(0, 0.88, 0, 0.7, 0.04, 0.54, ...BRASS, 0.08);
      // remache y placa central con la ranura de las monedas (boca dorada que brilla al tragar)
      box(0, 0.62, 0.252, 0.22, 0.14, 0.02, ...BRASS2, 0.05);
      box(0, 0.64, 0.264, 0.13, 0.025, 0.01, 0.04, 0.03, 0.02);
      box(0, 0.64, 0.268, 0.1, 0.012, 0.005, 1, 0.8, 0.35, 0.25 + (it.flash || 0) * 0.75);
      // cabezal con el marcador (inclinado hacia ti)
      const tq = M.qMul(q, M.qX(-0.32));
      const hb = (lx, ly, lz, sx, sy, sz, r, g, b, e = 0) => { M.qRot(M.qX(-0.32), lx, ly - 1.12, lz - 0.05, tmpV); const p = W(tmpV[0], tmpV[1] + 1.12, tmpV[2] + 0.05); batch.rbox(p[0], p[1], p[2], sx, sy, sz, tq, r, g, b, e); };
      hb(0, 1.12, 0.05, 0.7, 0.36, 0.3, ...IRON2);
      hb(0, 1.12, 0.205, 0.64, 0.28, 0.02, 0.03, 0.025, 0.02);               // cristal oscuro
      hb(0, 1.3, 0.05, 0.74, 0.04, 0.34, ...BRASS, 0.08);
      // cifras: 7 dígitos con letra de pixel 3×5, en ámbar; la última «salta» al cambiar
      const val = Math.min(9999999, Math.floor(it.shown != null ? it.shown : inv)), str = String(val).padStart(7, ' ');
      const PX = 0.022, DW = PX * 4, x0 = -DW * 3;
      for (let i = 0; i < 7; i++) {
        const ch = str[i]; if (ch === ' ') continue;
        const gl = GLYPH[ch], lift = i === 6 ? (it.tick || 0) * 0.012 : 0;
        for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (gl[r][c] === '#')
          hb(x0 + i * DW + (c - 1) * PX, 1.165 - r * PX + lift, 0.218, PX * 0.86, PX * 0.86, 0.008, 1, 0.68, 0.18, 0.95);
      }
      // barra de progreso hacia el siguiente nivel y 5 pilotos de nivel
      hb(0, 1.02, 0.218, 0.52, 0.02, 0.006, 0.12, 0.09, 0.05);
      if (prog > 0.01) hb(-0.26 + 0.26 * prog, 1.02, 0.222, 0.52 * prog, 0.02, 0.006, 1, 0.8, 0.3, 0.8);
      for (let i = 0; i < 5; i++) { const on = i < t; hb(-0.2 + i * 0.1, 1.24, 0.218, 0.04, 0.03, 0.008, on ? 1 : 0.22, on ? 0.82 : 0.17, on ? 0.3 : 0.1, on ? 0.95 : 0); }
      // monedas en vuelo
      for (const c of it.coins || []) if (c.t > 0 && c.x != null) batch.rbox(c.x, c.y, c.z, 0.07, 0.07, 0.015, M.qY(c.t * 12), 1, 0.82, 0.25, 0.5);
    }

    // ---- Máquina de chicles (tienda, 0.57): se paga con llaves ----
    // Metes la llave, la manivela gira, los chicles se agitan en el globo y van saliendo caramelos por la
    // trampilla: 1 con una llave de madera, 2-3 con una de plata y 3-5 con una de oro. Cada caramelo bota en
    // el suelo, revienta y suelta UN premio (su color dice qué es: oro, vida, mejora, rara, arma, esencia...).
    spinKeys(it, game) {
      if (it.spinT > 0 || (it.candyQ && it.candyQ.length)) return;
      const K = game.keys = game.keys || { wood: 0, silver: 0, gold: 0 };
      const tier = ['gold', 'silver', 'wood'].find((t) => K[t] > 0);   // la mejor que tengas
      if (!tier) { VX.Audio.deny(); game.hud.toast('Necesitas una llave'); return; }
      K[tier]--; game.hud.setKeys && game.hud.setKeys(K);
      VX.Objectives.keyUsed(game);
      it.spinT = 1.4; it.spinTier = tier; it.tick = 0; it.crank = it.crank || 0;
      const n = tier === 'wood' ? 1 : tier === 'silver' ? M.randInt(2, 3) : M.randInt(3, 5);
      it.candyQ = []; for (let k = 0; k < n; k++) it.candyQ.push(this.rollCandy(tier, game));
      it.candies = it.candies || [];
      it.ejectT = 0;
      VX.Audio.door && VX.Audio.door();
      game.hud.toast(`Llave ${VX.KEY_TIERS[tier].name} dentro… ¡${n} caramelo${n > 1 ? 's' : ''}!`);
      // premio especial: los objetivos de partida, si aún no los tienes (más fácil cuanto mejor la llave)
      if (VX.Profile.objLevel() === 0 && Math.random() < ({ wood: 0.04, silver: 0.12, gold: 0.3 }[tier] || 0)) it.candyQ[0] = { kind: 'obj', col: [1, 1, 1] };
      VX.Profile.add('keyAltar', 1, game);
    }
    // qué trae cada caramelo (y de qué color es)
    rollCandy(tier, game) {
      const r = Math.random();
      const T = {
        wood: [[0.42, 'gold'], [0.62, 'heart'], [0.76, 'throw'], [0.97, 'up'], [1, 'rare']],
        silver: [[0.28, 'gold'], [0.38, 'heart'], [0.72, 'up'], [0.86, 'rare'], [0.94, 'ess'], [1, 'gun']],
        gold: [[0.15, 'gold'], [0.4, 'up'], [0.75, 'rare'], [0.85, 'ess'], [0.95, 'gun'], [1, 'jackpot']],
      }[tier];
      const kind = T.find(([p]) => r < p)[1];
      const COL = { gold: [1, 0.82, 0.15], heart: [1, 0.2, 0.25], throw: [0.3, 0.9, 0.3], up: [0.3, 0.55, 1], rare: [0.75, 0.35, 1], ess: [0.3, 0.95, 1], gun: [1, 0.55, 0.1], jackpot: [1, 1, 1] };
      return { kind, col: COL[kind], tier };
    }
    spinTick(it, dt, game) {
      // la manivela gira y los chicles se agitan
      if (it.spinT > 0) {
        it.spinT -= dt;
        it.crank = (it.crank || 0) + dt * 7 * Math.min(1, it.spinT + 0.4);
        it.tick -= dt;
        if (it.tick <= 0) { it.tick = 0.11; VX.Audio.click(); }
        if (it.spinT <= 0) { it.spinT = 0; it.ejectT = 0.1; }
      }
      // salen los caramelos de uno en uno por la trampilla
      if (!it.spinT && it.candyQ && it.candyQ.length) {
        it.ejectT -= dt;
        if (it.ejectT <= 0) {
          it.ejectT = 0.42;
          const c = it.candyQ.shift(), f = it.face || 0, fx = Math.sin(f), fz = Math.cos(f), side = M.rand(-0.6, 0.6);
          c.x = it.x + fx * 0.32; c.z = it.z + fz * 0.32; c.y = it.y + 0.5;
          c.vx = fx * M.rand(1.6, 2.4) + fz * side; c.vz = fz * M.rand(1.6, 2.4) - fx * side; c.vy = M.rand(2, 3); c.t = 0; c.b = 0;
          it.candies.push(c);
          it.flap = 1;
          if (VX.Audio._tone) { VX.Audio._tone(900 + it.candies.length * 120, 0.08, 'square', 0.05, 1400); }
        }
      }
      if (it.flap > 0) it.flap = Math.max(0, it.flap - dt * 4);
      // vuelan, botan y revientan dando su premio
      if (it.candies && it.candies.length) {
        for (const c of it.candies) {
          c.t += dt; c.vy -= 12 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
          const g = game.world.groundAt(c.x, c.z, c.y + 0.3);
          if (c.y < g + 0.05) { c.y = g + 0.05; if (c.b < 2) { c.vy = Math.abs(c.vy) * 0.45; c.vx *= 0.6; c.vz *= 0.6; c.b++; VX.Audio._tone && VX.Audio._tone(1300, 0.04, 'sine', 0.04, 900); } else { c.vy = 0; c.vx *= 0.8; c.vz *= 0.8; } }
          if (c.t > 1.35 && !c.done) { c.done = true; this.candyPrize(c, game); }
        }
        it.candies = it.candies.filter((c) => !c.done);
      }
    }
    // el caramelo revienta: su premio
    candyPrize(c, game) {
      const P = game.player, at = (k = 0) => ({ x: c.x + k * 0.5, y: c.y, z: c.z });
      const up = (kind, k) => { const u = VX.Upgrades.random(1, game, [], kind)[0]; if (u) this.addItem({ kind: 'upgrade', up: u, price: 0, ...at(k), title: u.name + (u.rare ? ' ★ RARA' : ''), desc: u.desc, color: u.color, shape: u.shape }); return !!u; };
      const gold = (n) => this.dropGold(c.x, c.y + 0.3, c.z, n);
      const thr = (n) => { const ty = VX.Throw && VX.Throw.randomType(game.weapon); if (ty) this.addItem({ ...VX.Throw.item(ty, n, 0), ...at() }); return !!ty; };
      const ess = (n) => { VX.Profile.add('essence', n); VX.Profile.save(); game.essenceBanked = (game.essenceBanked || 0) + n; };
      const gun = () => {
        const list = VX.Weapons.GUNS.filter((id) => !game.weapon.has(id) && VX.Profile.weaponUnlocked(id));
        if (!list.length) return false;
        const id = M.choice(list), d = VX.Weapons.DEFS[id];
        this.addItem({ kind: 'weapon', weapon: id, price: 0, ...at(), title: d.name, desc: 'Gratis', color: [1, 0.85, 0.5], shape: 'star' });
        return true;
      };
      let txt = '', big = false;
      switch (c.kind) {
        case 'obj': VX.Profile.unlockObjectives(null); txt = '¡OBJETIVOS DE PARTIDA desbloqueados!'; big = true; break;
        case 'gold': { const n = c.tier === 'wood' ? M.randInt(10, 18) : c.tier === 'silver' ? M.randInt(18, 28) : M.randInt(28, 40); gold(n); txt = `${n} de oro`; break; }
        case 'heart': this.dropHeart(c.x, c.y + 0.3, c.z, 25); txt = 'Un corazón'; break;
        case 'throw': if (thr(2)) txt = 'Explosivos'; else { gold(12); txt = 'Oro'; } break;
        case 'up': up('normal'); txt = 'Una mejora'; break;
        case 'rare': up('rare'); txt = '★ ¡Mejora rara!'; big = true; break;
        case 'ess': { const n = c.tier === 'gold' ? 10 : 5; ess(n); txt = `+${n} de esencia`; break; }
        case 'gun': if (gun()) { txt = '¡Un arma!'; big = true; } else { up('rare'); txt = '★ ¡Mejora rara!'; big = true; } break;
        case 'jackpot': up('rare', -0.6); up('normal', 0.6); gold(40); P.heal(P.maxHp); txt = '¡¡PREMIO GORDO!! Rara, mejora, oro y vida'; big = true; break;
      }
      game.hud.toast('Caramelo: ' + txt);
      if (big) { VX.Audio.upgrade ? VX.Audio.upgrade() : VX.Audio.reward(); game.shake(0.15); } else VX.Audio.reward();
      for (let i = 0; i < (big ? 40 : 18); i++) game.particles.spawn(c.x, c.y + 0.1, c.z, M.rand(-2, 2), M.rand(1, 4), M.rand(-2, 2), c.col[0], c.col[1], c.col[2], 0.035, M.rand(0.5, 1.1), 1, 1);
    }
    // dibujo de la máquina de chicles (de pie en el suelo, mirando a it.face)
    renderGumball(batch, it) {
      const f = it.face || 0, cf = Math.cos(f), sf = Math.sin(f), q = M.qY(f);
      const W = (lx, ly, lz) => [it.x + lx * cf + lz * sf, it.y + ly, it.z - lx * sf + lz * cf];   // local → mundo (z local = hacia delante)
      const box = (lx, ly, lz, sx, sy, sz, r, g, b, e = 0) => { const p = W(lx, ly, lz); batch.rbox(p[0], p[1], p[2], sx, sy, sz, q, r, g, b, e); };
      const RED = [0.72, 0.08, 0.07], RED2 = [0.5, 0.05, 0.05], CHR = [0.78, 0.8, 0.84];
      // pie y columna
      box(0, 0.05, 0, 0.56, 0.1, 0.56, ...RED2);
      box(0, 0.14, 0, 0.46, 0.08, 0.46, ...RED);
      box(0, 0.45, 0, 0.2, 0.55, 0.2, ...RED);
      for (const yy of [0.25, 0.65]) box(0, yy, 0, 0.23, 0.03, 0.23, ...CHR, 0.05);
      // cuerpo con el mecanismo
      box(0, 0.88, 0, 0.5, 0.32, 0.5, ...RED);
      box(0, 1.05, 0, 0.54, 0.04, 0.54, ...CHR, 0.05);
      box(0, 0.88, 0.251, 0.24, 0.24, 0.02, ...CHR, 0.08);                     // placa de la ranura
      box(0, 0.94, 0.262, 0.1, 0.025, 0.01, 0.05, 0.05, 0.05);                  // ranura de la llave
      const kc = VX.KEY_TIERS[it.spinT > 0 ? it.spinTier : 'gold'].col;
      box(0, 0.94, 0.266, 0.06, 0.012, 0.01, kc[0], kc[1], kc[2], it.spinT > 0 ? 0.9 : 0.3);   // luz de la ranura
      // manivela: eje y brazo que gira
      box(0, 0.84, 0.29, 0.06, 0.06, 0.06, ...CHR, 0.1);
      const a = it.crank || 0;
      for (let k = 1; k <= 3; k++) box(Math.sin(a) * 0.035 * k, 0.84 + Math.cos(a) * 0.035 * k, 0.31, 0.035, 0.035, 0.03, ...CHR, 0.1);
      box(Math.sin(a) * 0.14, 0.84 + Math.cos(a) * 0.14, 0.33, 0.05, 0.05, 0.06, 0.15, 0.15, 0.15);   // pomo
      // salida con la trampilla
      box(0, 0.76, 0.252, 0.14, 0.09, 0.02, 0.05, 0.04, 0.04);
      box(0, 0.8 - (it.flap || 0) * 0.04, 0.27 + (it.flap || 0) * 0.04, 0.13, 0.015, 0.06, ...CHR, 0.05);
      // (0.59) globo de cristal en vóxeles: una cáscara de cristal teñida con el color de los chicles
      // que tiene detrás (así se «ven» dentro sin puntos sueltos), con un brillo arriba a la izquierda
      const GY = 1.32, GR = 0.3, V = 0.06;
      if (!it.shell) {
        const C = [[1, 0.2, 0.25], [1, 0.82, 0.15], [0.3, 0.55, 1], [0.3, 0.9, 0.3], [0.75, 0.35, 1], [1, 0.55, 0.1], [0.95, 0.95, 0.95]];
        it.shell = [];
        const n = Math.ceil(GR / V);
        for (let ix = -n; ix <= n; ix++) for (let iy = -n; iy <= n; iy++) for (let iz = -n; iz <= n; iz++) {
          const x = ix * V, y = iy * V, z = iz * V, d = Math.hypot(x, y, z);
          if (d > GR || d < GR - V * 1.05 || y < -GR * 0.75) continue;
          // chicle «detrás» del cristal: color al azar estable por celda, más lleno abajo
          const fill = y < GR * 0.35;
          const ball = fill && ((ix * 7 + iy * 13 + iz * 5) & 3) !== 0 ? C[Math.abs(ix * 3 + iy * 5 + iz * 11) % C.length] : null;
          const hl = (x < -0.08 && y > 0.12 && z > 0.05 && ((ix + iy) & 1)) ? 1 : 0;   // brillo del cristal
          it.shell.push({ x, y, z, ball, hl, k: ix * 31 + iy * 17 + iz });
        }
      }
      const spin = it.spinT > 0 ? Math.floor((it.t || 0) * 14) : 0;
      const C2 = [[1, 0.2, 0.25], [1, 0.82, 0.15], [0.3, 0.55, 1], [0.3, 0.9, 0.3], [0.75, 0.35, 1], [1, 0.55, 0.1], [0.95, 0.95, 0.95]];
      const G = [0.72, 0.86, 0.95];
      for (const v of it.shell) {
        let c = v.ball;
        if (c && spin) c = C2[(Math.abs(v.k) + spin) % C2.length];   // al girar, los chicles se revuelven
        let r, g, b, e;
        if (v.hl) { r = 0.8; g = 0.88; b = 0.95; e = 0.2; }
        else if (c) { r = c[0] * 0.62 + 0.04; g = c[1] * 0.62 + 0.05; b = c[2] * 0.62 + 0.07; e = 0.04; }
        else { r = 0.28; g = 0.36; b = 0.44; e = 0.05; }
        box(v.x, GY + v.y, v.z, V, V, V, r, g, b, e);
      }
      box(0, GY - GR * 0.75, 0, 0.5, 0.04, 0.5, ...CHR, 0.05);   // aro de la base del globo
      // tapa
      box(0, GY + GR + 0.01, 0, 0.3, 0.06, 0.3, ...RED);
      box(0, GY + GR + 0.07, 0, 0.1, 0.05, 0.1, ...CHR, 0.08);
      // los caramelos que van saliendo
      for (const c of it.candies || []) {
        const s = 0.085, gl = 0.35 + Math.sin(c.t * 14) * 0.2;
        batch.box(c.x, c.y + s / 2, c.z, s, s, s, c.col[0], c.col[1], c.col[2], gl);
        batch.box(c.x - 0.015, c.y + s * 0.8, c.z - 0.015, 0.025, 0.025, 0.025, 1, 1, 1, 0.6);
      }
    }

    interact(it, game) {
      if (VX.RoomEvents && VX.RoomEvents.interact(it, game, this)) return;   // (0.61) salas de evento
      if (it.kind === 'rest') {
        it.taken = true;
        game.player.heal(Math.round(game.player.maxHp * 0.35));
        VX.Audio.save();
        game.hud.banner('DESCANSAS', 'El cristal cierra tus heridas (+35% de vida)', 3);
        for (let i = 0; i < 40; i++)
          game.particles.spawn(it.x, it.y, it.z, M.rand(-3, 3), M.rand(1, 5), M.rand(-3, 3), 0.4, 0.9, 1, 0.05, M.rand(0.6, 1.4), 1);
        return;
      }
      if (it.kind === 'stairs') { if (VX.Coop.active) { game.enterSecret(); return; } it.taken = true; game.enterSecret(); return; }   // en cooperativo se vota
      if (it.kind === 'perk') { VX.HordeMode.buyPerk(game, it); return; }
      if (it.kind === 'secretChest') {
        it.taken = true;
        const p = it.prop, top = p.oy + p.h * VX.PV;
        VX.Audio.reward(); VX.Audio.door && VX.Audio.door();
        // la tapa salta por los aires
        p.blast(p.cx, top - 0.05, p.cz, 0.22, 25, game);
        for (let i = 0; i < 30; i++) game.particles.spawn(p.cx, top, p.cz, M.rand(-1.5, 1.5), M.rand(2, 5), M.rand(-1.5, 1.5), 1, 0.8, 0.3, 0.04, M.rand(0.6, 1.4), 1, 1);
        const tier = it.tier;   // cofre de cerradura: el botín depende de la llave usada
        const thr = () => { const ty = VX.Throw && VX.Throw.randomType(game.weapon); if (ty) this.addItem({ ...VX.Throw.item(ty, 1, 0), x: p.cx + M.rand(-0.4, 0.4), y: top + 0.2, z: p.cz + M.rand(-0.4, 0.4) }); };
        const upg = (kind) => { const up = VX.Upgrades.random(1, game, [], kind)[0]; if (up) this.addItem({ kind: 'upgrade', up, price: 0, x: p.cx, y: top + 0.3, z: p.cz, title: up.name + (up.rare ? ' ★ RARA' : ''), desc: up.desc, color: up.color, shape: up.shape }); };
        if (tier === 'wood') {
          this.dropGold(p.cx, top + 0.2, p.cz, M.randInt(8, 14));
          if (Math.random() < 0.5) this.dropHeart(p.cx, top + 0.3, p.cz, 15); else thr();
          game.hud.toast('Cofre de madera: un poco de botín');
        } else if (tier === 'silver') {
          this.dropGold(p.cx, top + 0.2, p.cz, M.randInt(15, 24));
          this.dropHeart(p.cx, top + 0.3, p.cz, 25);
          upg('normal');
          game.hud.toast('Cofre de plata: ¡buen botín!');
        } else if (tier === 'gold') {
          this.dropGold(p.cx, top + 0.2, p.cz, M.randInt(28, 40));
          this.dropHeart(p.cx, top + 0.3, p.cz, 30);
          upg('rare');
          if (Math.random() < 0.5) thr();
          game.hud.toast('¡Cofre de oro: gran tesoro!');
        } else {
          this.dropGold(p.cx, top + 0.2, p.cz, M.randInt(18, 28));
          this.dropHeart(p.cx, top + 0.3, p.cz, 25);
          upg(Math.random() < 0.5 ? 'rare' : 'normal');
          game.hud.toast('¡Tesoro!');
        }
        return;
      }
      if (it.kind === 'key') { it.taken = true; game.takeKey(it.color3); return; }
      if (it.kind === 'keyAltar') { this.spinKeys(it, game); return; }
      if (it.kind === 'vault') return;   // (se mantiene pulsado: lo lleva update)
      if (it.kind === 'vaultTalk') {
        // (0.63.3) cambiar la máquina: caja registradora ↔ caja fuerte
        if (it.sk && (it.sk.state === 'hostile' || it.sk.dead)) { game.hud.toast('No está para charlas'); return; }
        const P = VX.Profile, now = P.data.vaultSkin === 'caja' ? 'registradora' : 'caja';
        P.data.vaultSkin = now; P.dirty = true; P.save();
        if (it.sk) { it.sk.say(game, now === 'caja' ? '¿Una caja fuerte? Para un cliente como tú, lo que haga falta.' : 'Vuelve la vieja registradora. Tiene su encanto, ¿eh?'); it.sk.act = 'wave'; it.sk.actT = 1.5; }
        VX.Audio.upgrade();
        for (const o of this.items) if (o.kind === 'vault' && !o.taken) { o.flash = 1; for (let i = 0; i < 24; i++) game.particles.spawn(o.x, o.y + 0.7, o.z, M.rand(-1.5, 1.5), M.rand(0.5, 3), M.rand(-1.5, 1.5), 1, 0.85, 0.4, 0.04, 0.9, 1, 1); }
        this.vaultTalkDesc();
        return;
      }
      if (it.kind === 'lockdoor') { game.tryVault(it); return; }
      if (it.kind === 'map') { it.taken = true; game.studyMap(); return; }
      if (it.kind === 'supply') { it.taken = true; VX.HordeMode.openSupply(game, it); return; }
      if (it.kind === 'evac') { it.taken = true; VX.HordeMode.callEvac(game); return; }
      if (it.kind === 'chest') {
        it.taken = true;
        if (it.mimic) {
          // ¡era un mímico!
          VX.Audio.roar(); game.shake(0.5);
          const z = new VX.Zombie('mimic', it.x, it.z, game.floor, { y: game.world.groundAt(it.x, it.z, it.y + 0.3) });
          z.spawnT = 0; game.enemies.push(z);
          const r = game.currentRoom; r.cleared = false; r.pendingWaves = 0;
          game.hud.banner('¡ERA UN MÍMICO!', 'Mátalo y escupirá su tesoro', 2.5);
        } else {
          VX.Audio.reward();
          const up = VX.Upgrades.random(1, game, [], Math.random() < 0.5 ? 'rare' : 'normal')[0];
          if (up) this.addItem({ kind: 'upgrade', up, price: 0, x: it.x, y: it.y + 0.2, z: it.z, title: up.name + (up.rare ? ' ★ RARA' : ''), desc: up.desc, color: up.color, shape: up.shape });
          game.pickups.dropGold(it.x, it.y + 0.5, it.z, 8 + game.floor);
          // y a veces un accesorio o algo para lanzar
          const tt = VX.Throw.randomType(game.weapon), ex = Math.random() < 0.5 || !tt ? VX.Throw.attachItem(game.weapon, 0) : VX.Throw.item(tt, 2, 0);
          if (ex) this.addItem({ ...ex, x: it.x + 0.7, y: it.y + 0.2, z: it.z });
          game.hud.banner('COFRE', 'Dentro había algo útil', 2);
        }
        return;
      }
      if (it.price > game.stats.gold) {
        VX.Audio.deny();
        game.hud.toast('No tienes suficiente oro');
        return;
      }
      game.stats.gold -= it.price;
      it.taken = true;
      if (it.kind === 'restock') {
        // campana del vendedor: repone el género (se puede usar las veces que diga el Santuario)
        VX.Audio.buy(); VX.Audio.gold();
        game.spawner.restockShop(game, it.shopRoom || game.currentRoom);
        it.uses = (it.uses || 1) - 1;
        if (it.freeFirst) { it.freeFirst = false; if (it.uses > 0) { it.price = it.paidPrice; it.basePrice = it.paidPrice; } }
        if (it.uses > 0) { it.taken = false; it.basePrice = Math.round((it.basePrice || it.price) * 1.6); it.price = Math.round(it.price * 1.6); it.desc = `El vendedor repone todo el género (queda ${it.uses})`; }
        game.hud.banner('¡GÉNERO NUEVO!', 'El vendedor ha repuesto los altares', 2.2);
      } else if (it.kind === 'mystery') {
        // caja misteriosa: normal, rara o maldita
        const r = Math.random(), kind = r < 0.6 ? 'normal' : r < 0.88 ? 'rare' : 'curse';
        const up = VX.Upgrades.random(1, game, [], kind, true)[0];
        VX.Audio.reward();
        if (up) {
          const tag = up.rare ? ' ★ RARA' : up.curse ? ' ☠ MALDITA' : '';
          if (up.curse) { up.apply(game); VX.Profile.codexUp(up.id); game.upgradesTaken.push(up); game.hud.banner('¡MALDICIÓN!', `La caja traía «${up.name}»: ${up.desc}`, 3.5); game.hud.refreshUpgrades(game); VX.Audio.deny(); }
          else this.addItem({ kind: 'upgrade', up, price: 0, x: it.x, y: it.y + 0.2, z: it.z, title: up.name + tag, desc: up.desc, color: up.color, shape: up.shape });
        }
      } else if (it.kind === 'offering') {
        VX.Profile.add('essence', it.essence);
        VX.Profile.save();
        game.essenceBanked = (game.essenceBanked || 0) + it.essence;
        VX.Audio.reward();
        game.hud.banner('OFRENDA ACEPTADA', `+${it.essence} de esencia`, 3);
        if (it.again) { it.taken = false; it.price = Math.round(it.price * 1.5); it.basePrice = it.price; }   // altar de las almas: se repite, más caro
      } else if (it.kind === 'weapon') {
        const r = game.weapon.giveWeapon(it.weapon);
        const name = VX.Weapons.DEFS[it.weapon].name;
        if (it.slotData) {   // (0.57) el arma que lanzaste: vuelve con su munición y su nivel
          const sl = game.weapon.slots.find((x) => x.id === it.weapon);
          if (sl) { const keep = r === 'refill'; Object.assign(sl, it.slotData); if (keep) { sl.ammo = game.weapon.magFor(it.weapon); } }
          VX.Audio.reload();
          if (r === 'added' || r === 'refill') { game.hud.toast(name + ' recuperada'); if (it.onTake) it.onTake(game); return; }
        }
        VX.Audio.upgrade();
        if (r === 'refill') game.hud.banner(name.toUpperCase(), 'Cargador lleno');
        else if (r === 'added') game.hud.banner('NUEVA ARMA: ' + name.toUpperCase(), '');
        else game.hud.banner('NUEVA ARMA: ' + name.toUpperCase(), `Sustituye a: ${VX.Weapons.DEFS[r].name}`);
        if (it.onTake) it.onTake(game);
      } else if (it.kind === 'gunUp') {
        const W = game.weapon, sl = W.slots.find((x) => x.id === it.weapon);
        if (!sl || (sl.lvl || 1) >= it.toLvl) { game.stats.gold += it.price; it.taken = false; VX.Audio.deny(); game.hud.toast(sl ? 'Esa arma ya tiene ese nivel' : 'No llevas esa arma'); return; }
        sl.lvl = it.toLvl;
        sl.ammo = W.magFor(sl.id);
        VX.Audio.upgrade(); VX.Audio.buy(); VX.Audio.reload();
        game.hud.banner(VX.Weapons.DEFS[sl.id].name.toUpperCase() + ' ' + (sl.lvl === 3 ? 'III' : 'II'), sl.lvl === 3 ? 'Nivel máximo' : 'Más daño y cargador', 2.5);
        if (it.onTake) it.onTake(game);
      } else if (it.kind === 'throw') {
        VX.Throw.give(game, it.type, it.n || 1);
        if (it.price > 0) VX.Audio.buy();
      } else if (it.kind === 'attach') {
        const g = game.weapon.giveAttach(it.att, game);
        if (!g) { game.stats.gold += it.price; it.taken = false; VX.Audio.deny(); game.hud.toast('No le cabe a ninguna de tus armas'); return; }
        VX.Audio.upgrade(); if (it.price > 0) VX.Audio.buy();
      } else if (it.kind === 'camo') {
        const sk = VX.Weapons.findSkin(it.skin);
        if (!sk || !VX.Profile.buyShopSkin(it.skin)) { game.stats.gold += it.price; it.taken = false; VX.Audio.deny(); game.hud.toast('Ya tienes ese camuflaje'); return; }
        VX.Audio.upgrade(); VX.Audio.buy();
        game.hud.banner('CAMUFLAJE: ' + sk.name.toUpperCase(), 'Ya en la Armería, para todas tus armas', 3);
        game.stats.purchases++;
        // se ven ya en la tienda los que quedan por comprar: si no queda ninguno, nada más
      } else if (it.kind === 'refill') {
        game.weapon.refillAll();
        VX.Audio.buy(); VX.Audio.reload();
        game.hud.banner('MUNICIÓN COMPLETA', 'Cargadores y reservas a tope', 2.2);
      } else if (it.kind === 'heal') {
        if (game.weapon.mods.berserkPact) { game.hud.toast('El Pacto del berserker no te deja usar botiquines'); }
        else game.player.heal(it.amount);
        VX.Audio.buy();
        game.hud.toast(`+${it.amount} de vida`);
      } else {
        it.up.apply(game);
        VX.Profile.codexUp(it.up.id);
        game.upgradesTaken.push(it.up);
        VX.Upgrades.checkSynergies(game);
        game.weapon.accent = it.up.color.slice();
        if (it.price > 0) VX.Audio.buy();
        VX.Audio.upgrade();
        game.hud.banner(it.up.name.toUpperCase(), it.up.desc);
        game.hud.refreshUpgrades(game);
        if (it.onTake) it.onTake(game);
      }
      for (let i = 0; i < 24; i++)
        game.particles.spawn(it.x, it.y + 0.5, it.z, M.rand(-3, 3), M.rand(1, 5), M.rand(-3, 3), it.color[0], it.color[1], it.color[2], 0.07, M.rand(0.5, 1), 1);
    }

    render(batch) {
      // Monedas
      for (const g of this.gold) {
        const q = M.qY(g.t * 4);
        if (g.heal) {
          // corazón de vóxeles
          const s = 0.035, by = g.y + 0.05 + Math.sin(g.t * 3) * 0.03;
          for (const [a, b] of [[-1, 1], [1, 1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, -1], [0, -1], [1, -1], [0, -2]]) {
            M.qRot(q, a * s, b * s, 0, tmp);
            if (g.regen) batch.rbox(g.x + tmp[0], by + tmp[1], g.z + tmp[2], s, s, s, q, 0.45, 1, 0.3, 0.9); else batch.rbox(g.x + tmp[0], by + tmp[1], g.z + tmp[2], s, s, s, q, 1, 0.15, 0.2, 0.8);
          }
          continue;
        }
        if (g.ammo) {
          // caja de munición: verde oliva con las puntas de las balas asomando
          const by = g.y + 0.05 + Math.sin(g.t * 3) * 0.03;
          batch.rbox(g.x, by, g.z, 0.2, 0.13, 0.12, q, 0.24, 0.28, 0.14, 0.12);
          for (let k = -2; k <= 2; k++) { M.qRot(q, k * 0.035, 0.085, 0, tmp); batch.rbox(g.x + tmp[0], by + tmp[1], g.z + tmp[2], 0.025, 0.05, 0.025, q, 0.85, 0.65, 0.25, 0.5); }
          continue;
        }
        // moneda: disco octogonal con canto y relieve; gira en el aire y reposa plana en el suelo
        const cq = g.rest ? M.qMul(M.qY(g.spin || (g.spin = Math.random() * 6)), M.qX(Math.PI / 2)) : M.qMul(M.qY(g.t * 5), M.qX(g.t * 7));
        const cy = g.rest ? g.y + 0.014 : g.y;
        batch.rbox(g.x, cy, g.z, 0.17, 0.115, 0.028, cq, 0.95, 0.72, 0.14, 0.35);
        batch.rbox(g.x, cy, g.z, 0.115, 0.17, 0.028, cq, 0.95, 0.72, 0.14, 0.35);
        M.qRot(cq, 0, 0, 0.012, tmp);
        batch.rbox(g.x + tmp[0], cy + tmp[1], g.z + tmp[2], 0.075, 0.075, 0.012, cq, 0.75, 0.52, 0.08, 0.25);
        M.qRot(cq, 0, 0, -0.012, tmp);
        batch.rbox(g.x + tmp[0], cy + tmp[1], g.z + tmp[2], 0.075, 0.075, 0.012, cq, 0.75, 0.52, 0.08, 0.25);
      }
      // Objetos flotantes
      for (const it of this.items) {
        if (it.hiddenOwned) continue;
        if (it.kind === 'roulette') { VX.RoomEvents.renderRoulette(batch, it); continue; }
        if (it.noDraw) continue;
        if (it.kind === 'weapon' || it.kind === 'gunUp') { this.renderWeapon(batch, it); continue; }
        if (it.kind === 'supply') { this.renderSupply(batch, it); continue; }
        if (it.kind === 'keyAltar') { this.renderGumball(batch, it); continue; }
        if (it.kind === 'vault') { this.renderVault(batch, it); continue; }
        if (it.kind === 'secretChest' || it.kind === 'perk' || it.kind === 'lockdoor') continue;   // se ve el propio cofre / la máquina / la reja
        if (it.kind === 'stairs') {
          // foso con escalones de piedra que bajan hacia la pared y se pierden en la oscuridad
          const dx = it.dx, dz = it.dz, L = it.L || 1.6, Wd = it.Wd || 0.8, n = 7;
          const ax = dx !== 0 ? 0 : 1, az = dz !== 0 ? 0 : 1;
          const Pt = (t, a) => [it.fx - dx * t + ax * a, it.fz - dz * t + az * a];
          for (let i = 0; i < n; i++) {
            const t = L - (i + 0.5) * (L / n), top = -0.28 * (i + 1), k = 0.75 - i * 0.09;
            const [cx, cz] = Pt(t, 0), sl = L / n;
            batch.box(cx, top - 1.5, cz, dx ? sl : Wd * 2, 3, dz ? sl : Wd * 2, 0.3 * k, 0.28 * k, 0.3 * k, 0);
            const [ex, ez] = Pt(t + sl * 0.45, 0);
            batch.box(ex, top - 0.02, ez, dx ? 0.06 : Wd * 2, 0.04, dz ? 0.06 : Wd * 2, 0.42 * k, 0.4 * k, 0.42 * k, 0);   // borde del peldaño
          }
          // paredes del foso y fondo oscuro
          for (const sgn of [-1, 1]) { const [sx, sz] = Pt(L / 2, sgn * (Wd + 0.06)); batch.box(sx, -1.3, sz, dx ? L : 0.12, 2.6, dz ? L : 0.12, 0.16, 0.15, 0.17, 0); }
          { const [sx, sz] = Pt(L + 0.06, 0); batch.box(sx, -1.3, sz, dx ? 0.12 : Wd * 2, 2.6, dz ? 0.12 : Wd * 2, 0.16, 0.15, 0.17, 0); }
          { const [bx, bz] = Pt(-0.3, 0); batch.box(bx, -2.6, bz, dx ? 0.8 : Wd * 2, 0.1, dz ? 0.8 : Wd * 2, 0.01, 0.005, 0.015, 0); }
          // brocal alrededor y resplandor violeta que sube del fondo
          for (const sgn of [-1, 1]) { const [sx, sz] = Pt(L / 2, sgn * (Wd + 0.12)); batch.box(sx, 0.05, sz, dx ? L + 0.24 : 0.12, 0.1, dz ? L + 0.24 : 0.12, 0.35, 0.33, 0.36, 0); }
          { const [sx, sz] = Pt(L + 0.12, 0); batch.box(sx, 0.05, sz, dx ? 0.12 : Wd * 2 + 0.24, 0.1, dz ? 0.12 : Wd * 2 + 0.24, 0.35, 0.33, 0.36, 0); }
          const gl = 0.5 + Math.sin(it.t * 3) * 0.3;
          { const [gx, gz] = Pt(0.1, 0); batch.box(gx, -2.0, gz, 0.5, 0.05, 0.5, 0.6 * gl, 0.2 * gl, 1 * gl, 1); }
          if (Math.random() < 0.3 && VX.game) { const [px, pz] = Pt(M.rand(0, L * 0.5), M.rand(-Wd, Wd)); VX.game.particles.spawn(px, -1.2, pz, 0, M.rand(0.5, 1.2), 0, 0.7, 0.3, 1, 0.03, 1.5, 1, 1); }
          continue;
        }
        const mdl = itemModel(it);
        if (mdl) {
          // objeto en 3D: gira despacio y flota; en la tienda, quieto sobre el mostrador
          // tamaño según el objeto (las mejoras y las llaves, algo más pequeñas)
          const vs = (it.kind === 'chest' || it.kind === 'rest' ? 0.034 : it.kind === 'upgrade' || it.kind === 'offering' ? 0.03 : it.kind === 'key' ? 0.028 : it.kind === 'keyAltar' ? 0.045 : 0.032), q = M.qY(it.t * 1.1);
          const by = it.fall ? it.y + 0.05 : it.kind === 'rest' || it.kind === 'offering' || it.kind === 'bloodAltar' || it.kind === 'well' ? it.y + 0.12 + Math.sin(it.t * 1.5) * 0.015 : it.y + 0.36 + Math.sin(it.t * 2.2) * 0.05;   // (0.58.2) el cristal y la ofrenda, apoyados
          for (const o of mdl) {
            M.qRot(q, o[0] * vs, o[1] * vs, o[2] * vs, tmp);
            batch.rbox(it.x + tmp[0], by + tmp[1], it.z + tmp[2], vs, vs, vs, q, o[3], o[4], o[5], Math.max(o[6], 0.12));
          }
          const c = it.color || [1, 1, 1], gl = 0.5 + Math.sin(it.t * 3) * 0.3;
          for (let k = 0; k < 3; k++) {
            const a = it.t * 1.6 + k * Math.PI * 2 / 3;
            batch.box(it.x + Math.cos(a) * 0.34, by + 0.12 + Math.sin(it.t * 3 + k) * 0.1, it.z + Math.sin(a) * 0.34, 0.025, 0.025, 0.025, c[0], c[1], c[2], gl);
          }
          continue;
        }
        const vs = 0.06;
        const q = M.qY(it.t * 1.6);
        const by = it.y + 0.55 + Math.sin(it.t * 2.2) * 0.08;
        const vox = SHAPE_VOX[it.shape] || SHAPE_VOX.star;
        const c = it.color;
        for (const o of vox) {
          M.qRot(q, o[0] * vs, o[1] * vs, o[2] * vs, tmp);
          batch.rbox(it.x + tmp[0], by + tmp[1], it.z + tmp[2], vs, vs, vs, q, c[0], c[1], c[2], 0.55);
        }
        // halo orbitando
        for (let k = 0; k < 4; k++) {
          const a = it.t * 2 + k * Math.PI / 2;
          batch.box(it.x + Math.cos(a) * 0.4, by + Math.sin(it.t * 3 + k) * 0.15, it.z + Math.sin(a) * 0.4, 0.04, 0.04, 0.04, c[0], c[1], c[2], 1);
        }
      }
    }
  }

  // Caja de suministros militar (verde, con cierres y la tapa marcada)
  Pickups.prototype.renderSupply = function (batch, it) {
    const s = 0.05, x0 = it.x, z0 = it.z, y0 = it.y;
    const q = M.qY(it.rot || 0);
    const P = (a, b, c, cr, cg, cb, e = 0) => { M.qRot(q, a * s, b * s, c * s, tmp); batch.rbox(x0 + tmp[0], y0 + tmp[1], z0 + tmp[2], s, s, s, q, cr, cg, cb, e); };
    for (let a = -7; a <= 7; a++) for (let c = -4; c <= 4; c++) for (let b = 0; b < 9; b++) {
      const edge = Math.abs(a) === 7 || Math.abs(c) === 4 || b === 0 || b === 8;
      if (!edge) continue;
      let cr = 0.2, cg = 0.25, cb = 0.12;
      if (b === 6) { cr = 0.12; cg = 0.14; cb = 0.08; }                       // junta de la tapa
      if ((Math.abs(a) === 5 || Math.abs(a) === 6) && (b === 5 || b === 6) && Math.abs(c) === 4) { cr = 0.5; cg = 0.48; cb = 0.42; }   // cierres
      if (b === 8 && Math.abs(a) <= 3 && c === 0) { cr = 0.75; cg = 0.6; cb = 0.15; }   // marca amarilla
      if (b === 8 && a === 0 && Math.abs(c) <= 2) { cr = 0.75; cg = 0.6; cb = 0.15; }
      P(a, b + 0.5, c, cr, cg, cb);
    }
    // resplandor para encontrarla en la oscuridad
    const gl = 0.4 + Math.sin(it.t * 3) * 0.25;
    for (let k = 0; k < 4; k++) {
      const a = it.t * 1.5 + k * Math.PI / 2;
      batch.box(x0 + Math.cos(a) * 0.55, y0 + 0.65 + Math.sin(it.t * 2 + k) * 0.1, z0 + Math.sin(a) * 0.55, 0.04, 0.04, 0.04, 1, 0.85, 0.35, gl);
    }
  };

  // Arma expuesta sobre su pedestal, girando
  Pickups.prototype.renderWeapon = function (batch, it) {
    const model = VX.Weapons.coloredModel(it.weapon, VX.Profile.skinFor(it.weapon));
    const g = 0.022;
    const q = M.qMul(M.qY(it.t * 1.2), M.qZ(0.15));
    const by = it.y + 0.6 + Math.sin(it.t * 2) * 0.06;
    for (const v of model) {
      if (v.tag === 'hand' || v.tag === 'wrist' || v.tag === 'sleeve') continue;
      M.qRot(q, v.x * g, v.y * g, (v.z + 10) * g, tmp);
      batch.rbox(it.x + tmp[0], by + tmp[1], it.z + tmp[2], g, g, g, q, v.r, v.g, v.b, Math.max(v.e, 0.12));
    }
  };

  VX.Pickups = Pickups;
  VX.SHAPES = SHAPES;
  VX.SHAPE_VOX = SHAPE_VOX;
})();
