// The signal catalogue and the word → signal reasoner live in the page's lumina-ask.js (LuminaAsk.SIG, ported 2026-12-04);
// this module re-exports them so Tools/askplan (tests, evals, the one-call planner) and the page run the same code.
import { createRequire } from 'node:module';
const SIG = createRequire(import.meta.url)('../../design/handoff/lumina-cull/lumina-ask.js').SIG;
export const { AMBIG, ATTR, CATALOGUE, MISSING, SHIP_VIEWS, TYPO, apply, byOf, card, intent, rankOf, read, reason, run, shipView, viewSpec } = SIG;
