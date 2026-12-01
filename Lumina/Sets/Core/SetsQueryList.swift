#if DEBUG
import Foundation

/// A developer's list of what `lumina.query` answers (Debug builds only; View ▸ Signals List).
/// Not product UI: the ask line is the page's and will show answers its own way. This is the
/// quickest way to see, in the running dev app, what the signals say about the shoot that is
/// open: a panel over the page's right edge with a few questions and the rows each one gives.
/// It draws nothing until it is asked for, takes no keys, and reads only `lumina.query` and the
/// thumbnails the page already holds.
enum SetsQueryList {
    static let script = #"""
    (() => {
      if (window.luminaQueryList || /Lumina Skim /.test(decodeURIComponent(location.pathname))) return;
      const QUESTIONS = [
        ['sharpest subjects', { where: [{ key: 'focus', is: 'on' }], rank: '-sharp', limit: 60 }],
        ['focus behind', { where: [{ key: 'focus', is: 'behind' }], rank: 'peak', limit: 60 }],
        ['highlights lost', { of: 'frame', where: [{ key: 'highlights', is: ['rebuild', 'gone'] }], rank: '-high', limit: 60 }],
        ['highlights there', { of: 'frame', where: [{ key: 'highlights', is: 'there' }], rank: '-high', limit: 60 }],
        ['sky not blue', { of: 'sky', where: [{ key: 'sky', is: ['grey', 'white'] }], rank: '-area', limit: 60 }],
        ['sky blue', { of: 'sky', where: [{ key: 'sky', is: 'blue' }], rank: '-blue', limit: 60 }],
        ['warmest', { of: 'frame', rank: '-warmth', limit: 60 }],
        ['coolest', { of: 'frame', rank: 'warmth', limit: 60 }],
        ['darkest', { of: 'frame', rank: 'exposure', limit: 60 }]
      ];
      const C = { bg: '#161514', line: 'rgba(239,236,230,0.12)', fg: '#EFECE6', dim: '#9A958D', gold: '#FFD27A', red: '#FF8A7A', green: '#8FD694' };
      const WORD = { behind: C.red, gone: C.red, rebuild: C.gold, white: C.red, grey: C.gold, on: C.green, there: C.green, blue: C.green, warm: C.gold, dark: C.dim, none: C.dim };
      let panel = null, list = null, status = null, at = 0, timer = 0, run = 0;
      const el = (tag, css, text) => { const n = document.createElement(tag); if (css) n.style.cssText = css; if (text != null) n.textContent = text; return n; };
      const photos = () => { const m = new Map(); try { for (const p of (window.__lumina.logic().real || [])) if (p.path) m.set(p.path, p); } catch (_) {} return m; };
      const ask = () => {
        clearTimeout(timer); const mine = ++run, q = QUESTIONS[at][1];
        if (!window.lumina || typeof lumina.query !== 'function') { status.textContent = 'lumina.query is not here (not a Debug build?)'; return; }
        const t0 = performance.now();
        Promise.resolve(lumina.query(q)).then(a => {
          if (mine !== run || !panel) return;
          list.textContent = '';
          if (!a) { status.textContent = 'no answer: open a shoot first'; return; }
          status.textContent = 'measured ' + a.measured + ' of ' + a.total + ' · ' + a.passed + ' pass · ' + a.failed + ' fail · ' + a.without + ' without · ' + a.unknown + " can't tell · " + Math.round(performance.now() - t0) + ' ms';
          const P = photos();
          a.rows.forEach((r, n) => {
            const p = P.get(r.path), row = el('div', 'display:flex;gap:10px;padding:6px 12px;border-bottom:1px solid ' + C.line + ';align-items:center');
            const im = el('div', 'flex:none;width:96px;height:64px;background:#0d0d0c center/contain no-repeat');
            if (p && p.src) im.style.backgroundImage = 'url("' + p.src + '")';
            const txt = el('div', 'min-width:0;flex:1;display:flex;flex-direction:column;gap:3px');
            const head = el('div', 'display:flex;gap:8px;white-space:nowrap;overflow:hidden');
            head.appendChild(el('span', 'color:' + C.dim, String(n + 1)));
            head.appendChild(el('span', 'font-weight:600', String(r.path).split('/').pop()));
            head.appendChild(el('span', 'color:' + C.dim, r.of));
            const words = el('div', 'display:flex;gap:10px;white-space:nowrap');
            [['focus', r.focus], ['highlights', r.highlights], ['sky', r.sky]].forEach(([k, v]) => { if (v && v !== 'none') { const s = el('span', 'color:' + (WORD[v] || C.fg), k + ' ' + v); words.appendChild(s); } });
            const nums = el('div', 'color:' + C.dim + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis', Object.keys(r.values).sort().map(k => k + ' ' + (+r.values[k]).toFixed(2)).join('  '));
            txt.appendChild(head); if (words.childNodes.length) txt.appendChild(words); txt.appendChild(nums);
            row.appendChild(im); row.appendChild(txt); list.appendChild(row);
          });
          if (!a.rows.length) list.appendChild(el('div', 'padding:16px 12px;color:' + C.dim, a.measured < a.total ? 'measuring…' : 'no photo passes'));
          if (a.measured < a.total) timer = setTimeout(ask, 1500);
        }, () => { if (mine === run && panel) status.textContent = 'the question failed'; });
      };
      const open = () => {
        panel = el('div', 'position:fixed;top:0;right:0;bottom:0;width:440px;z-index:2147483000;display:flex;flex-direction:column;background:' + C.bg + ';color:' + C.fg + ';box-shadow:-1px 0 0 ' + C.line + ";font:12px/1.35 -apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;font-variant-numeric:tabular-nums");
        panel.setAttribute('data-lumina-debug', 'query-list');
        const top = el('div', 'flex:none;padding:10px 12px 8px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid ' + C.line);
        top.appendChild(el('div', 'color:' + C.gold + ';font-weight:700', 'Signals list · debug'));
        const picks = el('div', 'display:flex;flex-wrap:wrap;gap:6px');
        const paint = () => [...picks.children].forEach((b, i) => { b.style.background = i === at ? C.gold : 'transparent'; b.style.color = i === at ? '#161514' : C.fg; });
        QUESTIONS.forEach(([name], i) => {
          const b = el('span', 'padding:3px 8px;border-radius:4px;box-shadow:0 0 0 1px ' + C.line + ';cursor:default;user-select:none', name);
          b.setAttribute('data-question', name);
          b.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); at = i; paint(); ask(); });
          picks.appendChild(b);
        });
        top.appendChild(picks);
        status = el('div', 'color:' + C.dim + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis', '');
        top.appendChild(status);
        list = el('div', 'flex:1;min-height:0;overflow-y:auto');
        panel.appendChild(top); panel.appendChild(list);
        ['mousedown', 'click', 'dblclick', 'wheel', 'contextmenu'].forEach(t => panel.addEventListener(t, e => e.stopPropagation()));
        document.body.appendChild(panel); paint(); ask();
      };
      const close = () => { clearTimeout(timer); run++; if (panel) panel.remove(); panel = list = status = null; };
      window.luminaQueryList = {
        toggle: () => { panel ? close() : open(); return !!panel; },
        show: name => { const i = QUESTIONS.findIndex(q => q[0] === name); if (i < 0) return false; at = i; if (panel) close(); open(); return true; },
        questions: () => QUESTIONS.map(q => q[0])
      };
    })();
    """#
}
#endif
