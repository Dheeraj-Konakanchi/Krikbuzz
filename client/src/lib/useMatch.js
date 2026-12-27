// Live match state for one page. The browser folds balls with the same applyBall the server
// uses, and after any drop it reconnects with its last seq to receive what it missed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { applyBall } from '../../../shared/scorecard.js';
import { api } from './api.js';
import { loadMatch, saveMatch } from './cache.js';

const KEEP_BALLS = 150;
const RESUME_WITHIN_MS = 10 * 60_000; // older saved cards are replaced by a snapshot, not replayed
const FLUSH_MS = 40; // a long replay is drawn in steps, not once per ball

export function useMatch(matchId) {
  const [saved] = useState(() => loadMatch(matchId));
  const [view, setView] = useState(() => ({ state: saved?.state ?? null, balls: saved?.balls ?? [] }));
  const [info, setInfo] = useState(saved?.info ?? null);
  const [savedAt, setSavedAt] = useState(saved?.savedAt ?? null);
  const [connection, setConnection] = useState('connecting'); // connecting | live | reconnecting
  const [viewers, setViewers] = useState(null);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const listeners = useRef(new Set());
  const latest = useRef(view);
  latest.current = view;
  const infoRef = useRef(info);
  infoRef.current = info;

  /** Panels listen here for chat, settled overs, summaries and "connected". */
  const subscribe = useCallback((listener) => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api(`/matches/${matchId}`).then(({ match }) => !cancelled && setInfo(match)).catch((e) => {
      if (!cancelled && e.status === 404) setError(e);
    });
    return () => { cancelled = true; };
  }, [matchId, attempt]);

  useEffect(() => {
    let socket;
    let closed = false;
    let retries = 0;
    let retryTimer;
    let flushTimer;
    let waiting = [];
    const current = saved && Date.now() - saved.savedAt < RESUME_WITHIN_MS
      ? { state: structuredClone(saved.state), balls: saved.balls }
      : { state: null, balls: [] };

    const draw = () => {
      flushTimer = null;
      if (waiting.length) {
        for (const ball of waiting) applyBall(current.state, ball);
        current.balls = [...current.balls, ...waiting].slice(-KEEP_BALLS);
        waiting = [];
      }
      if (current.state) setView({ state: structuredClone(current.state), balls: current.balls });
    };

    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      switch (message.type) {
        case 'snapshot':
          retries = 0;
          if (message.full) {
            waiting = [];
            current.state = message.state;
            current.balls = message.balls;
            draw();
          }
          setStatus(message.status);
          setViewers(message.viewers);
          setConnection('live');
          setSavedAt(null);
          listeners.current.forEach((listener) => listener({ type: 'connected' }));
          break;
        case 'ball': {
          const last = waiting.at(-1)?.seq ?? current.state.seq;
          if (message.seq <= last) break; // already have it
          if (message.seq > last + 1) { // a gap: ask again from the last ball we hold
            socket.close();
            break;
          }
          waiting.push(message);
          flushTimer ??= setTimeout(draw, FLUSH_MS);
          break;
        }
        case 'commentary': {
          const texts = new Map(message.lines.map((line) => [line.seq, line.text]));
          const better = (ball) => (texts.has(ball.seq) ? { ...ball, commentary: texts.get(ball.seq), commentaryBy: 'ai' } : ball);
          waiting = waiting.map(better);
          current.balls = current.balls.map(better);
          flushTimer ??= setTimeout(draw, FLUSH_MS);
          break;
        }
        case 'viewers': setViewers(message.count); break;
        case 'status': setStatus(message.status); break;
        case 'error': setError(new Error(message.error)); break;
        default: listeners.current.forEach((listener) => listener(message));
      }
    };

    const connect = () => {
      if (closed) return;
      const seq = waiting.at(-1)?.seq ?? current.state?.seq;
      const since = seq === undefined ? '' : `&since=${seq}`;
      socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?matchId=${encodeURIComponent(matchId)}${since}`);
      socket.onmessage = onMessage;
      socket.onclose = (event) => {
        if (closed || event.code === 4404) return;
        setConnection('reconnecting');
        // Back off with jitter, so a restart does not bring every fan back in the same instant.
        const delay = Math.min(10_000, 400 * 2 ** retries) * (0.5 + Math.random() / 2);
        retries += 1;
        retryTimer = setTimeout(connect, delay);
      };
    };
    const retryNow = () => {
      if (socket?.readyState > WebSocket.OPEN) {
        clearTimeout(retryTimer);
        retries = 0;
        connect();
      }
    };
    const dropNow = () => socket?.close(); // do not wait minutes for the socket to notice

    connect();
    window.addEventListener('online', retryNow);
    window.addEventListener('offline', dropNow);
    const save = () => latest.current.state && infoRef.current
      && saveMatch(matchId, { ...latest.current, info: infoRef.current });
    const saver = setInterval(save, 2000);
    window.addEventListener('pagehide', save);
    return () => {
      closed = true;
      save();
      clearTimeout(retryTimer);
      clearTimeout(flushTimer);
      clearInterval(saver);
      window.removeEventListener('online', retryNow);
      window.removeEventListener('offline', dropNow);
      window.removeEventListener('pagehide', save);
      socket.close();
    };
  }, [matchId, saved, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);
  return { ...view, info, viewers, status, connection, savedAt, error, retry, subscribe };
}
