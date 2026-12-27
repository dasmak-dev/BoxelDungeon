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

  // (0.68) AJUSTE AUTOMÁTICO, UNA SOLA VEZ. La primera partida en este aparato se mide cuántos FPS da y
  // se va bajando la calidad hasta que va estable a 60 (o, si no llega ni en lo más bajo, a 30 con la
  // mejor calidad que aguante 30). El resultado se escribe en los AJUSTES del jugador y se guarda; a
  // partir de ahí no se vuelve a tocar nada: si el jugador cambia algo, se queda como él lo dejó.
  // (Antes la calidad automática iba subiendo y bajando todo el rato, y en el móvil se notaba muchísimo.)
  // Para repetirlo: Ajustes → Gráficos → «Ajuste automático».
  const TOUCHDEV = document.body.classList.contains('touch') || !!(VX.Audio && VX.Audio.mobile) || !!(window.matchMedia && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
  // escalones, de más a menos (cada uno añade lo suyo a los anteriores)
  const STEPS = [
    { label: 'como está' },
    { label: 'sin oclusión ambiental', set: { ssao: false } },
    { label: 'sin resplandor', set: { bloom: false } },
    { label: 'sin polvo ni niebla baja', set: { dust: false, groundFog: false } },
    { label: 'resolución 85 %', set: { resScale: 0.85 } },
    { label: 'sin sombras de antorchas', set: { torchShadows: false } },
    { label: 'sin sombras', set: { shadows: false } },
    { label: 'calidad media', set: { quality: 'media', resScale: 1 } },
    { label: 'calidad media · 85 %', set: { resScale: 0.85 } },
    { label: 'calidad media · 70 %', set: { resScale: 0.7 } },
    { label: 'calidad baja', set: { quality: 'baja', resScale: 1 } },
    { label: 'calidad baja · 80 %', set: { resScale: 0.8 } },
    { label: 'calidad baja · 65 %', set: { resScale: 0.65 } },
  ];
  const GFX = ['quality', 'shadows', 'torchShadows', 'ssao', 'bloom', 'dust', 'groundFog', 'resScale', 'fpsCap'];
  const CAL = { on: false, step: 0, wait: 0, t: 0, frames: 0, hitch: false, ema: 0, fps: [], base: null, total: 0, ok: 0 };
  VX.calib = CAL;
  const cfgFor = (n) => { const c = { ...CAL.base }; for (let i = 1; i <= n; i++) Object.assign(c, STEPS[i].set); return c; };
  // pone una configuración de prueba (sin guardarla hasta el final)
  function tryCfg(c) {
    const S = VX.Settings;
    for (const k of GFX) S.data[k] = c[k];
    S.apply(true);
    CAL.wait = 2.5; CAL.t = 0; CAL.frames = 0; CAL.hitch = false;
  }
  function finish(stepN, cap) {
    const S = VX.Settings, c = cfgFor(stepN);
    c.fpsCap = cap;
    for (const k of GFX) S.data[k] = c[k];
    S.data.autoQuality = false; S.data.calibrated = 1;
    S.save(); S.apply();
    CAL.on = false;
    const q = { alta: 'Alta', media: 'Media', baja: 'Baja' }[c.quality] + (c.resScale < 1 ? ` · ${Math.round(c.resScale * 100)} %` : '') + (c.shadows ? '' : ' · sin sombras');
    game.hud.toast(`Calidad ajustada: ${q} · ${cap ? cap + ' FPS' : 'sin límite de FPS'}. Se queda guardada; puedes cambiarla en Ajustes → Gráficos.`);
  }
  function calibrate(realDt) {
    const S = VX.Settings.data;
    if (!CAL.on) {
      if (!S.autoQuality || game.state !== 'playing' || VX.testing) return;
      // empieza: se parte de lo que haya (en el móvil, el preajuste de móvil) y se prueba a 60
      CAL.on = true; CAL.step = 0; CAL.fps = []; CAL.total = 0; CAL.ok = 0; CAL.ema = 0;
      CAL.base = {}; for (const k of GFX) CAL.base[k] = S[k];
      if (CAL.base.resScale === undefined) CAL.base.resScale = 1;
      CAL.base.fpsCap0 = S.fpsCap || 0; CAL.base.fpsCap = 60;
      tryCfg(cfgFor(0));
      game.hud.toast('Ajustando la calidad para este aparato (unos segundos)…');
      return;
    }
    if (game.state !== 'playing') return;   // en pausa o en un menú no se mide
    CAL.total += realDt;
    if (CAL.wait > 0) { CAL.wait -= realDt; return; }
    CAL.ema = CAL.ema ? CAL.ema + (Math.min(realDt, 1) - CAL.ema) * 0.05 : realDt;
    if (realDt > 0.1 && realDt > CAL.ema * 3.5) CAL.hitch = true;   // una carga, no el rendimiento normal
    CAL.t += realDt; CAL.frames++;
    if (CAL.t < 3) return;
    const fps = CAL.frames / CAL.t, hitch = CAL.hitch;
    CAL.t = 0; CAL.frames = 0; CAL.hitch = false;
    if (hitch) return;
    CAL.fps[CAL.step] = Math.max(CAL.fps[CAL.step] || 0, fps);
    if (fps >= 56) {
      // va a 60: se confirma con una segunda medida y se queda aquí
      if (++CAL.ok >= 2) finish(CAL.step, TOUCHDEV ? 60 : (CAL.base.fpsCap0 ?? 60));
      return;
    }
    CAL.ok = 0;
    if (CAL.step >= STEPS.length - 1 || CAL.total > 100) {
      // no llega a 60 ni en lo más bajo: a 30 estables, con la mejor calidad que dé al menos 34
      let best = STEPS.length - 1;
      for (let i = 0; i < CAL.fps.length; i++) if (CAL.fps[i] >= 34) { best = i; break; }
      finish(best, 30);
      return;
    }
    // cuanto más lejos de 60, más escalones de golpe
    CAL.step = Math.min(STEPS.length - 1, CAL.step + (fps < 24 ? 3 : fps < 40 ? 2 : 1));
    tryCfg(cfgFor(CAL.step));
  }
  // «Ajuste automático» marcado en Ajustes: se repite en la próxima partida
  VX.resetAutoQuality = () => { CAL.on = false; };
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
    if (realDt < 1) calibrate(realDt);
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
