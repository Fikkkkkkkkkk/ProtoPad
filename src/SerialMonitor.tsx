import { useEffect, useRef } from 'react';
import { useSimulation } from './store/simulation';

export function SerialMonitor() {
  const { serial, clearSerial } = useSimulation();
  const output = useRef<HTMLPreElement>(null);
  const followsEnd = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new text is what makes it scroll
  useEffect(() => {
    const el = output.current;
    if (el && followsEnd.current) el.scrollTop = el.scrollHeight;
  }, [serial]);

  return (
    <section className="serial" aria-label="Serial monitor">
      <header>
        <h2>Serial monitor</h2>
        <button type="button" onClick={clearSerial} disabled={serial === ''}>
          Clear
        </button>
      </header>
      <pre
        ref={output}
        onScroll={({ currentTarget: el }) => {
          followsEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20;
        }}
      >
        {serial || <span className="hint">Text from Serial.print() appears here</span>}
      </pre>
    </section>
  );
}
