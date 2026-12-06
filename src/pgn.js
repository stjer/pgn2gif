import { Chess } from 'chess.js';

const NAG_TO_GLYPH = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };
const GLYPHS = new Set(Object.values(NAG_TO_GLYPH));
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/** [%eval 0.35] / [%eval #-3] / [%eval 0.35,20] → {cp} | {mate} | null (백 기준) */
export function parseEval(comment) {
  const m = /\[%eval\s+([^\],\s]+)/.exec(comment || '');
  if (!m) return null;
  const v = m[1];
  if (v.startsWith('#')) {
    const n = parseInt(v.slice(1), 10);
    return Number.isNaN(n) ? null : { mate: n };
  }
  const f = parseFloat(v);
  return Number.isNaN(f) ? null : { cp: Math.round(f * 100) };
}

/** 헤더 + 무브텍스트 토크나이저. 변형(...)은 건너뛰고 본선만 취한다. */
function tokenize(text) {
  const headers = {};
  const body = text
    .replace(/^\uFEFF/, '')
    .replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k, v) => {
      headers[k] = v;
      return '';
    })
    .replace(/^%.*$/gm, '');

  const tokens = [];
  let i = 0;
  const n = body.length;
  while (i < n) {
    const ch = body[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '{') {
      const end = body.indexOf('}', i);
      const stop = end === -1 ? n : end;
      tokens.push({ t: 'comment', v: body.slice(i + 1, stop) });
      i = stop + 1;
      continue;
    }
    if (ch === ';') {
      while (i < n && body[i] !== '\n') i++;
      continue;
    }
    if (ch === '(') {
      let depth = 1;
      i++;
      while (i < n && depth > 0) {
        if (body[i] === '{') { const e = body.indexOf('}', i); i = e === -1 ? n : e; }
        else if (body[i] === '(') depth++;
        else if (body[i] === ')') depth--;
        i++;
      }
      continue;
    }
    if (ch === '$') {
      let j = i + 1;
      while (j < n && /\d/.test(body[j])) j++;
      tokens.push({ t: 'nag', v: parseInt(body.slice(i + 1, j), 10) });
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !/[\s{(;$]/.test(body[j])) j++;
    let word = body.slice(i, j);
    i = j;
    if (RESULTS.has(word)) { tokens.push({ t: 'result', v: word }); continue; }
    word = word.replace(/^\d+\.+/, '');           // "12." / "12..." / "1.e4"
    if (!word || /^\.+$/.test(word)) continue;
    tokens.push({ t: 'move', v: word });
  }
  return { headers, tokens };
}

/**
 * PGN → states[]  (states[0]=시작 포지션, states[k]=k번째 ply 직후)
 * state: { ply, fen, board, from, to, san, glyph, eval, check }
 */
export function parsePgn(text) {
  const { headers, tokens } = tokenize(text);
  const chess = headers.FEN ? new Chess(headers.FEN) : new Chess();
  const snapshot = (extra) => {
    const check = chess.inCheck()
      ? chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn())?.square ?? null
      : null;
    return { fen: chess.fen(), board: chess.board(), check, ...extra };
  };

  const states = [snapshot({ ply: 0, from: null, to: null, san: null, glyph: null, eval: null })];
  let ev = null;
  let hasEval = false;
  let last = null;

  for (const tok of tokens) {
    if (tok.t === 'move') {
      let san = tok.v.replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
      let glyph = null;
      const m = /([!?]{1,2})$/.exec(san);
      if (m) {
        san = san.slice(0, -m[1].length);
        if (GLYPHS.has(m[1])) glyph = m[1];
      }
      let mv;
      try {
        mv = chess.move(san);
      } catch {
        throw new Error(`${states.length}번째 수 "${tok.v}"를 해석할 수 없습니다.`);
      }
      last = snapshot({
        ply: states.length, from: mv.from, to: mv.to, san: mv.san, glyph, eval: null,
      });
      states.push(last);
    } else if (tok.t === 'nag' && last && !last.glyph && NAG_TO_GLYPH[tok.v]) {
      last.glyph = NAG_TO_GLYPH[tok.v];
    } else if (tok.t === 'comment' && last) {
      const e = parseEval(tok.v);
      if (e) last.eval = e;
    }
  }

  // eval 이월 + 체크메이트 자동 처리
  for (let k = 1; k < states.length; k++) {
    const s = states[k];
    if (s.eval) { ev = s.eval; hasEval = true; }
    s.eval = ev;
  }
  const lastState = states[states.length - 1];
  if (states.length > 1 && new Chess(lastState.fen).isCheckmate()) {
    lastState.eval = { mate: lastState.fen.split(' ')[1] === 'w' ? -1 : 1 };
  }
  return { headers, states, hasEval };
}
