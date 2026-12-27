import { indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { setDiagnostics } from '@codemirror/lint';
import type { Text } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { basicSetup, EditorView } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { Diagnostic } from '../compiler/compiler';
import { useCircuit } from '../store/circuit';
import { useSimulation } from '../store/simulation';

export function Editor() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const diagnostics = useSimulation((s) => s.diagnostics);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      doc: useCircuit.getState().sketch,
      extensions: [
        basicSetup,
        cpp(),
        keymap.of([indentWithTab]),
        EditorView.contentAttributes.of({ 'aria-label': 'Arduino sketch' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) useCircuit.getState().setSketch(update.state.doc.toString());
        }),
      ],
    });
    view.current = editor;
    return () => editor.destroy();
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const { doc } = editor.state;
    const marks = diagnostics.flatMap((d) => {
      const range = rangeOf(d, doc);
      return range ? [{ ...range, severity: 'error' as const, message: d.message }] : [];
    });
    editor.dispatch(setDiagnostics(editor.state, marks));
  }, [diagnostics]);

  const goTo = (d: Diagnostic) => {
    const editor = view.current;
    const range = editor && rangeOf(d, editor.state.doc);
    if (!range) return;
    editor.dispatch({ selection: { anchor: range.from }, scrollIntoView: true });
    editor.focus();
  };

  return (
    <section className="editor" aria-label="Code editor">
      <div ref={host} className="editor-host" />
      {diagnostics.length > 0 && (
        <ul className="problems" aria-label="Problems">
          {diagnostics.map((d) => (
            <li key={`${d.line}:${d.column}:${d.message}`}>
              {d.line === null ? (
                <pre>{d.message}</pre>
              ) : (
                <button type="button" className="problem" onClick={() => goTo(d)}>
                  Line {d.line}: {d.message}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** From the reported position to the end of its line. The sketch may have changed since compiling. */
function rangeOf({ line, column }: Diagnostic, doc: Text) {
  if (line === null || line > doc.lines) return null;
  const { from, to } = doc.line(line);
  return { from: Math.min(from + (column ?? 1) - 1, to), to };
}
