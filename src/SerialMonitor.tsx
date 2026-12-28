import { type FormEvent, useEffect, useRef, useState } from 'react';
import { SerialGraph } from './SerialGraph';
import { useSimulation } from './store/simulation';

export function SerialMonitor() {
  const { serial, clearSerial, sendSerial } = useSimulation();
  const isRunning = useSimulation((s) => s.running !== null);
  const [isGraph, setIsGraph] = useState(false);
  const [text, setText] = useState('');
  const [ending, setEnding] = useState('\n');
  const output = useRef<HTMLPreElement>(null);
  const followsEnd = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new text is what makes it scroll
  useEffect(() => {
    const el = output.current;
    if (el && followsEnd.current) el.scrollTop = el.scrollHeight;
  }, [serial, isGraph]);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!isRunning || text + ending === '') return;
    sendSerial(text + ending);
    setText('');
  };

  return (
    <section className={isGraph ? 'serial with-graph' : 'serial'} aria-label="Serial monitor">
      <header>
        <h2>Serial monitor</h2>
        <fieldset className="views" aria-label="Show as">
          <button type="button" aria-pressed={!isGraph} onClick={() => setIsGraph(false)}>
            Text
          </button>
          <button type="button" aria-pressed={isGraph} onClick={() => setIsGraph(true)}>
            Graph
          </button>
        </fieldset>
        <button type="button" className="clear" onClick={clearSerial} disabled={serial === ''}>
          Clear
        </button>
      </header>
      {isGraph ? (
        <SerialGraph text={serial} />
      ) : (
        <pre
          ref={output}
          onScroll={({ currentTarget: el }) => {
            followsEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20;
          }}
        >
          {serial || <span className="hint">Text from Serial.print() appears here</span>}
        </pre>
      )}
      <form onSubmit={send}>
        {/* Stays enabled while stopped, so that the focus survives running the sketch again. */}
        <input
          type="text"
          aria-label="Text to send"
          placeholder={isRunning ? 'Send text to the sketch' : 'Run the sketch to send text'}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select aria-label="Line ending" value={ending} onChange={(e) => setEnding(e.target.value)}>
          <option value={'\n'}>New line</option>
          <option value="">No line ending</option>
        </select>
        <button type="submit" disabled={!isRunning}>
          Send
        </button>
      </form>
    </section>
  );
}
