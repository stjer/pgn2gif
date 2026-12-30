import { Chess } from 'chess.js';

// One dedicated local UCI worker per run. Terminating it cancels an active search, too.
export function analyze(states, depth, onResult, onDone) {
  const url = new URL('engine/stockfish-19-lite-single.js', location.href);
  url.hash = encodeURIComponent(new URL('engine/stockfish-19-lite-single.wasm', location.href).href);
  const worker = new Worker(url);
  let index = 0, score, timeout, finished = false;
  function finish(message) {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    worker.terminate();
    onDone(message, index);
  }
  function watch() {
    clearTimeout(timeout);
    timeout = setTimeout(() => finish('분석 시간이 초과됐어요. 깊이를 낮춰 다시 시도해 주세요.'), 60000);
  }
  function next() {
    if (index === states.length) return finish('분석 완료');
    const state = states[index];
    const position = new Chess(state.fen);
    if (position.isGameOver()) {
      const evaluation = position.isCheckmate() ? { mate: position.turn() === 'w' ? -1 : 1 } : { cp: 0 };
      onResult(state, evaluation, null, ++index);
      return next();
    }
    score = null;
    watch();
    worker.postMessage(`position fen ${state.fen}`);
    worker.postMessage(`go depth ${depth}`);
  }
  worker.onerror = () => finish('엔진을 열지 못했어요. 브라우저를 새로고침하고 다시 시도해 주세요.');
  worker.onmessage = ({ data }) => {
    if (finished || typeof data !== 'string') return;
    if (data === 'uciok') {
      worker.postMessage('isready');
    } else if (data === 'readyok') {
      next();
    } else if (data.startsWith('info ')) {
      const m = /\bscore (cp|mate) (-?\d+)/.exec(data);
      if (m) score = { [m[1]]: Number(m[2]) * (states[index].fen.split(' ')[1] === 'w' ? 1 : -1) };
    } else if (data.startsWith('bestmove ')) {
      const state = states[index];
      if (!score) return finish('평가를 얻지 못했어요. 다시 시도해 주세요.');
      let san;
      try { san = new Chess(state.fen).move(data.split(' ')[1]).san; } catch { san = null; }
      onResult(state, score, san, ++index);
      next();
    }
  };
  watch();
  worker.postMessage('uci');
  return () => finish('분석 중지');
}
