import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

const EXAMPLES = ['Who is the top scorer?', 'What is the score?', 'What happened in the last over?', 'Who has the most wickets?'];
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;

export default function AskPanel({ matchId }) {
  const [entries, setEntries] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState(null);
  const recognition = useRef(null);
  useEffect(() => () => {
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  const ask = async (question, aloud = false) => {
    if (!question.trim() || busy) return;
    setBusy(true);
    setText('');
    let entry;
    try {
      entry = await api(`/matches/${matchId}/ask`, { method: 'POST', body: { question } });
    } catch (e) {
      entry = { answer: e.message, failed: true };
      setText(question);
    }
    setEntries((old) => [{ id: Date.now(), question, ...entry }, ...old].slice(0, 20));
    setBusy(false);
    if (aloud && window.speechSynthesis) {
      const speech = new SpeechSynthesisUtterance(entry.answer);
      speech.lang = 'en-IN';
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(speech);
    }
  };

  const listen = () => {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const session = new Recognition();
    recognition.current = session;
    session.lang = 'en-IN';
    session.interimResults = true;
    setVoiceNote(null);
    session.onstart = () => setListening(true);
    session.onend = () => setListening(false);
    session.onerror = (event) => setVoiceNote({
      'not-allowed': 'Microphone access is blocked. Allow it in your browser settings.',
      'no-speech': 'Nothing was heard. Tap the microphone and try again.',
    }[event.error] ?? 'Voice input is not available right now. Type your question instead.');
    session.onresult = (event) => {
      const heard = [...event.results].map((r) => r[0].transcript).join('');
      setText(heard);
      if (event.results[event.results.length - 1].isFinal) ask(heard, true);
    };
    session.start();
  };

  return (
    <div className="ask">
      <p className="muted">Answers come only from this match’s ball-by-ball data. If the data doesn’t have it, you’ll be told so.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <label className="sr" htmlFor="ask-text">Your question</label>
        <input id="ask-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={listening ? 'Listening…' : 'Ask about this match'} autoComplete="off" />
        {Recognition && (
          <button type="button" className={`button quiet mic ${listening ? 'on' : ''}`} onClick={listen} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Ask by voice'}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
        )}
        <button className="button" disabled={busy || !text.trim()}>{busy ? 'Checking…' : 'Ask'}</button>
      </form>
      {voiceNote && <p className="error" role="alert">{voiceNote}</p>}
      <div className="examples">{EXAMPLES.map((q) => <button key={q} type="button" onClick={() => ask(q)} disabled={busy}>{q}</button>)}</div>
      <ul className="answers" aria-live="polite">
        {entries.map((e) => (
          <li key={e.id} className={e.answerable ? '' : 'refused'}>
            <p className="question">{e.question}</p>
            <p>{e.answer}</p>
            {e.answerable && <small className="muted">From stored data up to ball {e.asOfSeq}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}
