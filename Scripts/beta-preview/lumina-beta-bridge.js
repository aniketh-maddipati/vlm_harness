// Beta web-preview bridge (deployed ONLY on lumina-beta.pages.dev, never bundled in the Mac app).
// Wires precomputed SigLIP 2 sample-shoot AI (/sample-ai.json), starter prompts, same-origin
// text-only planner (/api/plan), and an offline-privacy Mac app hook for visitors' own folders.
(function () {
  if (typeof window === 'undefined' || window.__luminaBetaLoaded) return;
  window.__luminaBetaLoaded = true;
  window.luminaAsk = true;
  window.luminaBeta = true;

  let aiData = null;
  let aiLoadErr = null;
  const nameToInfo = new Map();     // "DSC03100.ARW" -> { id, name, file, portrait, nopv }
  const fileToLabels = new Map();   // "DSC06176.jpg" -> string[]
  const fileToFaces = new Map();    // "DSC06176.jpg" -> number
  const embCache = new Map();       // "DSC06176.jpg" -> Float32Array(768)
  let queryIndex = new Map();       // normalized query -> queryObj
  let nonEmptyQueries = [];         // [{ phrase, n, best }]
  let startersDismissed = false;
  let macHookTimer = 0;

  const FACE_TAGS = new Set([
    'portrait', 'portraits', 'person', 'people', 'woman', 'man',
    'smiling', 'laughing', 'couple', 'friends', 'group shot', 'crowd', 'candid',
  ]);

  const QUERY_ALIASES = {
    'city skyline': ['skyline', 'cityscape', 'buildings', 'city'],
    'night street': ['street', 'alley', 'night', 'city lights', 'lamppost'],
    'portraits': ['portrait', 'person', 'people', 'woman'],
    'faces': ['portrait', 'person', 'people', 'smiling'],
    'smiles': ['smiling', 'laughing'],
    'smile': ['smiling', 'laughing'],
    'stairs': ['stairs'],
    'steps': ['stairs'],
    'clocktower': ['clock tower', 'tower'],
    'towers': ['tower', 'clock tower'],
    'streets': ['street', 'alley'],
    'alleys': ['alley', 'street'],
    'parks': ['park', 'trees'],
    'tree': ['trees', 'park'],
    'windows': ['window'],
    'cars': ['car'],
    'boat': ['boats'],
    'dogs': ['dog'],
    'cats': ['cat'],
    'lamps': ['lamppost', 'lantern'],
    'lamp': ['lamppost', 'lantern'],
    'streetlights': ['lamppost'],
    'neon': ['neon', 'neon signs', 'city lights'],
  };

  const DEFAULT_STARTERS = [
    { label: 'smiling', q: 'smiling', kind: 'visual' },
    { label: 'buildings', q: 'buildings', kind: 'visual' },
    { label: 'clock tower', q: 'clock tower', kind: 'visual' },
    { label: 'people · sharpest first', q: 'people sharpest first', kind: 'visual' },
    { label: 'stairs', q: 'stairs', kind: 'visual' },
    { label: 'park', q: 'park', kind: 'visual' },
    { label: 'by similar', q: 'by similar', kind: 'agentic' },
    { label: 'by lens', q: 'by lens', kind: 'agentic' },
    { label: 'best 1 of each row', q: 'best 1 of each row', kind: 'agentic' },
    { label: 'which shots are crispest?', q: 'which shots have the crispest detail?', kind: 'plan' },
  ];

  function basename(p) {
    const s = String(p || '');
    const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(i + 1) : s;
  }

  function isOwnFolder() {
    const sets = window.__luminaSets;
    return !!(sets && sets.real && sets.real.length > 0);
  }

  function sampleActive() {
    const sets = window.__luminaSets;
    return !!(sets && !sets.real && sets.data && sets.data.order && sets.data.order.length > 0 && aiData);
  }

  function hydrateAi(data) {
    aiData = data;
    nameToInfo.clear();
    fileToLabels.clear();
    fileToFaces.clear();
    embCache.clear();
    queryIndex = new Map();
    nonEmptyQueries = [];

    if (!data || typeof data !== 'object') return;

    // Real SigLIP 2 schema: { meta, sampleMap, images, queries, sampleEmbeddingsQ8 }
    if (data.sampleMap && typeof data.sampleMap === 'object') {
      for (const [id, info] of Object.entries(data.sampleMap)) {
        if (!info || !info.name) continue;
        const rec = { id, name: info.name, file: info.file || '', portrait: !!info.portrait, nopv: !!info.nopv };
        nameToInfo.set(info.name, rec);
        nameToInfo.set(id, rec);
      }
    }

    const labelSets = new Map();
    const addLabel = (file, lbl) => {
      if (!file || !lbl) return;
      let s = labelSets.get(file);
      if (!s) { s = new Set(); labelSets.set(file, s); }
      s.add(String(lbl).toLowerCase());
    };

    if (data.images && typeof data.images === 'object') {
      for (const [file, img] of Object.entries(data.images)) {
        if (!img || !Array.isArray(img.top)) continue;
        for (const pair of img.top) {
          if (Array.isArray(pair) && pair[0] && Number(pair[1]) >= 0.002) {
            addLabel(file, pair[0]);
          }
        }
      }
    }

    if (data.queries && typeof data.queries === 'object') {
      for (const [rawKey, qObj] of Object.entries(data.queries)) {
        const k = String(rawKey).trim().toLowerCase();
        if (!k || !qObj || typeof qObj !== 'object') continue;
        queryIndex.set(k, { key: k, data: qObj });
        const keptCount = Number(qObj.keptSampleCount || (Array.isArray(qObj.keep) ? qObj.keep.length : 0) || 0);
        const best = Number(qObj.bestSample || qObj.best || 0);
        if (keptCount > 0) {
          nonEmptyQueries.push({ phrase: k, n: keptCount, best });
          if (Array.isArray(qObj.keptFiles)) {
            for (const f of qObj.keptFiles) addLabel(f, k);
          }
        }
      }
      nonEmptyQueries.sort((a, b) => b.best - a.best || b.n - a.n);
    }

    // Also support flat photos schema if provided
    if (data.photos && typeof data.photos === 'object') {
      for (const [pth, rec] of Object.entries(data.photos)) {
        const nm = basename(pth);
        const file = rec.src ? basename(rec.src) : nm;
        if (!nameToInfo.has(nm)) nameToInfo.set(nm, { id: nm, name: nm, file, portrait: false, nopv: false });
        if (Array.isArray(rec.labels)) rec.labels.forEach(l => addLabel(file, l));
        if (typeof rec.faces === 'number') fileToFaces.set(file, rec.faces);
      }
    }

    for (const [file, set] of labelSets.entries()) {
      const arr = [...set];
      fileToLabels.set(file, arr);
      if (!fileToFaces.has(file)) {
        fileToFaces.set(file, arr.some(l => FACE_TAGS.has(l)) ? 1 : 0);
      }
    }
  }

  // Kick off same-origin load of /sample-ai.json immediately
  const aiReady = fetch('./sample-ai.json', { cache: 'no-cache' })
    .then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) throw new Error('not json');
      return r.json();
    })
    .then(d => { hydrateAi(d); scheduleOverlaySync(); return d; })
    .catch(err => { aiLoadErr = String(err); return null; });

  function decodeEmbedding(file) {
    if (!file || !aiData || !aiData.sampleEmbeddingsQ8) return null;
    if (embCache.has(file)) return embCache.get(file);
    const entry = aiData.sampleEmbeddingsQ8[file];
    if (!Array.isArray(entry) || entry.length < 2) { embCache.set(file, null); return null; }
    const scale = Number(entry[0]);
    const b64 = String(entry[1]);
    try {
      const bin = atob(b64);
      const n = bin.length;
      const vec = new Float32Array(n);
      let norm2 = 0;
      for (let i = 0; i < n; i++) {
        let b = bin.charCodeAt(i);
        if (b > 127) b -= 256;
        const v = (b / 127) * scale;
        vec[i] = v;
        norm2 += v * v;
      }
      const inv = norm2 > 0 ? 1 / Math.sqrt(norm2) : 0;
      if (inv) for (let i = 0; i < n; i++) vec[i] *= inv;
      embCache.set(file, vec);
      return vec;
    } catch (_) {
      embCache.set(file, null);
      return null;
    }
  }

  function samplePathsFromPage() {
    const sets = window.__luminaSets;
    const out = [];
    if (sets && !sets.real && sets.data && Array.isArray(sets.data.order)) {
      for (const id of sets.data.order) {
        const p = sets.data.byId[id];
        if (p && p.path && !p.nopv && !p.unread) out.push({ id, path: p.path, name: p.name || basename(p.path) });
      }
      return out;
    }
    for (const rec of nameToInfo.values()) {
      if (rec.nopv) continue;
      const pth = rec.name.startsWith('IMG_') ? 'Untitled/DCIM/100APPLE/' + rec.name : 'Untitled/DCIM/100MSDCF/' + rec.name;
      out.push({ id: rec.id, path: pth, name: rec.name });
    }
    return out;
  }

  function resolveQueryEntry(term) {
    const k = String(term || '').trim().toLowerCase().replace(/^["“”']+|["“”']+$/g, '');
    if (!k) return null;
    if (queryIndex.has(k)) return queryIndex.get(k);
    // Singular / plural check
    if (k.endsWith('s') && queryIndex.has(k.slice(0, -1))) return queryIndex.get(k.slice(0, -1));
    if (queryIndex.has(k + 's')) return queryIndex.get(k + 's');
    // Alias check
    if (QUERY_ALIASES[k]) {
      for (const alt of QUERY_ALIASES[k]) {
        const hit = queryIndex.get(alt);
        if (hit && Number(hit.data.keptSampleCount || 0) > 0) return hit;
      }
      for (const alt of QUERY_ALIASES[k]) {
        if (queryIndex.has(alt)) return queryIndex.get(alt);
      }
    }
    // Token substring fallback against non-empty queries
    const words = k.split(/\s+/).filter(w => w.length >= 3);
    for (const w of words) {
      if (queryIndex.has(w) && Number(queryIndex.get(w).data.keptSampleCount || 0) > 0) return queryIndex.get(w);
      if (w.endsWith('s') && queryIndex.has(w.slice(0, -1)) && Number(queryIndex.get(w.slice(0, -1)).data.keptSampleCount || 0) > 0) {
        return queryIndex.get(w.slice(0, -1));
      }
    }
    return null;
  }

  function scoreQueryOnSample(term, relRatio) {
    const t0 = performance.now();
    const entry = resolveQueryEntry(term);
    const items = samplePathsFromPage();
    const scores = {};
    const by = {};
    const keep = [];
    const unsure = [];
    const floor = Number(aiData?.meta?.rule?.floor ?? 0.003);
    const rel = typeof relRatio === 'number' && isFinite(relRatio) ? relRatio : Number(aiData?.meta?.rule?.rel ?? 0.1);

    if (!entry) {
      return {
        scores, cut: floor, best: 0, found: false, check: 'siglip2',
        sure: [], kept: 0, keep: [], unsure: [], by,
        nearest: nonEmptyQueries.slice(0, 3).map(x => ({ phrase: x.phrase, n: x.n })),
        rel, model: aiData?.meta?.model || 'google/siglip2-base-patch16-224',
        ms: Math.round(performance.now() - t0),
      };
    }

    const qd = entry.data;
    // Build file -> score map from topSample & keptFiles
    const fileScore = new Map();
    if (Array.isArray(qd.topSample)) {
      for (const pair of qd.topSample) {
        if (Array.isArray(pair) && pair[0]) fileScore.set(pair[0], Number(pair[1]) || 0);
      }
    }
    const keptFiles = new Set(Array.isArray(qd.keptFiles) ? qd.keptFiles : []);
    const best = Number(qd.bestSample || qd.best || 0);
    const cut = Math.max(floor, best * rel);

    for (const it of items) {
      const info = nameToInfo.get(it.name) || nameToInfo.get(it.id);
      if (!info || info.nopv || !info.file) continue;
      let sc = fileScore.has(info.file) ? fileScore.get(info.file) : (keptFiles.has(info.file) ? Math.max(cut, floor) : 0);
      // Support flat query schema scores keyed by path too
      if (!sc && qd.scores && typeof qd.scores[it.path] === 'number') sc = qd.scores[it.path];
      if (sc > 0) scores[it.path] = sc;
      if (best >= floor && sc >= cut) {
        keep.push(it.path);
        by[it.path] = 'image';
      } else if (best >= floor && sc >= cut * 0.55 && sc >= floor * 0.4) {
        unsure.push(it.path);
      }
    }

    const found = best >= floor && keep.length > 0;
    const nearest = found ? [] : nonEmptyQueries.slice(0, 3).map(x => ({ phrase: x.phrase, n: x.n }));
    return {
      scores, cut, best, found, check: 'siglip2',
      sure: keep, kept: keep.length, keep, unsure, by, nearest, rel,
      model: aiData?.meta?.model || 'google/siglip2-base-patch16-224',
      ms: Math.round(performance.now() - t0),
    };
  }

  function compactSchema(ctx) {
    const own = isOwnFolder();
    const out = {};
    if (ctx && Array.isArray(ctx.lenses) && ctx.lenses.length) out.lenses = ctx.lenses.slice(0, 10).map(String);
    if (ctx && Array.isArray(ctx.bodies) && ctx.bodies.length) out.bodies = ctx.bodies.slice(0, 6).map(String);
    if (!own && nonEmptyQueries.length) {
      out.tags = nonEmptyQueries.slice(0, 40).map(x => x.phrase);
    }
    return out;
  }

  // Validate a rewritten phrase against LuminaAsk grammar before handing back to Sets v12
  function validateRewrite(q, ctx, isContent) {
    const s = String(q || '').trim();
    if (!s) return '';
    if (isContent && /^\s*“[^”]+”/.test(s)) return s;
    const A = window.LuminaAsk;
    if (!A || typeof A.parse !== 'function') return s;
    try {
      const c = ctx || A.context([]);
      const p = A.parse(s + ' ', c);
      if (p && p.st && (!p.st.unknown || p.st.unknown.length === 0)) return s;
      // Allow chained phrases ("by similar, pick one")
      if (A.chain) {
        const ch = A.chain(s, [], c);
        if (ch && ch.Ps && ch.Ps.every(x => !x.st.unknown || x.st.unknown.length === 0)) return s;
      }
    } catch (_) {}
    return '';
  }

  // Expose window.lumina with app: false so Component.app() stays false (pure web preview mode)
  window.lumina = Object.assign(window.lumina || {}, {
    app: false,
    beta: true,
    nearLimit: 0.35,

    tags: async (rels) => {
      await aiReady;
      const out = {};
      if (!Array.isArray(rels)) return out;
      if (isOwnFolder() || !aiData) {
        for (const r of rels) out[String(r)] = null;
        return out;
      }
      for (const r of rels) {
        const key = String(r);
        const info = nameToInfo.get(basename(key));
        if (!info || info.nopv || !info.file) { out[key] = null; continue; }
        const labels = fileToLabels.get(info.file) || [];
        const faces = fileToFaces.get(info.file) || 0;
        out[key] = { labels: labels.slice(), faces, text: [] };
      }
      return out;
    },

    near: async (a, b) => {
      await aiReady;
      if (isOwnFolder() || !aiData) return null;
      const ia = nameToInfo.get(basename(a));
      const ib = nameToInfo.get(basename(b));
      if (!ia || !ib || ia.nopv || ib.nopv || !ia.file || !ib.file) return null;
      if (basename(a) === basename(b)) return 0;
      if (ia.file === ib.file) return 0.05;
      const va = decodeEmbedding(ia.file);
      const vb = decodeEmbedding(ib.file);
      if (!va || !vb || va.length !== vb.length) return null;
      let dot = 0;
      for (let i = 0; i < va.length; i++) dot += va[i] * vb[i];
      // Map SigLIP 2 cosine distance to Lumina's Vision feature-print distance scale (~0..1.2)
      return Math.max(0, Number((1 - dot).toFixed(4)));
    },

    matchIndex: async () => {
      await aiReady;
      if (isOwnFolder() || !aiData) {
        return { indexed: 0, total: 0, running: false, model: false };
      }
      const n = Number(aiData.meta?.samplePhotos || nameToInfo.size || 0);
      return {
        indexed: n,
        total: n,
        running: false,
        model: aiData.meta?.model || 'google/siglip2-base-patch16-224',
      };
    },

    match: async (q) => {
      await aiReady;
      const o = q && typeof q === 'object' ? q : {};
      const content = String(o.content || '').trim();
      if (!content) return null;
      if (isOwnFolder()) {
        showMacHook(content);
        return null;
      }
      if (!aiData) return null;
      const res = scoreQueryOnSample(content, o.rel);
      if (o.without) {
        const wo = scoreQueryOnSample(o.without, o.rel);
        const woMap = {};
        for (const p of wo.keep) woMap[p] = wo.scores[p] || wo.cut;
        res.without = woMap;
        res.without_cut = wo.cut;
      }
      return res;
    },

    askModel: async (text, ctx) => {
      const q = String(text || '').trim().slice(0, 300);
      if (!q) return null;
      const own = isOwnFolder();
      try {
        const resp = await fetch('./api/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            q,
            schema: compactSchema(ctx),
            isOwnFolder: own,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data) {
          return { q: '', cant: [], say: (data && data.say) || 'Planner temporarily unavailable.' };
        }
        if (data.macAppHook) {
          showMacHook(q, data.say);
          return {
            q: '',
            cant: [],
            say: data.say || 'Visual AI runs privately offline in the Lumina Mac app — your photos stay on your Mac.',
            note: '',
          };
        }
        const validQ = validateRewrite(data.q, ctx, Boolean(data.content));
        return {
          q: validQ,
          cant: Array.isArray(data.cant) ? data.cant : [],
          say: data.say || '',
          note: data.note || '',
          content: Boolean(data.content) && /^\s*“[^”]+”/.test(validQ),
          ms: data.ms,
          model: data.model || data.source,
        };
      } catch (_) {
        return null;
      }
    },
  });

  // Expose helper for probes and UI interactions
  window.luminaBetaApi = {
    isOwnFolder,
    sampleActive,
    ready: () => aiReady,
    getMeta: () => (aiData ? aiData.meta || { source: aiData.source } : null),
    getLoadError: () => aiLoadErr,
    runPrompt: (q) => runStarterPrompt(q),
    showMacHook: (q, msg) => showMacHook(q, msg),
  };

  function runStarterPrompt(phrase) {
    const sets = window.__luminaSets;
    if (!sets || typeof sets.askOpen !== 'function') return false;
    sets.askOpen();
    setTimeout(() => {
      if (sets._dead) return;
      sets.askType(phrase);
      setTimeout(() => {
        if (!sets._dead) sets.askGo();
      }, 60);
    }, 30);
    return true;
  }

  // ——— Preview-only UI: clickable starter prompts & Mac app offline-privacy hook ———
  function ensureStyles() {
    if (document.getElementById('lumina-beta-style')) return;
    const st = document.createElement('style');
    st.id = 'lumina-beta-style';
    st.textContent = `
      [data-lumina="beta-starters"]{position:fixed;left:50%;transform:translateX(-50%);z-index:2147483640;display:flex;align-items:center;gap:6px;max-width:min(940px,calc(100vw - 40px));padding:6px 10px;border-radius:16px;background:rgba(30,29,27,0.88);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);box-shadow:0 0 0 1px rgba(239,236,230,0.14),0 6px 20px rgba(0,0,0,0.38);font:12px/1.2 -apple-system,BlinkMacSystemFont,'SF Pro Text',system-ui,sans-serif;color:#B8B3AB;overflow-x:auto;scrollbar-width:none;white-space:nowrap}
      [data-lumina="beta-starters"]::-webkit-scrollbar{display:none}
      [data-lumina="beta-starters"] button{flex:none;border:0;margin:0;padding:5px 11px;border-radius:12px;background:rgba(239,236,230,0.08);color:#EFECE6;font:inherit;cursor:pointer;transition:background 120ms ease-out,color 120ms ease-out}
      [data-lumina="beta-starters"] button:hover{background:rgba(255,210,122,0.18);color:#FFD27A}
      [data-lumina="beta-starters"] [data-beta-close]{background:transparent;color:#9A958D;padding:4px 7px;font-size:14px}
      [data-lumina="beta-starters"] [data-beta-close]:hover{background:rgba(239,236,230,0.1);color:#EFECE6}
      [data-lumina="beta-mac-hook"]{position:fixed;left:50%;transform:translateX(-50%);bottom:132px;z-index:2147483644;display:flex;align-items:center;gap:12px;max-width:min(760px,calc(100vw - 32px));padding:10px 14px 10px 16px;border-radius:14px;background:rgba(34,33,30,0.96);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);box-shadow:0 0 0 1px rgba(255,210,122,0.38),0 12px 32px rgba(0,0,0,0.5);font:13px/1.35 -apple-system,BlinkMacSystemFont,'SF Pro Text',system-ui,sans-serif;color:#EFECE6}
      [data-lumina="beta-mac-hook"] strong{color:#FFD27A;font-weight:600}
      [data-lumina="beta-mac-hook"] button{flex:none;border:0;margin:0;padding:6px 12px;border-radius:9px;font:12px/1.2 inherit;cursor:pointer}
      [data-lumina="beta-mac-hook"] [data-mac-dismiss]{background:transparent;color:#9A958D;padding:4px 8px;font-size:15px}
      [data-lumina="beta-mac-hook"] [data-mac-dismiss]:hover{color:#EFECE6;background:rgba(239,236,230,0.1)}
    `;
    document.head.appendChild(st);
  }

  function showMacHook(query, customMessage) {
    ensureStyles();
    let el = document.querySelector('[data-lumina="beta-mac-hook"]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-lumina', 'beta-mac-hook');
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    const msg = customMessage || 'Visual AI runs privately offline in the Lumina Mac app — your photos never leave your browser.';
    el.innerHTML = '';
    const text = document.createElement('span');
    text.style.flex = '1';
    const b = document.createElement('strong');
    b.textContent = 'Photos stay 100% local · ';
    text.appendChild(b);
    text.appendChild(document.createTextNode(msg));
    el.appendChild(text);

    const badge = document.createElement('span');
    badge.style.cssText = 'flex:none;padding:5px 10px;border-radius:9px;background:rgba(255,210,122,0.16);color:#FFD27A;font-size:12px;font-weight:600;white-space:nowrap';
    badge.textContent = 'Lumina for Mac · Offline AI';
    el.appendChild(badge);

    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('data-mac-dismiss', '1');
    close.setAttribute('aria-label', 'Dismiss notice');
    close.textContent = '×';
    close.onclick = () => el.remove();
    el.appendChild(close);

    clearTimeout(macHookTimer);
    macHookTimer = setTimeout(() => { if (el.isConnected) el.remove(); }, 12000);
  }

  function syncStarters() {
    const rest = document.querySelector('[data-lumina="ask-rest"]');
    const card = document.querySelector('[data-lumina="ask-card"]');
    const existing = document.querySelector('[data-lumina="beta-starters"]');
    const show = !startersDismissed && !!rest && !card && sampleActive();
    if (!show) {
      if (existing) existing.remove();
      return;
    }
    ensureStyles();
    const r = rest.getBoundingClientRect();
    let bar = existing;
    if (!bar) {
      bar = document.createElement('div');
      bar.setAttribute('data-lumina', 'beta-starters');
      bar.setAttribute('aria-label', 'Try asking on the sample shoot');
      const lbl = document.createElement('span');
      lbl.textContent = 'Try:';
      lbl.style.cssText = 'flex:none;font-weight:600;color:#FFD27A;padding:0 2px';
      bar.appendChild(lbl);
      const list = Array.isArray(aiData?.starters) && aiData.starters.length ? aiData.starters : DEFAULT_STARTERS;
      for (const item of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-starter-q', item.q);
        btn.setAttribute('data-starter-kind', item.kind || 'visual');
        btn.textContent = item.label;
        btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); runStarterPrompt(item.q); };
        bar.appendChild(btn);
      }
      const x = document.createElement('button');
      x.type = 'button';
      x.setAttribute('data-beta-close', '1');
      x.setAttribute('aria-label', 'Hide starter prompts');
      x.textContent = '×';
      x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); startersDismissed = true; bar.remove(); };
      bar.appendChild(x);
      document.body.appendChild(bar);
    }
    // Position cleanly just above the resting Ask bar
    const bottomPx = Math.max(120, Math.round(window.innerHeight - r.top + 8));
    bar.style.bottom = bottomPx + 'px';
  }

  let syncPending = false;
  function scheduleOverlaySync() {
    if (syncPending) return;
    syncPending = true;
    requestAnimationFrame(() => { syncPending = false; syncStarters(); });
  }

  // Also detect built-in visual Vision words ("people", "sky", "eyes shut") typed on a visitor's own folder
  function watchOwnFolderVisualAsk() {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !isOwnFolder()) return;
      const t = e.target;
      if (!t || t.getAttribute('data-lumina') !== 'ask') return;
      const val = String(t.value || '').trim();
      if (!val) return;
      if (/\b(people|person|faces?|portraits?|sky|skies|blue\s+sky|warm\s+sky|grey\s+sky|eyes?\s+shut|smiling|boats?|cars?|dogs?|cats?|buildings?|clock\s+tower|sunset|neon|trees|food|coffee)\b/i.test(val)) {
        setTimeout(() => {
          if (isOwnFolder()) showMacHook(val);
        }, 120);
      }
    }, true);
  }

  function startObserver() {
    if (!document.body) return;
    const obs = new MutationObserver(scheduleOverlaySync);
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', scheduleOverlaySync);
    watchOwnFolderVisualAsk();
    scheduleOverlaySync();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
})();
