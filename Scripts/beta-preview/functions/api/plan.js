// Cloudflare Pages Function: POST /api/plan (deployed ONLY on lumina-beta.pages.dev).
// Text-only ask-line planner: accepts ONLY short prompt text + filter/tag schema (never photos).
// Runs fast deterministic rules + Cloudflare Workers AI (@cf/meta/llama-3.2-3b-instruct) with fallback.

const MAX_BODY_BYTES = 8192;
const MAX_PROMPT_CHARS = 300;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;
const AI_MODEL = '@cf/meta/llama-3.2-3b-instruct';
const AI_TIMEOUT_MS = 4000;

// In-isolate sliding-window rate limiter per client IP
const buckets = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  let list = buckets.get(ip);
  if (!list) { list = []; buckets.set(ip, list); }
  while (list.length && list[0] <= cutoff) list.shift();
  if (list.length >= RATE_LIMIT) {
    const retryAfter = Math.max(1, Math.ceil((list[0] + RATE_WINDOW_MS - now) / 1000));
    return { ok: false, remaining: 0, retryAfter };
  }
  list.push(now);
  // Prevent unbounded growth across long-lived isolates
  if (buckets.size > 4000) {
    for (const [k, v] of buckets) {
      if (!v.length || v[v.length - 1] <= cutoff) buckets.delete(k);
    }
  }
  return { ok: true, remaining: Math.max(0, RATE_LIMIT - list.length), retryAfter: 0 };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders,
    },
  });
}

// Reject any field that looks like photo bytes, data URLs, or file uploads
const FORBIDDEN_KEYS = new Set([
  'image', 'images', 'photo', 'photos', 'file', 'files', 'pixels',
  'base64', 'dataurl', 'data_url', 'blob', 'buffer', 'bytes', 'thumbnail',
]);

function hasForbiddenPayload(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) return true;
    if (typeof v === 'string' && /^data:image\//i.test(v)) return true;
  }
  return false;
}

// Visual scene/object words that require inspecting image pixels (cannot run locally on own folder in browser)
const VISUAL_RE = /\b(boats?|sailboats?|ships?|harbors?|harbours?|cars?|automobiles?|trucks?|bikes?|motorcycles?|bicycles?|people|person|persons|faces?|portraits?|smiling|smiles?|eyes?\s+shut|eyes?\s+closed|blinks?|blinking|dogs?|cats?|animals?|birds?|flowers?|trees?|forest|mountains?|beaches?|ocean|sea|water|rivers?|lakes?|bridges?|towers?|clock\s+towers?|buildings?|skyline|cityscape|city|streets?|alleys?|neon|signs?|storefronts?|shops?|crowds?|food|coffee|cafe|bakery|sunset|sunrise|golden\s+hour|blue\s+sky|grey\s+sky|gray\s+sky|white\s+sky|warm\s+sky|skies|sky|clouds?|rain|snow|silhouettes?|lanterns?|streetlights?|lampposts?|indoor|indoors|outdoor|outdoors|red|blue|green|yellow|orange|purple|pink|golden|silhouette)\b/i;

// Pure metadata/EXIF/local grammar words that DO work 100% locally on a visitor's own folder
const METADATA_ONLY_RE = /^\s*(?:show|find|only|just|keep|drop|unkeep|un-keep|reject|group|split|sort|order|rank|make|give|hide|exclude|skip|by|not|no|without|and|or|then|from|of|in|on|the|a|an|me|my|all|everything|reset|clear|start\s+over|day\s*\d+|morning|midday|noon|afternoon|evening|night|kept|keepers|picks|unkept|undecided|sharp|sharpest|soft|blurry|blurred|best\s*\d*|top\s*\d*|newest|oldest|first|last|vertical|verticals|horizontal|horizontals|tall|wide|dark|bright|brighter|lighter|darker|warmer|cooler|colder|punchier|flatter|more\s+contrast|less\s+contrast|lens|camera|body|source|card|similar|alike|one\s+row|nothing|each\s+row|this\s+row|this\s+stack|selected|raw|raws|jpeg|jpegs|jpg|phone|iphone|ilce[-\w]*|a7\w*|\d+\s*mm|between\s+\d{1,2}(?::\d{2})?\s+and\s+\d{1,2}(?::\d{2})?|after\s+\d{1,2}(?::\d{2})?|before\s+\d{1,2}(?::\d{2})?|\s|[,;.?!])+\s*$/i;

