import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { useCircuit } from './store/circuit';
import { EXAMPLES } from './store/examples';
import {
  hasUnsavedChanges,
  newProject,
  openProject,
  readProject,
  saveProject,
  UNTITLED,
} from './store/projectFile';

export function ProjectControls() {
  const name = useCircuit((s) => s.name);
  const setName = useCircuit((s) => s.setName);
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  /** What to do once the user has decided about unsaved changes. */
  const next = useRef<() => void>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      saveProject();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /** Replaces the project, but first asks about changes that would be lost. */
  const replace = (action: () => void) => {
    setError(null);
    if (!hasUnsavedChanges()) return action();
    next.current = action;
    dialog.current?.showModal();
  };

  const proceed = () => {
    dialog.current?.close();
    next.current?.();
  };

  const open = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const project = await readProject(file);
      replace(() => openProject(project));
    } catch (cause) {
      console.error('Could not open the file', cause);
      setError(`${file.name} is not a project that ProtoPad can open`);
    } finally {
      // Otherwise choosing the same file again would do nothing.
      input.value = '';
    }
  };

  return (
    <>
      <input
        className="project-name"
        aria-label="Project name"
        placeholder={UNTITLED}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="button" onClick={() => replace(newProject)}>
        New
      </button>
      <button type="button" onClick={() => picker.current?.click()}>
        Open
      </button>
      <input
        ref={picker}
        type="file"
        accept=".json"
        hidden
        aria-label="Project file"
        onChange={open}
      />
      <button type="button" title="Save as a file (Ctrl+S)" onClick={saveProject}>
        Save
      </button>
      <select
        aria-label="Examples"
        value=""
        onChange={(e) => {
          const example = EXAMPLES[Number(e.target.value)];
          if (example) replace(() => openProject(example));
        }}
      >
        <option value="" disabled hidden>
          Examples
        </option>
        {EXAMPLES.map((example, i) => (
          <option key={example.name} value={i}>
            {example.name}
          </option>
        ))}
      </select>
      {error && (
        <span className="project-error" role="alert">
          {error}
        </span>
      )}
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby="unsaved"
        onClose={() => {
          next.current = null;
        }}
      >
        <h2 id="unsaved">Save “{name || UNTITLED}” first?</h2>
        <p>It has changes that are not in a file yet. They will be lost if you do not save them.</p>
        <div className="dialog-buttons">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" onClick={proceed}>
            Don’t save
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              saveProject();
              proceed();
            }}
          >
            Save
          </button>
        </div>
      </dialog>
    </>
  );
}
