// Живое небо Гусева для ФлаерГусева: сезон, реальная погода (Open-Meteo), снег на витринах.
(() => {
  'use strict';

  const GUSEV = { lat: 54.71, lon: 21.03 };
  const CACHE_KEY = 'gusev-wx-v2';
  const DEPTH_KEY = 'gusev-snow-depth';
  const CACHE_MS = 10 * 60 * 1000;
  const MELT_PER_DEG = 0.00002; // доля шапки за мс на 1°C
  const SNOW_PER_MS = 0.000028; // нарастание шапки за мс во время снега на морозе
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const hero = document.querySelector('.hero');
  const canvas = document.getElementById('sky');
  const badge = document.getElementById('wxBadge');
  const cards = document.querySelectorAll('.glass-card');
  if (!hero || !canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const storage = {
    get(key) {
      try { return window.localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
      try { window.localStorage.setItem(key, value); } catch { /* приватный режим */ }
    }
  };

  let W = 0, H = 0, dpr = 1, raf = 0, prev = 0;
  let parts = [];
  let depth = parseFloat(storage.get(DEPTH_KEY) || '0');
  if (!Number.isFinite(depth)) depth = 0;
  depth = Math.max(0, Math.min(1, depth));
  let lastSave = 0;
  let state = { effect: 'cloud', temp: 0, wind: 0, code: 3, season: 'winter' };

  function seasonOf(date, temp) {
    const m = date.getMonth(); // 0..11
    let season;
    if (m === 11 || m <= 1) season = 'winter';       // декабрь–февраль
    else if (m <= 4) season = 'spring';              // март–май
    else if (m <= 7) season = 'summer';              // июнь–август
    else season = 'autumn';                          // сентябрь–ноябрь
    // Фактическая температура корректирует межсезонье.
    if (temp <= 0 && (season === 'spring' || season === 'autumn')) season = 'winter';
    if (temp >= 20 && season === 'spring') season = 'summer';
    return season;
  }

  function effectOf(code) {
    if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
    if ([95, 96, 99].includes(code)) return 'storm';
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'rain';
    if ([45, 48].includes(code)) return 'fog';
    if ([2, 3].includes(code)) return 'cloud';
    return 'clear';
  }

  const LABEL = { snow: 'снег', rain: 'дождь', storm: 'гроза', fog: 'туман', cloud: 'облачно', clear: 'ясно' };
  const ICON = { snow: '❄', rain: '🌧', storm: '⛈', fog: '🌫', cloud: '☁', clear: '☀' };

  function resize() {
    const r = hero.getBoundingClientRect();
    dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    W = Math.max(1, Math.floor(r.width));
    H = Math.max(1, Math.floor(r.height));
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeParticle() {
    if (state.effect === 'snow') {
      return {
        kind: 'snow',
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.8,
        s: 0.35 + Math.random() * 0.9,
        p: Math.random() * Math.PI * 2
      };
    }
    if (state.effect === 'rain' || state.effect === 'storm') {
      return {
        kind: 'rain',
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.9,
        s: 5 + Math.random() * 7,
        p: 0,
        l: 7 + Math.random() * 10
      };
    }
    if (state.season === 'autumn' && (state.effect === 'clear' || state.effect === 'cloud')) {
      return {
        kind: 'leaf',
        x: Math.random() * W,
        y: Math.random() * H,
        r: 2 + Math.random() * 2.5,
        s: 0.35 + Math.random() * 0.6,
        p: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        hue: 25 + Math.random() * 30
      };
    }
    return null;
  }

  function seed() {
    let count = 0;
    if (!reduced) {
      if (state.effect === 'snow') count = 140;
      else if (state.effect === 'rain' || state.effect === 'storm') count = 170;
      else if (state.season === 'autumn' && (state.effect === 'clear' || state.effect === 'cloud')) count = 28;
    }
    parts = Array.from({ length: count }, makeParticle).filter(Boolean);
  }

  function readCache(allowStale) {
    try {
      const raw = storage.get(CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data.temperature_2m !== 'number' || typeof data.weather_code !== 'number') return null;
      if (!allowStale && (!data.t || Date.now() - data.t > CACHE_MS)) return null;
      return data;
    } catch { return null; }
  }

  function writeCache(data) {
    storage.set(CACHE_KEY, JSON.stringify(data));
  }

  function apply(w, when) {
    const temp = Number(w.temperature_2m);
    const code = Number(w.weather_code);
    state = {
      effect: effectOf(code),
      temp: Number.isFinite(temp) ? temp : 0,
      wind: Number.isFinite(Number(w.wind_speed_10m)) ? Number(w.wind_speed_10m) : 0,
      code: Number.isFinite(code) ? code : 0,
      season: seasonOf(when || new Date(), Number.isFinite(temp) ? temp : 0)
    };

    document.documentElement.dataset.season = state.season;
    document.documentElement.dataset.gusevWeather = state.effect;
    hero.classList.add('wx-season');

    if (badge) {
      const ico = badge.querySelector('.wx-ico');
      const text = badge.querySelector('.wx-text');
      const tempEl = badge.querySelector('.wx-temp');
      if (ico) ico.textContent = ICON[state.effect] || '☀';
      if (text) text.textContent = LABEL[state.effect] || 'ясно';
      if (tempEl) {
        const t = Math.round(state.temp);
        tempEl.textContent = (t > 0 ? '+' : (t < 0 ? '−' : '')) + Math.abs(t) + '°C';
      }
      badge.classList.toggle('wx-frozen', state.temp < 0);
    }

    seed();
  }

  async function loadReal() {
    const cached = readCache(false);
    if (cached) { apply(cached); return; }

    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${GUSEV.lat}&longitude=${GUSEV.lon}`
      + '&current=temperature_2m,precipitation,weather_code,wind_speed_10m'
      + '&timezone=Europe%2FKaliningrad&models=ecmwf_ifs025';
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('weather http ' + res.status);
    const json = await res.json();
    const current = json && json.current;
    if (!current || typeof current.temperature_2m !== 'number' || typeof current.weather_code !== 'number') {
      throw new Error('weather malformed');
    }
    const w = { ...current, t: Date.now() };
    writeCache(w);
    apply(w);
  }

  function drawLeaf(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = `hsla(${p.hue}, 70%, 55%, 0.75)`;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.r * 1.5, p.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function frame(ts) {
    if (document.hidden) { raf = 0; return; }
    const dt = Math.min(100, ts - (prev || ts));
    prev = ts;
    ctx.clearRect(0, 0, W, H);

    const frost = state.temp < 0;
    let melting = false;

    if (frost) {
      // На морозе шапки не тают, капель нет; если идёт снег — шапки растут.
      if (state.effect === 'snow') depth = Math.min(1, depth + dt * SNOW_PER_MS);
    } else {
      // При >= 0°C шапки тают со скоростью, пропорциональной температуре.
      const rate = MELT_PER_DEG * Math.max(0.25, state.temp);
      if (depth > 0) depth = Math.max(0, depth - dt * rate);
      melting = depth > 0.04;
    }

    if (ts - lastSave > 4000) {
      storage.set(DEPTH_KEY, String(depth));
      lastSave = ts;
    }

    cards.forEach(c => {
      c.style.setProperty('--snow', depth.toFixed(3));
      c.classList.toggle('melting', melting);
    });

    for (const p of parts) {
      if (p.kind === 'snow') {
        p.y += p.s; p.p += 0.02; p.x += Math.sin(p.p) * 0.45 + state.wind * 0.015;
        if (p.y > H + 6) { p.y = -6; p.x = Math.random() * W; }
        if (p.x > W + 10) p.x = -10;
        if (p.x < -10) p.x = W + 10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fill();
      } else if (p.kind === 'rain') {
        p.y += p.s; p.x += state.wind * 0.05;
        if (p.y > H + 12) { p.y = -12; p.x = Math.random() * W; }
        ctx.strokeStyle = state.effect === 'storm' ? 'rgba(190,215,255,0.58)' : 'rgba(175,205,255,0.48)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 1.2, p.y - p.l);
        ctx.stroke();
      } else if (p.kind === 'leaf') {
        p.y += p.s; p.p += 0.01; p.x += Math.sin(p.p) * 0.8 + state.wind * 0.02; p.rot += 0.01;
        if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; }
        drawLeaf(p);
      }
    }

    if (state.effect === 'storm' && !reduced && Math.random() < 0.003) {
      ctx.fillStyle = 'rgba(235,240,255,0.12)';
      ctx.fillRect(0, 0, W, H);
    }

    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (!raf && !document.hidden) raf = window.requestAnimationFrame(frame);
  }
  function stop() {
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  function modeToCode(mode) {
    const map = { clear: 0, cloud: 3, fog: 45, rain: 61, snow: 71, storm: 95 };
    return Object.prototype.hasOwnProperty.call(map, mode) ? map[mode] : null;
  }

  window.gusevSky = {
    apply,
    seasonOf,
    getState() { return { ...state, depth }; },
    getDepth() { return depth; },
    setDepth(v) { depth = Math.max(0, Math.min(1, Number(v) || 0)); }
  };

  async function init() {
    resize();
    window.addEventListener('resize', resize, { passive: true });
    if (window.ResizeObserver) {
      let roRaf = 0;
      const ro = new ResizeObserver(() => {
        if (roRaf) return;
        roRaf = window.requestAnimationFrame(() => { roRaf = 0; resize(); });
      });
      ro.observe(hero);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else { prev = 0; start(); }
    });

    const params = new URLSearchParams(location.search);
    const forced = (params.get('wx') || '').toLowerCase();
    const forcedCode = modeToCode(forced);
    let forcedActive = false;

    if (forcedCode != null) {
      forcedActive = true;
      const demoTemp = { snow: -2, storm: 3, rain: 4, fog: 1, cloud: 2, clear: 6 }[forced] ?? 2;
      apply({ weather_code: forcedCode, temperature_2m: demoTemp, wind_speed_10m: forced === 'snow' ? 10 : 14 });
      if (forced === 'snow') depth = Math.max(depth, 0.45);
    } else {
      try {
        await loadReal();
      } catch {
        const stale = readCache(true);
        if (stale) apply(stale);
        else apply({ weather_code: 3, temperature_2m: 2, wind_speed_10m: 8 });
      }
    }

    start();
    window.setInterval(async () => {
      if (forcedActive) return;
      try { await loadReal(); } catch { /* оставляем прошлые данные */ }
    }, CACHE_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
