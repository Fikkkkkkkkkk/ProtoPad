import { indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';
import { setDiagnostics } from '@codemirror/lint';
import type { Text } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { basicSetup, EditorView } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { Diagnostic } from '../compiler/compiler';
import { type Language, languageOf } from '../parts/registry';
import { useCircuit } from '../store/circuit';
import { useSimulation } from '../store/simulation';
import { theme } from './theme';

/** What differs between the languages. The editor starts anew when the language changes. */
const LANGUAGES = {
  arduino: {
    label: 'Arduino sketch',
    extensions: [cpp()],
    read: () => useCircuit.getState().sketch,
    save: (text: string) => useCircuit.getState().setSketch(text),
  },
  python: {
    label: 'Python program',
    // Four spaces, as is usual in Python.
    extensions: [python(), indentUnit.of('    ')],
    read: () => useCircuit.getState().python,
    save: (text: string) => useCircuit.getState().setPython(text),
  },
};

export function Editor() {
  const language = useCircuit((s) => languageOf(s.parts));
  const revision = useCircuit((s) => s.revision);
  return <CodeEditor key={`${language} ${revision}`} language={language} />;
}

function CodeEditor({ language }: { language: Language }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const diagnostics = useSimulation((s) => s.diagnostics);

  useEffect(() => {
    if (!host.current) return;
    const { label, extensions, read, save } = LANGUAGES[language];
    const editor = new EditorView({
      parent: host.current,
      doc: read(),
      extensions: [
        basicSetup,
        theme,
        extensions,
        keymap.of([indentWithTab]),
        EditorView.contentAttributes.of({ 'aria-label': label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) save(update.state.doc.toString());
        }),
      ],
    });
    view.current = editor;
    return () => editor.destroy();
  }, [language]);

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
