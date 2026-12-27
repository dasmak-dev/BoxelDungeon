// Punto de entrada: inicializa sistemas y arranca el bucle principal.
(function () {
  const canvas = document.getElementById('game');
  VX.Settings.load();
  VX.Profile.load();

  let ok = false;
  try { ok = VX.Renderer.init(canvas); } catch (e) { console.error(e); ok = false; }
  if (!ok) {
    document.getElementById('title').classList.add('hidden');
    document.getElementById('noWebgl').classList.remove('hidden');
    return;
  }

  VX.Input.init(canvas);
  VX.HUD.init();
  VX.Settings.apply();
  const game = new VX.Game();
  VX.game = game; // accesible desde la consola para depurar
  VX.onLimb = (body) => game.noteLimb(body);   // objetivos: brazos y piernas arrancados
  if (new URLSearchParams(location.search).get('test') === '1') setTimeout(() => { VX.Menus.hideAll(); VX.SelfTest.run(game); }, 1500);   // modo de pruebas
  if (new URLSearchParams(location.search).get('test') === 'all') setTimeout(() => { VX.Menus.hideAll(); VX.SmokeTest.run(game); }, 1500);   // prueba de todos los modos
  VX.Menus.init(game);
  VX.Touch.init(game);

  VX.Input.onLockChange = (locked) => {
    if (!locked && game.state === 'playing' && !VX.testing) game.pause();
  };
  window.addEventListener('keydown', (e) => {
    // (0.61.7) pausa sólo con Esc (con el ratón capturado, el navegador suelta el ratón y eso ya pausa)
    if (e.code === 'Escape' && game.state === 'playing') { VX.Input.unlock(); game.pause(); }
  });

  // Si el juego deja de verse (otra pestaña, minimizado, otra ventana encima) se calla y se pausa.
  // En el cooperativo la partida sigue (no se puede parar a los demás), pero tampoco suena.
  const away = () => { VX.Audio.setHidden && VX.Audio.setHidden(true); if (game.state === 'playing' && !VX.testing) { VX.Input.unlock(); game.pause(); } };
  const back = () => { if (!document.hidden) VX.Audio.setHidden && VX.Audio.setHidden(false); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); else back(); });
  window.addEventListener('blur', away);
  window.addEventListener('focus', back);
  window.addEventListener('pagehide', away);

  // Calidad automática por escalones finos: si los FPS caen, se quita primero lo que menos se nota
  // (oclusión, resplandor, polvo, niebla, sombras de antorchas…) y sólo al final se baja la
  // resolución y el nivel de calidad. Si sobra margen durante un rato, se devuelve paso a paso.
  const STEPS = [
    { label: 'completa' },
    { label: 'sin oclusión ambiental', ssao: 0 },
    { label: 'sin resplandor', bloom: 0 },
    { label: 'sin polvo ni niebla baja', dust: 0, gf: 0 },
    { label: 'menos partículas', part: 0.65 },
    { label: 'resolución 90 %', scale: 0.9 },
    { label: 'sin sombras de antorchas', torch: 0 },
    { label: 'resolución 80 %', scale: 0.8 },
    { label: 'sin sombras', shadows: 0 },
    { label: 'calidad media', q: 'media' },
    { label: 'calidad media · 85 %', q: 'media', scale: 0.85 },
    { label: 'calidad baja', q: 'baja' },
  ];
  // (0.67) en el móvil, dos escalones más de resolución antes de rendirse
  const TOUCHDEV = document.body.classList.contains('touch') || !!(VX.Audio && VX.Audio.mobile) || !!(window.matchMedia && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
  if (TOUCHDEV) STEPS.push({ label: 'calidad baja · 85 %', q: 'baja', scale: 0.85 }, { label: 'calidad baja · 70 %', q: 'baja', scale: 0.7 });
  // (0.67) Sin vaivén: antes subía al ir bien, al subir volvía a ir mal y bajaba otra vez, en bucle
  // (en el móvil se notaba muchísimo). Ahora:
  //  - tras cada cambio se esperan 4 s antes de medir (el propio cambio da un tirón);
  //  - las ventanas con un tirón (cambio de sala, carga) no cuentan;
  //  - si sube y en menos de 30 s tiene que volver a bajar, ese escalón queda como techo y cada
  //    intento de subir espera el doble que el anterior;
  //  - el escalón al que llega se recuerda en este aparato y la siguiente partida empieza ahí.
  const AQ = { t: 0, frames: 0, low: 0, high: 0, step: 0, ceil: 0, wait: 0, upAt: -1e9, upFrom: -1, backoff: 1, hitch: false, clock: 0, toastAt: -1e9, applied: false };
  const AQKEY = 'vx_autoq_' + (TOUCHDEV ? 'm' : 'd');
  const aqSave = () => { try { localStorage.setItem(AQKEY, JSON.stringify({ step: AQ.step, ceil: AQ.ceil, v: STEPS.length })); } catch (e) { /* sin almacenamiento */ } };
  try { const o = JSON.parse(localStorage.getItem(AQKEY) || 'null'); if (o && o.v === STEPS.length) { AQ.step = Math.max(0, Math.min(STEPS.length - 1, o.step | 0)); AQ.ceil = Math.max(0, Math.min(AQ.step, o.ceil | 0)); } } catch (e) { /* nada */ }
  // lo que dice el escalón actual, sobre los ajustes que ha elegido el jugador
  function applyStep(n) {
    const S = VX.Settings.data, R = VX.Renderer;
    const has = (k) => STEPS.slice(1, n + 1).some((s) => s[k] !== undefined);
    const last = (k, d) => { let v = d; for (let i = 1; i <= n; i++) if (STEPS[i][k] !== undefined) v = STEPS[i][k]; return v; };
    const order = ['baja', 'media', 'alta'];
    const q = order[Math.min(order.indexOf(S.quality), order.indexOf(last('q', S.quality)))];
    VX.AQoff = { dust: has('dust'), gf: has('gf'), torch: has('torch') };
    R.setQuality(q, S.shadows && !has('shadows'));
    R.setPost(S.bloom && !has('bloom') && q !== 'baja', S.ssao && !has('ssao') && q === 'alta');
    if (VX.Q) VX.Q.particles *= has('part') ? 0.65 : 1;
    const sc = last('scale', 1);
    if (sc < 1) { R.renderScale *= sc; R.resize(); }
    AQ.wait = 4; AQ.t = 0; AQ.frames = 0; AQ.hitch = false;
  }
  VX.autoQ = AQ;
  function autoQuality(realDt) {
    const S = VX.Settings.data;
    if (!S.autoQuality || game.state !== 'playing') { AQ.t = 0; AQ.frames = 0; AQ.hitch = false; return; }
    AQ.clock += realDt;
    if (!AQ.applied) { AQ.applied = true; if (AQ.step > 0) applyStep(AQ.step); }
    if (AQ.wait > 0) { AQ.wait -= realDt; return; }
    // un tirón es un fotograma mucho más largo de lo normal *para este aparato* (en uno que va a 5 FPS,
    // 0,2 s es lo normal, no un tirón)
    AQ.ema = AQ.ema ? AQ.ema + (Math.min(realDt, 1) - AQ.ema) * 0.05 : realDt;
    if (realDt > 0.1 && realDt > AQ.ema * 3.5) AQ.hitch = true;
    AQ.t += realDt; AQ.frames++;
    if (AQ.t < 2) return;
    const fps = AQ.frames / AQ.t, hitch = AQ.hitch;
    AQ.t = 0; AQ.frames = 0; AQ.hitch = false;
    if (hitch) return;   // carga o cambio de sala: no dice nada del rendimiento normal
    const tgt = S.batterySaver ? 30 : S.fpsCap || 60;   // con límite de FPS, "ir bien" es llegar a ese límite
    if (fps < tgt * 0.8) { AQ.low++; AQ.high = 0; } else if (fps > tgt * 0.95) { AQ.high++; AQ.low = 0; } else { AQ.low = 0; AQ.high = Math.max(0, AQ.high - 1); }
    if (AQ.low >= 2 && AQ.step < STEPS.length - 1) {
      const from = AQ.step;
      AQ.step = Math.min(STEPS.length - 1, AQ.step + (fps < tgt * 0.4 ? 3 : fps < tgt * 0.6 ? 2 : 1)); AQ.low = 0; AQ.high = 0;
      // acababa de subir y no aguanta: ese nivel es demasiado para este aparato
      if (AQ.upFrom >= 0 && AQ.clock - AQ.upAt < 30 && from <= AQ.upFrom - 1) { AQ.ceil = Math.max(AQ.ceil, AQ.upFrom); AQ.backoff = Math.min(16, AQ.backoff * 2); }
      AQ.upFrom = -1;
      applyStep(AQ.step); aqSave(); AQ.wait = 2.5;   // bajando se puede volver a medir antes
      if (AQ.clock - AQ.toastAt > 20) { AQ.toastAt = AQ.clock; game.hud.toast(`Calidad automática: ${STEPS[AQ.step].label} (${Math.round(fps)} FPS)`); }
    } else if (AQ.step > 0 && AQ.high >= 8 * AQ.backoff) {
      AQ.high = 0;
      if (AQ.step - 1 < AQ.ceil) {
        // el techo se revisa muy de vez en cuando (puede que el aparato estuviera caliente)
        if (AQ.backoff < 16) { AQ.backoff *= 2; return; }
        AQ.ceil = Math.max(0, AQ.ceil - 1); AQ.backoff = 4;
      }
      AQ.upFrom = AQ.step; AQ.upAt = AQ.clock;
      AQ.step--; applyStep(AQ.step); aqSave();
    }
  }
  VX.resetAutoQuality = () => { AQ.step = 0; AQ.ceil = 0; AQ.backoff = 1; AQ.upFrom = -1; VX.AQoff = null; aqSave(); };
  // con poca batería y sin cargar, se sugiere (una vez) el modo de ahorro
  if (navigator.getBattery) navigator.getBattery().then((b) => {
    const check = () => { if (!VX.Settings.data.batterySaver && !b.charging && b.level <= 0.2 && !VX.saverHinted) { VX.saverHinted = true; game.hud.toast('Batería baja: activa «Ahorro de batería» en Ajustes → Gráficos'); } };
    b.addEventListener('levelchange', check); b.addEventListener('chargingchange', check); check();
  }).catch(() => {});

  // Instalable (PWA): service worker y botón «Instalar» en el menú
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  const installBtn = document.getElementById('installBtn');
  const standalone = window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches) || navigator.standalone;
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (installBtn) installBtn.classList.remove('hidden'); });
  window.addEventListener('appinstalled', () => { deferredInstall = null; if (installBtn) installBtn.classList.add('hidden'); });
  // iPhone/iPad: Safari no avisa; se explica cómo hacerlo a mano
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (installBtn && iOS && !standalone) { installBtn.classList.remove('hidden'); document.getElementById('installInfo').textContent = 'En Safari: Compartir → «Añadir a pantalla de inicio»'; }
  if (installBtn) installBtn.addEventListener('click', async () => {
    VX.Audio.click && VX.Audio.click();
    if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) { /* nada */ } deferredInstall = null; installBtn.classList.add('hidden'); }
    else if (iOS) game.hud.toast('En Safari pulsa Compartir y luego «Añadir a pantalla de inicio»');
  });

  // ---- medidor de rendimiento (Ajustes → Mostrar FPS) ----
  VX.perf = { on: false, n: 0, real: 0, upd: 0, ren: 0, worst: 0, fps: 0, cpuU: 0, cpuR: 0, worstOut: 0, gpu: -1 };
  // tiempo de la tarjeta gráfica con consultas de tiempo (si el navegador las da; si no, sólo CPU)
  const GT = { ext: null, q: [], cur: null, acc: 0, n: 0 };
  try { GT.ext = VX.Renderer.gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch (e) { GT.ext = null; }
  function gpuBegin() {
    const gl = VX.Renderer.gl, X = GT.ext;
    if (!X || GT.cur || GT.q.length > 4) return;
    GT.cur = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, GT.cur);
  }
  function gpuEnd() {
    const gl = VX.Renderer.gl, X = GT.ext;
    if (!X || !GT.cur) return;
    gl.endQuery(X.TIME_ELAPSED_EXT); GT.q.push(GT.cur); GT.cur = null;
    while (GT.q.length) {
      const q = GT.q[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!gl.getParameter(X.GPU_DISJOINT_EXT)) { GT.acc += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; GT.n++; }
      gl.deleteQuery(q); GT.q.shift();
    }
    if (GT.n >= 15) { VX.perf.gpu = GT.acc / GT.n; GT.acc = 0; GT.n = 0; }
  }

  let last = performance.now(), nextT = 0;
  function loop(now) {
    // límite de FPS (30 o 60): se salta los refrescos de pantalla que sobran
    // ahorro de batería: 30 FPS. En los menús (título, pausa, ajustes…) también 30: no hace falta más y así
    // la tarjeta gráfica no va a tope (con FPS sin límite podía zumbar o acelerar el ventilador al cargar)
    const menu = game.state !== 'playing' && game.state !== 'dying';
    const cap = VX.Settings.data.batterySaver || menu ? 30 : VX.Settings.data.fpsCap;
    // (0.61) reparto con reloj objetivo: también sirve para límites que no dividen el refresco (144 en 180 Hz)
    if (cap) {
      const iv = 1000 / cap;
      if (now < nextT - 1) { requestAnimationFrame(loop); return; }
      nextT = now - nextT > iv ? now + iv : nextT + iv;
    }
    const realDt = (now - last) / 1000;
    const dt = Math.min(0.05, realDt);
    last = now;
    if (realDt < 1) autoQuality(realDt);
    const PF = VX.perf;
    try {
      const t0 = performance.now();
      VX.Pad.poll(dt, game);
      game.update(dt);
      VX.Touch.update(game, dt);
      if (VX.Music && VX.Music.tick) VX.Music.tick();   // (0.67) también desde el bucle: el temporizador se retrasa en el móvil
      const t1 = performance.now();
      if (PF.on) gpuBegin();
      game.render();
      if (PF.on) gpuEnd();
      const t2 = performance.now();
      // (0.61) medidor: FPS reales, tiempo de CPU (lógica + preparar el dibujo), GPU y el peor fotograma
      PF.n++; PF.real += realDt; PF.upd += t1 - t0; PF.ren += t2 - t1; PF.worst = Math.max(PF.worst, realDt * 1000);
      if (PF.real >= 0.5) {
        PF.fps = PF.n / PF.real; PF.cpuU = PF.upd / PF.n; PF.cpuR = PF.ren / PF.n; PF.worstOut = PF.worst;
        PF.n = 0; PF.real = 0; PF.upd = 0; PF.ren = 0; PF.worst = 0;
      }
    } catch (e) { console.error(e); }
    VX.Input.endFrame();
    VX.Pad.endFrame();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // Con la ventana minimizada o en otra pestaña el navegador deja de llamar a requestAnimationFrame.
  // En el cooperativo eso congelaba la partida de todos si era el anfitrión (y al invitado lo dejaba
  // quieto). Un «reloj» en un worker (que el navegador no frena tanto) sigue moviendo el juego, sin dibujar.
  try {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),50);};';
    const tick = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    let hidLast = 0;
    tick.onmessage = () => {
      if (!document.hidden || !VX.Coop.active) return;
      const now = performance.now();
      let realDt = (now - (hidLast || now - 50)) / 1000;
      hidLast = now; last = now;
      realDt = Math.min(realDt, 0.5);
      try {
        while (realDt > 0.0001) { const step = Math.min(0.05, realDt); game.update(step); realDt -= step; }
      } catch (e) { console.error(e); }
      VX.Input.endFrame();
    };
    document.addEventListener('visibilitychange', () => { hidLast = 0; tick.postMessage(document.hidden ? 1 : 0); });
  } catch (e) { /* sin workers: como antes */ }
})();
