// El mundo: cadena de habitaciones, colisiones, raycast y destrucción.
(function () {
  const S = VX.S;

  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  class World {
    constructor() {
      this.rooms = [];
      this.flow = null;
      this.flowRoom = null;
      this.flowTimer = 0;
    }

    reset() {
      for (const r of this.rooms) r.dispose();
      this.rooms = [];
      this.flow = null; this.flowRoom = null;
    }

    // Primera sala (inicio, guardado, título)
    addStart(type, index, exits, template, zone = 0) {
      // (0.67) si la revisión encuentra algo sin arreglo (una puerta que no da a ninguna parte), otra vez
      let r;
      for (let tries = 0; tries < 3; tries++) {
        r = new VX.Room(index, type, template || VX.RoomPool.pick(type, zone), { entrance: 'zn', exits, zone });
        r.place(-r.cx, -4);
        r.build();
        if (!(r.valid && r.valid.fatal) || tries === 2) break;
        r.dispose();
      }
      if (r.valid) r.valid.rebuilt = r.valid.rebuilt || 0;
      this.rooms.push(r);
      return r;
    }

    // Sala vecina conectada a la salida 'side' de 'cur'
    addNeighbor(cur, side, type, exits, zone = 0, extra = {}) {
      const ent = VX.Room.OPP[side];
      const opts = { entrance: ent, exits, zone };
      // las salas laterales no invaden a las otras vecinas (fondo ≤ el de la sala actual)…
      // …salvo la guarida del jefe, que siempre es grande: entonces son las del frente/fondo
      // las que no pueden ser más anchas que la sala actual
      if ((side === 'xp' || side === 'xn') && type !== 'boss') opts.maxD = cur.d;
      if ((side === 'zp' || side === 'zn') && extra.lateralBoss) opts.maxW = cur.w;
      let r, rebuilt = 0;
      for (let tries = 0; tries < 3; tries++) {
        r = new VX.Room(cur.index + 1, type, VX.RoomPool.pick(type, zone), opts);
        let ox, oz;
        if (side === 'zp') { ox = cur.ox + cur.cx - r.cx; oz = cur.oz + cur.D; }
        else if (side === 'zn') { ox = cur.ox + cur.cx - r.cx; oz = cur.oz - r.D; }
        else if (side === 'xp') { ox = cur.ox + cur.W; oz = cur.oz + cur.cz - r.cz; }
        else { ox = cur.ox - r.W; oz = cur.oz + cur.cz - r.cz; }
        r.place(ox, oz);
        r.build();
        if (!(r.valid && r.valid.fatal) || tries === 2) break;   // (0.67) sala sin arreglo: se hace otra
        r.dispose(); rebuilt++;
      }
      if (r.valid) r.valid.rebuilt = rebuilt;
      r.parent = cur; r.parentSide = side;
      cur.doors[side].neighbor = r;
      cur.doors[side].type = type;
      this.rooms.push(r);
      return r;
    }

    keepOnly(list) {
      this.rooms = this.rooms.filter((r) => {
        if (list.includes(r)) return true;
        r.dispose();
        return false;
      });
      this.flow = null; this.flowRoom = null;
    }

    // Salas visibles: la actual y las vecinas con la puerta abierta
    visibleRooms(current) {
      if (!current) return this.rooms;
      const out = [current];
      for (const s in current.doors) {
        const d = current.doors[s];
        if (d.neighbor && !d.closed) out.push(d.neighbor);
      }
      return out;
    }

    // Altura del suelo (m). (0.65) Con y: el suelo que hay bajo esa altura (para lo que está en un piso de arriba)
    groundAt(x, z, y) {
      const gx = Math.floor(x / S), gz = Math.floor(z / S);
      const r = this.roomAtG(gx, gz);
      if (!r) return 0;
      return r.groundL(gx - r.ox, gz - r.oz, y);
    }

    roomAtG(gx, gz) {
      const l = this._lastRoom;   // casi siempre se pregunta por la misma sala
      if (l && l.containsG(gx, gz) && this.rooms.includes(l)) return l;
      for (const r of this.rooms) if (r.containsG(gx, gz)) return (this._lastRoom = r);
      return null;
    }
    roomAt(x, z) { return this.roomAtG(Math.floor(x / S), Math.floor(z / S)); }

    getBlock(gx, gy, gz) {
      if (gy < 0) return VX.Blocks.BEDROCK; // suelo
      const r = this.roomAtG(gx, gz);
      if (!r) return 0;
      return r.get(gx - r.ox, gy, gz - r.oz);
    }

    isSolidG(gx, gy, gz) { return VX.Blocks.isSolid(this.getBlock(gx, gy, gz)); }
    isSolidAt(x, y, z) { return this.isSolidG(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S)); }
    // Igual, pero sin las celdas invisibles de colisión de los objetos (para partículas)
    isSolidVisibleAt(x, y, z) { const b = this.getBlock(Math.floor(x / S), Math.floor(y / S), Math.floor(z / S)); return !VX.Blocks.invisible[b] && VX.Blocks.isSolid(b); }

    // ¿Colisiona la caja con algún vóxel sólido?
    boxCollides(minx, miny, minz, maxx, maxy, maxz) {
      const x0 = Math.floor(minx / S), x1 = Math.floor((maxx - 1e-6) / S);
      const y0 = Math.floor(miny / S), y1 = Math.floor((maxy - 1e-6) / S);
      const z0 = Math.floor(minz / S), z1 = Math.floor((maxz - 1e-6) / S);
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          const r = this.roomAtG(x, z);
          for (let y = y0; y <= y1; y++) {
            if (y < 0) return true;
            if (!r) continue;
            if (VX.Blocks.isSolid(r.get(x - r.ox, y, z - r.oz))) return true;
          }
        }
      return false;
    }

    // Lista de vóxeles destructibles que tocan la caja (para el jefe "excavadora")
    smashBox(minx, miny, minz, maxx, maxy, maxz, game) {
      const x0 = Math.floor(minx / S), x1 = Math.floor((maxx - 1e-6) / S);
      const y0 = Math.max(0, Math.floor(miny / S)), y1 = Math.floor((maxy - 1e-6) / S);
      const z0 = Math.floor(minz / S), z1 = Math.floor((maxz - 1e-6) / S);
      let n = 0;
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          const r = this.roomAtG(x, z);
          if (!r) continue;
          for (let y = y0; y <= y1; y++) {
            const lx = x - r.ox, lz = z - r.oz;
            const t = r.get(lx, y, lz);
            if (VX.Blocks.isDestructible(t)) { this.destroyCell(r, lx, y, lz, t, game, n < 30 ? 1 : 0); n++; }
          }
        }
      return n;
    }

    // Raycast DDA contra la rejilla. Devuelve el primer vóxel sólido.
    raycast(ox, oy, oz, dx, dy, dz, maxDist) {
      let gx = Math.floor(ox / S), gy = Math.floor(oy / S), gz = Math.floor(oz / S);
      const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
      const tDX = Math.abs(S / (dx || 1e-9)), tDY = Math.abs(S / (dy || 1e-9)), tDZ = Math.abs(S / (dz || 1e-9));
      const bx = (gx + (dx > 0 ? 1 : 0)) * S, by = (gy + (dy > 0 ? 1 : 0)) * S, bz = (gz + (dz > 0 ? 1 : 0)) * S;
      let tMX = dx !== 0 ? (bx - ox) / dx : Infinity;
      let tMY = dy !== 0 ? (by - oy) / dy : Infinity;
      let tMZ = dz !== 0 ? (bz - oz) / dz : Infinity;
      let t = 0, nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < 1400; i++) {
        const b = this.getBlock(gx, gy, gz);
        if (b && b !== 17 && VX.Blocks.isSolid(b)) {   // las celdas PROP las resuelve el propio objeto
          return { t, gx, gy, gz, nx, ny, nz, block: b, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t };
        }
        if (tMX < tMY && tMX < tMZ) { gx += stepX; t = tMX; tMX += tDX; nx = -stepX; ny = 0; nz = 0; }
        else if (tMY < tMZ) { gy += stepY; t = tMY; tMY += tDY; nx = 0; ny = -stepY; nz = 0; }
        else { gz += stepZ; t = tMZ; tMZ += tDZ; nx = 0; ny = 0; nz = -stepZ; }
        if (t > maxDist) return null;
        if (gy > 60) return null;
      }
      return null;
    }

    // Línea de visión libre entre dos puntos
    lineOfSight(ax, ay, az, bx, by, bz) {
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.01) return true;
      const h = this.raycast(ax, ay, az, dx / d, dy / d, dz / d, d);
      return !h;
    }

    destroyCell(r, lx, ly, lz, t, game, debris = 4) {
      r.set(lx, ly, lz, 0);
      if (game && VX.Coop.active) VX.Coop.noteCell(game, r.ox + lx, ly, r.oz + lz);   // cooperativo: los demás lo rompen también
      // cristales y persianas: se viene abajo el panel entero
      if (game && VX.Blocks.info[t].shatter) { this.shatter(r, lx, ly, lz, t, game); return; }
      if (t === VX.Blocks.BARREL && game) { this.detonateBarrel(r, lx, ly, lz, game); return; }
      if (game) this.queueSupport(r, lx, ly, lz);
      if (game && game.particles) {
        const col = VX.Blocks.color(t, r.ox + lx, ly, r.oz + lz, [0, 0, 0]);
        const cx = (r.ox + lx + 0.5) * S, cy = (ly + 0.5) * S, cz = (r.oz + lz + 0.5) * S;
        for (let i = 0; i < debris; i++) {
          game.particles.spawn(cx + VX.M.rand(-0.1, 0.1), cy + VX.M.rand(-0.1, 0.1), cz + VX.M.rand(-0.1, 0.1),
            VX.M.rand(-3, 3), VX.M.rand(1, 5), VX.M.rand(-3, 3),
            col[0], col[1], col[2], VX.M.rand(0.05, 0.12), VX.M.rand(2.5, 5), 0);
        }
        // si el bloque sujetaba una antorcha, cae
        for (const t of r.torches) {
          if (t.alive && t.anchor[0] === lx && t.anchor[1] === ly && t.anchor[2] === lz) {
            t.alive = false;
            for (let i = 0; i < 12; i++) game.particles.spawn(t.x, t.y, t.z, VX.M.rand(-2, 2), VX.M.rand(0, 3), VX.M.rand(-2, 2), 1, 0.6, 0.2, 0.05, VX.M.rand(0.4, 1), 1);
            VX.Audio.torch();
          }
        }
      }
    }

    // Rompe de golpe todas las celdas del mismo tipo unidas a la que se ha roto
    shatter(r, sx, sy, sz, t, game) {
      const M = VX.M, glass = VX.Blocks.info[t].glass;
      const q = [[sx, sy, sz]], seen = new Set([r.idx(sx, sy, sz)]);
      for (let h = 0; h < q.length && q.length < 700; h++) {
        const [x, y, z] = q[h];
        for (const [dx, dy, dz] of N6) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          if (!r.inBounds(nx, ny, nz)) continue;
          const i = r.idx(nx, ny, nz);
          if (seen.has(i) || r.grid[i] !== t) continue;
          seen.add(i); q.push([nx, ny, nz]);
        }
      }
      const col = VX.Blocks.color(t, r.ox + sx, sy, r.oz + sz, [0, 0, 0]);
      let n = 0;
      for (const [x, y, z] of q) {
        if (n++) r.set(x, y, z, 0);
        this.queueSupport(r, x, y, z);
        if (Math.random() < (glass ? 0.35 : 0.2)) {
          const cx = (r.ox + x + 0.5) * S, cy = (y + 0.5) * S, cz = (r.oz + z + 0.5) * S;
          if (glass) game.particles.spawn(cx, cy, cz, M.rand(-2.5, 2.5), M.rand(-0.5, 2), M.rand(-2.5, 2.5), 0.55, 0.75, 0.85, M.rand(0.025, 0.06), M.rand(1.2, 2.5), 0.15);
          else game.particles.spawn(cx, cy, cz, M.rand(-2, 2), M.rand(0, 3), M.rand(-2, 2), col[0], col[1], col[2], M.rand(0.04, 0.09), M.rand(1.5, 3), 0);
        }
      }
      if (glass) { VX.Audio.glass && VX.Audio.glass(q.length); }
      else { VX.Audio.crumble(); VX.Audio.slam && q.length > 30 && VX.Audio.punch(); }
      if (game.shake) game.shake(Math.min(0.25, q.length / 600));
    }

    // ---------- Derrumbes ----------
    // Al romper un bloque se comprueba si lo que había al lado sigue apoyado en el suelo
    // o en las paredes de la sala. Lo que queda colgando (un pilar sin base, un arco
    // sin columna…) se viene abajo de una pieza y, si es alto, se vuelca.
    queueSupport(r, lx, ly, lz) {
      (this.supportQ || (this.supportQ = [])).push([r, lx, ly, lz]);
      r.supGen = (r.supGen || 1) + 1;   // la estructura ha cambiado: lo que sabíamos de apoyos ya no vale
    }

    // Cada bloque roto abre «trabajos»: desde cada vecino se recorre lo que está unido a él hasta
    // encontrar el suelo, una pared de la sala o algo fijo. Si no lo encuentra, todo ese trozo cae.
    // No hay tamaño máximo: los trabajos grandes (la copa del árbol, un pedazo de techo) se reparten
    // entre varios fotogramas. Lo que ya se sabe que está apoyado se marca y corta las búsquedas.
    processSupport(game) {
      const Q = this.supportQ;
      const jobs = this.supportJobs || (this.supportJobs = []);
      if (Q && Q.length) {
        this.supportQ = [];
        for (const [r, x, y, z] of Q) for (const [dx, dy, dz] of N6) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          if (!this.movableAt(r, nx, ny, nz)) continue;
          const st = this.stampOf(r), i = r.idx(nx, ny, nz);
          if (st[i] === r.supGen || st[i] === -r.supGen) continue;   // ya lo cubre otro trabajo de esta generación
          st[i] = -r.supGen;
          jobs.push({ r, q: [nx, ny, nz], seen: [i], gen: r.supGen });
        }
      }
      if (!jobs.length) return;
      const lvl = VX.Renderer && VX.Renderer.quality === 'alta' ? 60000 : VX.Renderer && VX.Renderer.quality === 'baja' ? 15000 : 30000;
      let budget = (VX.Touch && VX.Touch.on) ? Math.min(lvl, 12000) : lvl;
      while (jobs.length && budget > 0) {
        const j = jobs[0];
        const res = this.stepSupport(j, budget);
        budget -= res.used;
        if (res.done) {
          jobs.shift();
          if (res.fall) {
            const r = j.r, cells = [];
            for (const i of j.seen) if (r.grid[i]) { const x = i % r.W, rest = (i - x) / r.W, z = rest % r.D, y = (rest - z) / r.D; cells.push([x, y, z]); }
            if (cells.length) game.addBlockFaller(r, cells);
          }
        }
      }
      if (jobs.length > 4000) jobs.splice(0, jobs.length - 4000);   // (antes 200: con una explosión grande se perdían trabajos y un árbol cortado podía quedarse flotando)
    }

    stampOf(r) { return r.supStamp || (r.supStamp = new Int32Array(r.W * r.H * r.D)); }
    movableAt(r, x, y, z) {
      if (!r.inBounds(x, y, z)) return false;
      const B = VX.Blocks, t = r.grid[r.idx(x, y, z)];
      if (!t || t === B.PROP || t === B.DOOR || t === B.BEDROCK || B.info[t].hp === Infinity) return false;
      const W = r.W, D = r.D;
      if (Math.min(x, z, W - 1 - x, D - 1 - z) < 4) return false;   // las paredes de la sala aguantan
      const top = r.ceilPlan ? r.H : r.ceilBase;
      return y < top;
    }

    // avanza un trabajo de búsqueda; devuelve cuánto ha gastado y si ha terminado (y si cae).
    // Búsqueda «primero el mejor»: avanza antes por las celdas más cercanas al suelo o a una pared,
    // así casi siempre encuentra el apoyo en pocos pasos; si el trozo está suelto, lo recorre entero.
    stepSupport(j, budget) {
      const r = j.r, B = VX.Blocks, W = r.W, D = r.D, st = this.stampOf(r);
      const top = r.ceilPlan ? r.H : r.ceilBase;
      const mOf = (x, z) => Math.min(x, z, W - 1 - x, D - 1 - z);
      const movable = (t) => t && t !== B.PROP && t !== B.DOOR && t !== B.BEDROCK && B.info[t].hp !== Infinity;
      const gen = r.supGen;
      let used = 0;
      const supported = () => { for (const i of j.seen) st[i] = gen; return { used, done: true, fall: false }; };
      if (!j.heap) {
        j.heap = []; j.mark = new Set(j.seen);
        const [x, y, z] = j.q;
        this.heapPush(j.heap, Math.min(y, mOf(x, z) - 3), x, y, z);
      }
      const hp = j.heap;
      while (hp.length) {
        if (used >= budget) return { used, done: false };
        used++;
        const [, x, y, z] = this.heapPop(hp);
        if (y === 0) return supported();
        for (const [dx, dy, dz] of N6) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          if (!r.inBounds(nx, ny, nz)) continue;
          if (ny >= top) { if (r.topSupports && r.grid[r.idx(nx, ny, nz)]) return supported(); continue; }
          const i = r.idx(nx, ny, nz), t = r.grid[i];
          if (!t) continue;
          if (st[i] === gen) return supported();
          if (mOf(nx, nz) < 4 || t === B.BEDROCK || t === B.DOOR) return supported();
          // los bloques indestructibles sueltos (lámparas de hierro, cristales…) no sujetan nada:
          // si no, una rama que roza una lámpara dejaba el árbol entero flotando
          if (!movable(t)) continue;
          if (j.mark.has(i)) continue;
          j.mark.add(i); j.seen.push(i);
          this.heapPush(hp, Math.min(ny, mOf(nx, nz) - 3), nx, ny, nz);
        }
      }
      return { used, done: true, fall: true };
    }
    heapPush(h, k, x, y, z) {
      h.push([k, x, y, z]);
      let i = h.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
    }
    heapPop(h) {
      const top = h[0], last = h.pop();
      if (h.length) {
        h[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, rr = l + 1;
          let m = i;
          if (l < h.length && h[l][0] < h[m][0]) m = l;
          if (rr < h.length && h[rr][0] < h[m][0]) m = rr;
          if (m === i) break;
          [h[m], h[i]] = [h[i], h[m]]; i = m;
        }
      }
      return top;
    }

    // Un barril explosivo dañado revienta: se quita entero y se programa la explosión
    detonateBarrel(r, lx, ly, lz, game) {
      const B = VX.Blocks.BARREL;
      const stack = [[lx, ly, lz]];
      let sx = 0, sy = 0, sz = 0, n = 0;
      const seen = new Set();
      while (stack.length) {
        const [x, y, z] = stack.pop();
        const k = (y * r.D + z) * r.W + x;
        if (seen.has(k)) continue;
        seen.add(k);
        sx += x; sy += y; sz += z; n++;
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          if (r.get(nx, ny, nz) === B) { r.set(nx, ny, nz, 0); stack.push([nx, ny, nz]); }
        }
      }
      const cx = (r.ox + sx / n + 0.5) * S, cy = (sy / n + 0.5) * S, cz = (r.oz + sz / n + 0.5) * S;
      game.queueExplosion({ x: cx, y: cy, z: cz, R: 2.4, dmg: 110, destr: 1, delay: 0.12 });
    }

    // Daño esférico a bloques. Devuelve nº de bloques destruidos.
    damageSphere(x, y, z, radius, dmg, game) {
      const r0 = Math.ceil(radius / S);
      const cgx = Math.floor(x / S), cgy = Math.floor(y / S), cgz = Math.floor(z / S);
      let destroyed = 0;
      for (let gx = cgx - r0; gx <= cgx + r0; gx++)
        for (let gz = cgz - r0; gz <= cgz + r0; gz++) {
          const r = this.roomAtG(gx, gz);
          if (!r) continue;
          for (let gy = Math.max(0, cgy - r0); gy <= cgy + r0; gy++) {
            const cx = (gx + 0.5) * S, cy = (gy + 0.5) * S, cz = (gz + 0.5) * S;
            const d = Math.hypot(cx - x, cy - y, cz - z);
            if (d > radius + S * 0.5) continue;
            const lx = gx - r.ox, lz = gz - r.oz;
            if (!r.inBounds(lx, gy, lz)) continue;
            const i = r.idx(lx, gy, lz);
            const t = r.grid[i];
            if (!VX.Blocks.isDestructible(t)) continue;
            const k = Math.max(0.25, 1 - d / (radius + S));
            r.hp[i] -= dmg * k;
            r.dirty = true;
            if (r.hp[i] <= 0) {
              this.destroyCell(r, lx, gy, lz, t, game, destroyed < 10 ? 2 : (destroyed < 40 ? 1 : 0));
              destroyed++;
            }
          }
        }
      if (destroyed && game) VX.Audio.crumble();
      return destroyed;
    }

    // ---------- Campo de flujo (pathfinding de los enemigos) ----------
    // Mapa de caminos hacia el jugador (0.65: por capas, sigue escaleras entre pisos).
    // Sólo se rehace si el jugador cambia de casilla o de piso, si cambia el mapa transitable o los
    // destinos extra (señuelos, compañeros); como mucho cada 0,25 s. Reutiliza la memoria.
    updateFlow(room, px, pz, dt, extra, py) {
      this.flowTimer -= dt;
      if (this.flowRoom === room && this.flowTimer > 0 && this.flow) return;
      room.navLive = true;   // ya se juega en ella: los cambios del mapa se juntan (ver Room.dirtyWalk)
      const nav = room.getNav(), W = room.W, D = room.D, N = nav.cs[W * D];
      const sx = VX.M.clamp(Math.floor(px / S) - room.ox, 0, W - 1), sz = VX.M.clamp(Math.floor(pz / S) - room.oz, 0, D - 1);
      const start = VX.Nav.at(nav, sz * W + sx, py === undefined ? undefined : py / S);
      let ek = '';
      if (extra) for (let i = 0; i + 1 < extra.length; i += 2) ek += (Math.floor(extra[i] / S)) + ',' + (Math.floor(extra[i + 1] / S)) + ';';
      this.flowTimer = 0.25;
      if (this.flow && this.flowRoom === room && this.flowNav === nav && this.flowVer === nav.ver && this.flowStart === start && this.flowEK === ek) return;
      this.flowRoom = room; this.flowNav = nav; this.flowVer = nav.ver; this.flowStart = start; this.flowEK = ek;
      if (!this.flow || this.flow.length !== N) { this.flow = new Int16Array(N); this.flowQ = new Int32Array(N); }
      const dist = this.flow, q = this.flowQ, cs = nav.cs, hh = nav.h, w = nav.w, col = nav.col, ST = VX.Nav.STEP, WD = W * D;
      dist.fill(-1);
      let qh = 0, qt = 0;
      dist[start] = 0; q[qt++] = start;
      // de pie sobre algo que no es suelo transitable (una caja, una mesa, lo alto de un pilar): también
      // valen los suelos de alrededor que quedan por debajo, para que vengan hasta el pie
      // (0.66.2) primero los de tu mismo piso (junto a una barandilla, tu casilla no cuenta como transitable);
      // sólo si no hay ninguno, los de debajo (si no, con el jugador arriba se quedaban todos abajo)
      if (!w[start]) {
        const c0 = col[start], x0 = c0 % W, z0 = (c0 - x0) / W, h0 = hh[start];
        for (let pass = 0; pass < 2 && qt <= 1; pass++) {
          const R = pass ? 4 : 6;
          for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
            const x = x0 + dx, z = z0 + dz;
            if (x < 0 || z < 0 || x >= W || z >= D) continue;
            const c = z * W + x;
            for (let j = cs[c]; j < cs[c + 1]; j++) {
              if (!w[j] || dist[j] >= 0) continue;
              const dh = hh[j] - h0;
              if (pass ? (dh <= ST && dh >= -16) : (dh <= ST && dh >= -ST * 2)) { dist[j] = Math.max(Math.abs(dx), Math.abs(dz)); q[qt++] = j; }
            }
          }
        }
      }
      // cooperativo: varios jugadores = varios destinos (cada zombi va al más cercano)
      if (extra) for (let i = 0; i + 1 < extra.length; i += 2) {
        const ex = VX.M.clamp(Math.floor(extra[i] / S) - room.ox, 0, W - 1), ez = VX.M.clamp(Math.floor(extra[i + 1] / S) - room.oz, 0, D - 1);
        const k = cs[ez * W + ex];
        if (dist[k] < 0) { dist[k] = 0; q[qt++] = k; }
      }
      while (qh < qt) {
        const a = q[qh++], c = col[a], cx = c % W, h = hh[a], nd = dist[a] + 1;
        for (let d = 0; d < 4; d++) {
          const n = d === 0 ? (cx < W - 1 ? c + 1 : -1) : d === 1 ? (cx > 0 ? c - 1 : -1) : d === 2 ? (c + W < WD ? c + W : -1) : (c >= W ? c - W : -1);
          if (n < 0) continue;
          for (let j = cs[n], e = cs[n + 1]; j < e; j++) {
            if (dist[j] >= 0 || !w[j]) continue;
            const dh = hh[j] - h;
            if (dh <= ST && dh >= -ST) { dist[j] = nd; q[qt++] = j; }
          }
        }
      }
    }

    // nodo de la sala del mapa de caminos en (x, z) a la altura y (m) — o -1
    flowNode(x, z, y) {
      const room = this.flowRoom;
      if (!room || !this.flow) return -1;
      const W = room.W, D = room.D, cx = Math.floor(x / S) - room.ox, cz = Math.floor(z / S) - room.oz;
      if (cx < 0 || cz < 0 || cx >= W || cz >= D) return -1;
      return VX.Nav.at(this.flowNav, cz * W + cx, y === undefined ? undefined : y / S);
    }

    // Paso hacia la casilla vecina con menos distancia desde el nodo k. Devuelve el nodo vecino o -1
    flowStep(k) {
      const room = this.flowRoom, nav = this.flowNav, dist = this.flow, Nv = VX.Nav;
      const W = room.W, D = room.D, c = nav.col[k], cx = c % W, cz = (c - cx) / W, h = nav.h[k];
      const cur = dist[k];
      let best = cur < 0 ? 32767 : cur, bn = -1;
      for (let oz = -1; oz <= 1; oz++)
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oz) continue;
          const nx = cx + ox, nz = cz + oz;
          if (nx < 0 || nz < 0 || nx >= W || nz >= D) continue;
          const j = Nv.near(nav, nz * W + nx, h, true);
          if (j < 0) continue;
          // en diagonal, las dos casillas de al lado tienen que ser transitables a esa altura
          if (ox && oz && (Nv.near(nav, cz * W + nx, h, true) < 0 || Nv.near(nav, nz * W + cx, h, true) < 0)) continue;
          const d = dist[j];
          if (d >= 0 && d < best) { best = d; bn = j; }
        }
      return bn;
    }

    // Dirección hacia el jugador según el campo de flujo
    flowDir(x, z, out, y) {
      out[0] = 0; out[1] = 0;
      const k = this.flowNode(x, z, y);
      if (k < 0) return false;
      const j = this.flowStep(k);
      if (j < 0) return false;
      const room = this.flowRoom, c = this.flowNav.col[j], W = room.W;
      // apuntar al centro de la celda vecina
      const tx = (room.ox + c % W + 0.5) * S, tz = (room.oz + Math.floor(c / W) + 0.5) * S;
      const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1;
      out[0] = dx / l; out[1] = dz / l;
      return true;
    }

    // ¿Se puede ir andando en línea recta entre dos puntos (m)? Usa el mapa transitable de la sala
    // de flujo: todas las celdas atravesadas deben ser transitables y sin escalones > 2 vóxeles.
    // Primer objeto (barril, caja…) que corta el rayo
    propHit(ox, oy, oz, dx, dy, dz, maxT) {
      let best = null;
      for (const r of this.rooms) for (const p of r.props) {
        if (p.dead || p.def.soft) continue;
        const h = p.rayHit(ox, oy, oz, dx, dy, dz, best ? best.t : maxT);
        if (h) best = h;
      }
      return best;
    }

    // Las cosas blandas (telarañas, paja, charcos) no paran la bala, pero se rompen a su paso
    cutSoft(ox, oy, oz, dx, dy, dz, maxT, dmg, game) {
      for (const r of this.rooms) for (const p of r.props) {
        if (p.dead || !p.def.soft) continue;
        const h = p.rayHit(ox, oy, oz, dx, dy, dz, maxT);
        if (h) p.hit(h, dmg, { dx, dy, dz }, game);
      }
    }

    // ¿Se puede ir andando en línea recta? (0.65) Siguiendo el piso: empieza a la altura y0 y, si se da y1,
    // tiene que acabar a esa altura (si no, un zombi de abajo «vería» camino recto hasta el jugador de arriba)
    straightWalk(x0, z0, x1, z1, y0, y1) {
      const room = this.flowRoom;
      if (!room) return false;
      const nav = room.getNav(), Nv = VX.Nav, W = room.W, D = room.D;
      const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
      const n = Math.max(1, Math.ceil(len / (S * 0.5)));
      let prev = -1, h = -1;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const cx = Math.floor((x0 + dx * t) / S) - room.ox, cz = Math.floor((z0 + dz * t) / S) - room.oz;
        if (cx < 0 || cz < 0 || cx >= W || cz >= D) return false;
        const c = cz * W + cx;
        if (c === prev) continue;
        let k;
        if (prev < 0) { k = Nv.at(nav, c, y0 === undefined ? undefined : y0 / S); }
        else {
          k = Nv.near(nav, c, h, i < n);
          if (k < 0) return false;
        }
        h = nav.h[k];
        prev = c;
      }
      if (y1 !== undefined && Math.abs(h * S - y1) > 0.7) return false;
      return true;
    }

    // Dirección suavizada hacia el jugador: sigue el campo de flujo varias celdas por delante y
    // apunta a la más lejana que se ve en línea recta (camino "estirado", sin zigzag de rejilla).
    pathDir(x, z, out, y) {
      out[0] = 0; out[1] = 0;
      const k0 = this.flowNode(x, z, y);
      if (k0 < 0) return false;
      const room = this.flowRoom, dist = this.flow, nav = this.flowNav, W = room.W;
      if (dist[k0] < 0) return this.flowDir(x, z, out, y);
      let k = k0, tx = 0, tz = 0, found = false;
      for (let step = 0; step < 14; step++) {
        if (dist[k] <= 0) break;
        const j = this.flowStep(k);
        if (j < 0) break;
        k = j;
        const c = nav.col[k];
        const wx = (room.ox + c % W + 0.5) * S, wz = (room.oz + Math.floor(c / W) + 0.5) * S;
        if (step < 2 || this.straightWalk(x, z, wx, wz, y, nav.h[k] * S)) { tx = wx; tz = wz; found = true; }
        else break;
      }
      if (!found) return this.flowDir(x, z, out, y);
      const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz);
      if (l < 1e-4) return this.flowDir(x, z, out, y);
      out[0] = dx / l; out[1] = dz / l;
      return true;
    }

    // ¿Hay camino desde (x, z, y) hasta el jugador? (distancia en casillas, -1 si no)
    // -1: no hay camino; -2: fuera de la sala del mapa de caminos (no se sabe)
    pathLen(x, z, y) {
      const k = this.flowNode(x, z, y);
      if (k < 0) return -2;
      if (this.flow[k] >= 0) return this.flow[k];
      // pegado a una pared o a un borde (su casilla no es transitable): mira las de alrededor a su altura
      const room = this.flowRoom, nav = this.flowNav, W = room.W, D = room.D, c0 = nav.col[k], x0 = c0 % W, z0 = (c0 - x0) / W, h = nav.h[k];
      let best = -1;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const x = x0 + dx, z = z0 + dz;
        if (x < 0 || z < 0 || x >= W || z >= D) continue;
        const j = VX.Nav.near(nav, z * W + x, h, true);
        if (j >= 0 && this.flow[j] >= 0 && (best < 0 || this.flow[j] < best)) best = this.flow[j];
      }
      return best;
    }

    // Reconstruye mallas: la sala del jugador entera, las demás poco a poco
    updateMeshes(R, current) {
      let budget = current && current.cleared ? 14 : 6;
      for (const r of this.rooms) {
        if (r === current) r.updateMeshes(R, 999);
        else if (budget > 0) budget -= r.updateMeshes(R, budget);
      }
    }

    // Las salas siguientes solo se dibujan si la puerta de salida está abierta
    render(R, current) {
      for (const r of this.visibleRooms(current)) r.draw(R);
    }
    renderGlass(R, current) {
      for (const r of this.visibleRooms(current)) r.drawGlass(R);
    }

    // Luces de antorchas de las salas visibles
    collectLights(out, t, rooms) {
      for (const r of rooms) {
        const TC = (VX.ZONES[r.zone || 0] || VX.ZONES[0]).torch || [3.3, 1.6, 0.5];
        for (const tc of r.torches) {
          if (!tc.alive) continue;
          const fl = 0.85 + Math.sin(t * 9 + tc.phase) * 0.08 + Math.sin(t * 23.7 + tc.phase * 3) * 0.06;
          out.push({ x: tc.x + tc.nx * 0.15, y: tc.y + 0.15, z: tc.z + tc.nz * 0.15, r: 10.5, cr: TC[0] * fl, cg: TC[1] * fl, cb: TC[2] * fl, torch: tc });
        }
        for (const sp of r.spikes) {
          if (sp.kind === 'spikes') continue;
          const PL = VX.POOLS[sp.kind] || VX.POOLS.acid;
          if (!PL.light) continue;
          const fl = 0.85 + Math.sin(t * 3 + sp.phase) * 0.15;
          out.push({ x: r.uX((sp.ux0 + sp.ux1 + 1) / 2), y: 0.5, z: r.uZ((sp.uz0 + sp.uz1 + 1) / 2), r: 5,
            cr: PL.light[0] * fl, cg: PL.light[1] * fl, cb: PL.light[2] * fl });
        }
        for (const f of r.features) {
          if (f.kind !== 'light') continue;
          if (f.cell !== undefined && !r.grid[f.cell]) continue;   // farola rota a tiros
          if (r.blackout && !f.flick) continue;                     // apagón: sólo quedan los fuegos
          let fl = 0.95 + Math.sin(t * 2 + f.x) * 0.05, c = f.c;
          if (f.candle) {
            // (0.67) vela: llama viva; se apaga si la rompes, si pasas corriendo al lado o si un zombi la roza,
            // echa un hilo de humo y se vuelve a encender sola al rato
            if (f.candle.dead) continue;
            const g = VX.game, dt = (g && g.frameDt) || 0.016;
            if (f.outT > 0) { f.outT -= dt; f.lit = 0; if (f.outT <= 0) f.lit = 0.01; }
            else {
              if (g && g.player && r === g.currentRoom) {
                const P = g.player, sp = Math.hypot(P.vx || 0, P.vz || 0), dp = Math.hypot(P.x - f.x, P.z - f.z);
                let gust = dp < 1.5 && sp > 3.6 && Math.abs(P.y + 1 - f.y) < 1.5;
                if (!gust) for (const e of g.enemies) if (!e.dead && Math.abs(e.x - f.x) < 0.9 && Math.abs(e.z - f.z) < 0.9 && Math.abs(e.y + 1 - f.y) < 1.4) { gust = true; break; }
                if (gust && Math.random() < 0.35) {
                  f.outT = 3 + Math.random() * 5; f.lit = 0;
                  for (let k = 0; k < 4; k++) VX.Renderer.smoke && VX.Renderer.smoke.add(f.x + (Math.random() - 0.5) * 0.1, f.y + 0.1 + k * 0.08, f.z + (Math.random() - 0.5) * 0.1, 0.12 + k * 0.05, 0.5, 0.5, 0.52, 0.35 - k * 0.06, 0, Math.random());
                  if (VX.Audio && VX.Audio.at && VX.Audio.puff) VX.Audio.at(f.x, f.y, f.z, () => VX.Audio.puff(), 1.5);
                }
              }
              f.lit = Math.min(1, f.lit + dt * 1.5);
            }
            if (f.lit <= 0.01) continue;
            fl = (0.72 + Math.sin(t * 11 + f.x * 7) * 0.12 + Math.sin(t * 27 + f.z * 5) * 0.08 + (Math.sin(t * 3.1 + f.x) > 0.93 ? -0.25 : 0)) * f.lit;
          }
          if (f.shaftLit) fl = 0.85 + Math.sin(t * 0.7 + f.x) * 0.12;   // la luz del haz respira despacio (nubes que pasan)
          if (f.flick) fl = r.big ? 0.82 + Math.sin(t * 7 + f.x * 3) * 0.06 + Math.sin(t * 13 + f.z * 5) * 0.04 : 0.75 + Math.sin(t * 13 + f.x * 3) * 0.13 + Math.sin(t * 29 + f.z * 5) * 0.09;
          if (f.broken) {
            if (r.big) continue;   // mapas abiertos: una luz rota está apagada, no parpadea sin parar
            fl *= Math.sin(t * 7.3 + f.x * 13) > 0.86 || Math.sin(t * 23 + f.z) > 0.97 ? 0.08 : 1;
          }
          if (f.siren) c = ((t * 2.2 + f.x) % 2) < 1 ? [1.4, 0.08, 0.06] : [0.1, 0.25, 1.6];
          out.push({ x: f.x, y: f.y, z: f.z, r: f.r * 1.15, cr: c[0] * 2.6 * fl, cg: c[1] * 2.6 * fl, cb: c[2] * 2.6 * fl, feat: r.big ? null : f });
        }
      }
    }

    // (0.67) Haces de luz: discos suaves sumados a lo largo de la diagonal (volumen de luz sin coste de
    // sombras) con motas de polvo que flotan dentro. Más tenues con «Menos destellos»
    renderShafts(t, rooms, cam) {
      const FI = VX.Renderer.fire;
      if (!FI) return;
      const soft = VX.Settings && VX.Settings.data.reduceFlash ? 0.6 : 1;
      for (const r of rooms) for (const f of r.features) {
        if (f.kind !== 'shaft') continue;
        const dx = f.x1 - f.x0, dy = f.y1 - f.y0, dz = f.z1 - f.z0, L = Math.hypot(dx, dy, dz);
        const mx = (f.x0 + f.x1) / 2, mz = (f.z0 + f.z1) / 2;
        if (cam && Math.hypot(mx - cam.x, mz - cam.z) > 34) continue;
        const breathe = (0.85 + Math.sin(t * 0.7 + f.ph) * 0.15) * soft, n = Math.ceil(L / 0.3);
        for (let i = 0; i <= n; i++) {
          const u = i / n, k = Math.sin(u * Math.PI) * 0.6 + 0.4;   // más fuerte en el medio, se abre un poco abajo
          FI.add(f.x0 + dx * u, f.y0 + dy * u, f.z0 + dz * u, f.w * (1 + u * 0.6) * 2, 0.05 * k * breathe, 0.06 * k * breathe, 0.085 * k * breathe, 1, 0, f.ph + i * 0.37);
        }
        // charco de luz en el suelo
        FI.add(f.x1, 0.05, f.z1, f.w * 3.2, 0.06 * breathe, 0.07 * breathe, 0.1 * breathe, 1, 0, f.ph);
        // polvo dentro del haz
        for (let i = 0; i < 10; i++) {
          const u = ((t * 0.035 + i * 0.1 + f.ph * 0.07) % 1), sw = Math.sin(t * 0.6 + i * 2.3) * f.w * 0.5;
          FI.add(f.x0 + dx * u + sw, f.y0 + dy * u, f.z0 + dz * u + Math.cos(t * 0.5 + i) * f.w * 0.5, 0.035, 0.5 * soft, 0.52 * soft, 0.6 * soft, 1, 0, i);
        }
      }
    }

    renderTorches(batch, t, rooms) {
      for (const r of rooms || this.rooms) {
        const FC = (VX.ZONES[r.zone || 0] || VX.ZONES[0]).flame || [1, 0.75, 0.25];
        for (const tc of r.torches) {
          if (!tc.alive) continue;
          const bx = tc.x - tc.nx * 0.18, bz = tc.z - tc.nz * 0.18;
          // soporte
          batch.box(bx, tc.y - 0.28, bz, 0.07, 0.07, 0.07, 0.15, 0.15, 0.17);
          batch.box(bx + tc.nx * 0.07, tc.y - 0.22, bz + tc.nz * 0.07, 0.06, 0.06, 0.06, 0.15, 0.15, 0.17);
          // palo
          for (let i = 0; i < 4; i++)
            batch.box(tc.x - tc.nx * (0.1 - i * 0.025), tc.y - 0.24 + i * 0.06, tc.z - tc.nz * (0.1 - i * 0.025), 0.05, 0.06, 0.05, 0.35, 0.22, 0.1);
          // llama
          for (let i = 0; i < 5; i++) {
            const k = Math.sin(t * 14 + i * 2.1 + tc.phase);
            const s = 0.06 - i * 0.008 + k * 0.01;
            const yy = tc.y + i * 0.05 + Math.abs(k) * 0.02;
            batch.box(tc.x + k * 0.012, yy, tc.z + Math.cos(t * 11 + i) * 0.012, s, s, s, FC[0] * (1 - i * 0.03), FC[1] * (1 - i * 0.12), FC[2] * (1 - i * 0.15), 1);
          }
        }
      }
    }
  }

  VX.World = World;
})();