function isVisualOnlyQuery(q) {
  if (!VISUAL_RE.test(q)) return false;
  // "portrait orientation" / "landscape orientation" / "vertical" are aspect ratio metadata, not visual AI
  if (/^\s*(?:show|find|only|just|keep)?\s*(?:vertical|horizontal|portrait\s+orientation|landscape\s+orientation|tall|wide)\b/i.test(q) && !/\b(people|person|face|smile|eyes|boat|car|sky|sunset|night\s+street|neon|tower|city|food|coffee|dog|cat)\b/i.test(q)) {
    return false;
  }
  return true;
}

// Fast deterministic natural-language -> Lumina Ask grammar rewriter + structured ops
function deterministicPlan(rawQ, schema, isOwnFolder) {
  const q = rawQ.trim();
  const low = q.toLowerCase();

  // Check own-folder visual AI queries first (zero photo uploads — Mac app hook)
  if (isOwnFolder && isVisualOnlyQuery(q) && !METADATA_ONLY_RE.test(q)) {
    return {
      ok: true,
      q: '',
      ops: [],
      cant: [],
      say: 'Visual AI runs privately offline in the Lumina Mac app — your photos stay on your Mac.',
      note: 'Open the sample shoot to try visual AI in your browser, or use the Mac app for your own folders.',
      content: false,
      visual: true,
      macAppHook: true,
      source: 'deterministic',
    };
  }

  // Reject impossible/unsupported actions politely
  if (/\b(print|email|upload|share\s+to\s+instagram|post\s+to|delete\s+from\s+disk|erase\s+card)\b/i.test(low)) {
    const m = low.match(/\b(print|email|upload|share|post|delete|erase)\b/i);
    return {
      ok: true,
      q: '',
      ops: [],
      cant: [m ? m[1] : 'that action'],
      say: `Lumina can't ${m ? m[1] : 'do that'} from the ask line.`,
      note: '',
      content: false,
      visual: false,
      macAppHook: false,
      source: 'deterministic',
    };
  }

  // Known deterministic natural-language rewrites that map directly to LuminaAsk grammar
  const rules = [
    [/\b(?:give|make)\b.*\bevening\b.*\b(?:more\s+light|brighter|lighter|lift)\b/i, 'evening brighter', [{ op: 'look', scope: 'evening', key: 'ev', dir: 1 }]],
    [/\b(?:give|make)\b.*\bdark(?:er)?\b.*\b(?:more\s+light|brighter|lighter|lift)\b/i, 'dark brighter', [{ op: 'look', scope: 'dark', key: 'ev', dir: 1 }]],
    [/\b(?:give|make)\b.*\b(?:kept|picks?|keepers?)\b.*\bwarmer\b/i, 'kept warmer', [{ op: 'look', scope: 'kept', key: 'temp', dir: 1 }]],
    [/\b(?:give|make)\b.*\b(?:kept|picks?|keepers?)\b.*\b(?:cooler|colder)\b/i, 'kept cooler', [{ op: 'look', scope: 'kept', key: 'temp', dir: -1 }]],
    [/\b(?:latest|most\s+recent|reverse\s+order|newest)\b.*\b(?:first|top)\b/i, 'newest first', [{ op: 'order', by: 'time', dir: 'desc' }]],
    [/\b(?:hide|exclude|remove|skip|drop)\b.*\b(?:blurry|blurred|soft|out\s+of\s+focus)\b/i, 'not soft', [{ op: 'view', filter: 'not soft' }]],
    [/\b(?:group|split|organize|sort)\b.*\b(?:lens|focal\s+length)\b.*\b(?:sharpest|best)\b/i, 'by lens sharpest first', [{ op: 'group', by: 'lens' }, { op: 'order', by: 'sharp', dir: 'desc' }]],
    [/\b(?:group|split|organize)\b.*\b(?:lens|focal\s+length)\b/i, 'by lens', [{ op: 'group', by: 'lens' }]],
    [/\b(?:group|split|organize)\b.*\b(?:camera|body|cameras|bodies)\b/i, 'by camera', [{ op: 'group', by: 'body' }]],
    [/\b(?:group|split|organize)\b.*\b(?:day|date|days)\b/i, 'by day', [{ op: 'group', by: 'day' }]],
    [/\b(?:group|bunch|stack)\b.*\b(?:similar|alike|near[- ]identical|duplicates?)\b.*\b(?:pick\s+one|take\s+one)\b/i, 'by similar, pick one', [{ op: 'group', by: 'similar' }, { op: 'mode', value: 'pickOne' }]],
    [/\b(?:group|bunch|stack)\b.*\b(?:similar|alike|near[- ]identical)\b/i, 'by similar', [{ op: 'group', by: 'similar' }]],
    [/\b(?:sharpest|best)\b.*\b(?:each|every)\s+row\b/i, 'best 1 of each row', [{ op: 'view', each: 'row', best: 1 }]],
    [/\b(?:best|top|sharpest)\s+(\d+)\b.*\bday\s*(\d+)\b/i, (m) => `day ${m[2]} best ${m[1]}`, (m) => [{ op: 'view', scope: `day ${m[2]}`, best: Number(m[1]) }]],
    [/\bday\s*(\d+)\b.*\b(?:best|top|sharpest)\s+(\d+)\b/i, (m) => `day ${m[1]} best ${m[2]}`, (m) => [{ op: 'view', scope: `day ${m[1]}`, best: Number(m[2]) }]],
    [/\b(?:unpicked|undecided|haven'?t\s+(?:kept|picked)|not\s+(?:kept|picked))\b.*\b(?:sharpest|crispest)\b/i, 'unkept sharpest first', [{ op: 'view', filter: 'unkept' }, { op: 'order', by: 'sharp', dir: 'desc' }]],
    [/\b(?:sharpest|crispest)\b.*\b(?:unpicked|undecided|haven'?t\s+(?:kept|picked)|not\s+(?:kept|picked))\b/i, 'unkept sharpest first', [{ op: 'view', filter: 'unkept' }, { op: 'order', by: 'sharp', dir: 'desc' }]],
    [/\b(?:vertical|tall)\b.*\b(?:sharpest|best)\b/i, 'vertical sharpest first', [{ op: 'view', filter: 'vertical' }, { op: 'order', by: 'sharp', dir: 'desc' }]],
    [/\b(?:which|what)\b.*\b(?:crispest|sharpest)\b/i, 'sharpest first', [{ op: 'order', by: 'sharp', dir: 'desc' }]],
    [/\b(?:show\s+all|everything|reset|start\s+over|clear\s+filter)\b/i, 'show all', [{ op: 'reset' }]],
  ];

  for (const [re, outQ, outOps] of rules) {
    const m = re.exec(q);
    if (m) {
      const rq = typeof outQ === 'function' ? outQ(m) : outQ;
      const rops = typeof outOps === 'function' ? outOps(m) : outOps;
      return {
        ok: true,
        q: rq,
        ops: rops,
        cant: [],
        say: '',
        note: '',
        content: false,
        visual: false,
        macAppHook: false,
        source: 'deterministic',
      };
    }
  }

  // On sample shoot: match available tags/queries from schema directly if mentioned in natural language
  const availableTags = Array.isArray(schema?.tags) ? schema.tags.map(String).slice(0, 80) : [];
  if (!isOwnFolder && availableTags.length) {
    const matchedTag = availableTags
      .filter(t => t.length >= 3)
      .sort((a, b) => b.length - a.length)
      .find(t => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q));
    if (matchedTag) {
      const mods = [];
      if (/\b(sharpest|crispest|best)\b/i.test(low)) mods.push('sharpest first');
      else if (/\b(newest|latest)\b/i.test(low)) mods.push('newest first');
      if (/\b(keep)\b/i.test(low) && !/\b(not\s+kept|unkept)\b/i.test(low)) mods.push('keep');
      if (/\b(not\s+kept|unkept|undecided|haven'?t\s+picked)\b/i.test(low)) mods.push('not kept');
      if (/\b(warmer)\b/i.test(low)) mods.push('warmer');
      if (/\b(brighter|lighter|more\s+light)\b/i.test(low)) mods.push('brighter');
      const phrase = `“${matchedTag}”${mods.length ? ' ' + mods.join(' ') : ''}`;
      return {
        ok: true,
        q: phrase,
        ops: [{ op: 'match', content: matchedTag, rest: mods.join(' ') }],
        cant: [],
        say: '',
        note: '',
        content: true,
        visual: true,
        macAppHook: false,
        source: 'deterministic',
      };
    }
  }

  return null;
}

async function runWorkersAI(env, q, schema, isOwnFolder) {
  if (!env || !env.AI || typeof env.AI.run !== 'function') return null;

  const allowedTags = (!isOwnFolder && Array.isArray(schema?.tags))
    ? schema.tags.slice(0, 35).join(', ')
    : '(none — local metadata only)';
  const allowedLenses = Array.isArray(schema?.lenses) ? schema.lenses.slice(0, 10).join(', ') : '';
  const allowedBodies = Array.isArray(schema?.bodies) ? schema.bodies.slice(0, 6).join(', ') : '';

  const systemPrompt = [
    'You translate short photo-culling requests into Lumina Ask grammar. Reply with ONLY valid JSON, no markdown.',
    'Grammar words:',
    '- Scope: day 1, morning, midday, afternoon, evening, night, kept, unkept, sharp, soft, dark, bright, vertical, horizontal, in focus, focus missed, blown, eyes shut, raw, jpeg, phone',
    '- Verbs & layout: show, keep, drop, best N, best 1 of each row, by lens, by camera, by day, by similar, sharpest first, newest first, pick one, brighter, darker, warmer, cooler, punchier, flatter',
    `- Available lenses: ${allowedLenses || 'any'}`,
    `- Available cameras: ${allowedBodies || 'any'}`,
    `- Available visual tags: ${allowedTags}`,
    'Rules:',
    '1. Separate grammar tokens with spaces, never commas (except ", pick one"). Never invent words outside the list above.',
    '2. Map synonyms: "late afternoon" -> "evening", "punchier" -> "more contrast", "flatter" -> "less contrast", "crispest" -> "sharpest first".',
    '3. If the request mentions visual objects/scenes and visual tags are available, put the visual phrase in curly quotes at the front like: “smiling” sharpest first, and set "content": true.',
    '4. Never invent keep/drop/look verbs unless the user explicitly asks to keep, drop, or adjust look.',
    '5. Never echo the user question verbatim. Always translate to short Lumina Ask grammar tokens.',
    '6. If the request asks for something impossible (printing, emailing, deleting files, photography advice), return {"q":"","ops":[],"cant":["..."],"say":"..."}.',
    '7. Examples:',
    '   User: "which frames have a cozy vibe?" -> {"q":"warmer sharpest first","ops":[{"op":"look","detail":"warmer"},{"op":"order","detail":"sharpest first"}],"cant":[],"say":"","content":false}',
    '   User: "find happy faces and sort by crispness" -> {"q":"“smiling” sharpest first","ops":[{"op":"match","detail":"smiling"},{"op":"order","detail":"sharpest first"}],"cant":[],"say":"","content":true}',
    '   User: "can you email my picks to a client?" -> {"q":"","ops":[],"cant":["email"],"say":"Lumina cannot email photos from the ask line.","content":false}',
    '8. Output JSON schema: {"q":"<grammar phrase>","ops":[{"op":"view|group|order|keep|look|match","detail":"..."}],"cant":[],"say":"","content":false}',
  ].join('\n');

  const call = env.AI.run(AI_MODEL, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: q },
    ],
    max_tokens: 160,
    temperature: 0.1,
  });

  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('ai_timeout')), AI_TIMEOUT_MS));
  const res = await Promise.race([call, timeout]);

  // Workers AI returns either { response: "..." } or OpenAI-style { choices: [{ message: { content } }] }
  let text = '';
  if (typeof res?.response === 'string') text = res.response;
  else if (typeof res?.choices?.[0]?.message?.content === 'string') text = res.choices[0].message.content;
  else if (res && typeof res.response === 'object') return res.response;

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  const parsed = JSON.parse(jsonMatch[0]);
  if (!parsed || typeof parsed !== 'object') return null;

  const cleanQ = typeof parsed.q === 'string'
    ? parsed.q
        .replace(/,\s*(?!pick\s+one\b)/gi, ' ')
        .replace(/\bby\s+day\s+late\s+afternoon\b/gi, 'evening')
        .replace(/\blate\s+afternoon\b/gi, 'evening')
        .replace(/\bpunchier\b/gi, 'more contrast')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200)
    : '';

  return {
    ok: true,
    q: cleanQ,
    ops: Array.isArray(parsed.ops) ? parsed.ops.slice(0, 8) : [],
    cant: Array.isArray(parsed.cant) ? parsed.cant.map(String).slice(0, 4) : [],
    say: typeof parsed.say === 'string' ? parsed.say.trim().slice(0, 200) : '',
    note: typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 140) : '',
    content: Boolean(parsed.content) || /^\s*“[^”]+”/.test(cleanQ),
    visual: Boolean(parsed.content) || isVisualOnlyQuery(q),
    macAppHook: false,
    source: 'workers-ai',
    model: AI_MODEL,
  };
}

