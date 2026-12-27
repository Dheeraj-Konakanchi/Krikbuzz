import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import SignInPrompt from './SignInPrompt.jsx';

export default function ChatPanel({ matchId, subscribe }) {
  const { user } = useAuth();
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = useRef(null);
  const atBottom = useRef(true);

  const add = useCallback((message) => setMessages((old) => {
    const known = old ?? [];
    return known.some((m) => m.id === message.id) ? known : [...known, message].slice(-200);
  }), []);
  const load = useCallback(() => api(`/matches/${matchId}/chat`).then((r) => { setMessages(r.messages); setError(null); }).catch((e) => {
    setMessages((old) => old ?? []);
    setError(e.message);
  }), [matchId]);

  useEffect(() => {
    load();
    return subscribe((event) => {
      if (event.type === 'connected') load();
      if (event.type === 'chat') add(event.message);
    });
  }, [load, add, subscribe]);

  useEffect(() => {
    if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  const send = async (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { message } = await api(`/matches/${matchId}/chat`, { method: 'POST', body: { text } });
      atBottom.current = true;
      add(message);
      setText('');
    } catch (e) {
      setError(e.message); // the text stays, so nothing typed is lost
    }
    setBusy(false);
  };

  return (
    <div className="chat">
      <ol
        className="messages" ref={list} role="log" aria-label="Fan chat" tabIndex={0}
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}
      >
        {messages === null && <li className="skeleton" aria-label="Loading chat" />}
        {messages?.length === 0 && !error && <li className="empty">No messages yet. Say something about the match.</li>}
        {messages?.map((m) => (
          <li key={m.id} className={m.userId === user?.id ? 'own' : ''}>
            <span className="author">{m.name} <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></span>
            <p>{m.text}</p>
          </li>
        ))}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      {user ? (
        <form onSubmit={send} className="row">
          <label className="sr" htmlFor="chat-text">Message</label>
          <input id="chat-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Message other fans" autoComplete="off" />
          <button className="button" disabled={busy || !text.trim()}>Send</button>
        </form>
      ) : <SignInPrompt>to chat.</SignInPrompt>}
    </div>
  );
}