export async function onRequestGet() {
  return jsonResponse({
    ok: true,
    endpoint: '/api/plan',
    mode: 'text-only',
    photosUploaded: false,
    maxPromptChars: MAX_PROMPT_CHARS,
    rateLimitPerMin: RATE_LIMIT,
  });
}

export async function onRequestPost(context) {
  const t0 = Date.now();
  const { request, env } = context;

  // Rate limit per client IP
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
  const rl = checkRateLimit(ip);
  const rlHeaders = {
    'X-RateLimit-Limit': String(RATE_LIMIT),
    'X-RateLimit-Remaining': String(rl.remaining),
  };
  if (!rl.ok) {
    return jsonResponse(
      { ok: false, error: 'rate_limited', say: 'Too many requests — try again in a moment.' },
      429,
      { ...rlHeaders, 'Retry-After': String(rl.retryAfter) }
    );
  }

  // Size limit check
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'payload_too_large', maxBytes: MAX_BODY_BYTES }, 413, rlHeaders);
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400, rlHeaders);
  }
  if (new TextEncoder().encode(rawText).length > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'payload_too_large', maxBytes: MAX_BODY_BYTES }, 413, rlHeaders);
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400, rlHeaders);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400, rlHeaders);
  }

  // Enforce strict text-only policy: reject any photo/image payload
  if (hasForbiddenPayload(body)) {
    return jsonResponse(
      { ok: false, error: 'text_only', say: 'Text-only planner: photos never leave your device.' },
      400,
      rlHeaders
    );
  }

  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (!q) {
    return jsonResponse({ ok: false, error: 'empty_prompt' }, 400, rlHeaders);
  }
  if (q.length > MAX_PROMPT_CHARS) {
    return jsonResponse({ ok: false, error: 'prompt_too_long', maxChars: MAX_PROMPT_CHARS }, 400, rlHeaders);
  }

  const isOwnFolder = Boolean(
    body.isOwnFolder ||
    body.ctx?.isOwnFolder ||
    body.ctx?.ownFolder ||
    body.ctx?.source === 'own'
  );
  const schema = body.schema && typeof body.schema === 'object' ? body.schema : {};
  const preferAi = Boolean(body.useAi);

  // 1. Check own-folder visual query or deterministic fast path
  const det = deterministicPlan(q, schema, isOwnFolder);
  if (det && (!preferAi || det.macAppHook)) {
    return jsonResponse(
      { ...det, ms: Date.now() - t0 },
      200,
      { ...rlHeaders, 'X-Plan-Source': det.source }
    );
  }

  // 2. Call Cloudflare Workers AI for open-ended natural language
  try {
    const aiRes = await runWorkersAI(env, q, schema, isOwnFolder);
    if (aiRes && (aiRes.q || aiRes.say || (aiRes.cant && aiRes.cant.length))) {
      // Safety net: never leak visual search back on own folder
      if (isOwnFolder && (aiRes.content || aiRes.visual)) {
        return jsonResponse(
          {
            ok: true, q: '', ops: [], cant: [], visual: true, macAppHook: true,
            say: 'Visual AI runs privately offline in the Lumina Mac app — your photos stay on your Mac.',
            note: '', source: 'workers-ai', model: AI_MODEL, ms: Date.now() - t0,
          },
          200,
          { ...rlHeaders, 'X-Plan-Source': 'workers-ai' }
        );
      }
      return jsonResponse(
        { ...aiRes, ms: Date.now() - t0 },
        200,
        { ...rlHeaders, 'X-Plan-Source': 'workers-ai' }
      );
    }
  } catch {
    // Graceful fallback below
  }

  // 3. Deterministic fallback if Workers AI timed out, errored, or returned unusable output
  if (det) {
    return jsonResponse(
      { ...det, source: 'fallback', ms: Date.now() - t0 },
      200,
      { ...rlHeaders, 'X-Plan-Source': 'fallback' }
    );
  }

  return jsonResponse(
    {
      ok: true,
      q: '',
      ops: [],
      cant: [],
      say: isOwnFolder
        ? 'Try a filter like "sharpest first", "by lens", or "day 1" — visual AI runs offline in the Lumina Mac app.'
        : 'Try phrases like "smiling", "clock tower", "buildings", "people sharpest first", or "by lens".',
      note: '',
      content: false,
      visual: isOwnFolder && isVisualOnlyQuery(q),
      macAppHook: isOwnFolder && isVisualOnlyQuery(q),
      source: 'fallback',
      ms: Date.now() - t0,
    },
    200,
    { ...rlHeaders, 'X-Plan-Source': 'fallback' }
  );
}

export async function onRequest() {
  return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
}
