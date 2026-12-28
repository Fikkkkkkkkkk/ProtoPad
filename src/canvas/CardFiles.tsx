import { useMemo, useRef, useState } from 'react';
import { download } from '../download';
import { encodeSector, formatCard, readFiles, type Sectors, writeFile } from '../sim/fat';
import { useSimulation } from '../store/simulation';

/** Longer files are cut, as the browser would take long to show them. */
const MAX_SHOWN = 20_000;
/** The whole card goes to the simulator for each run, so it should not become too full. */
const MAX_ADDED = 4_000_000;

const sizeOf = (bytes: number) => {
  if (bytes < 1000) return `${bytes} bytes`;
  return bytes < 1_000_000 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;
};

function textOf(content: Uint8Array) {
  if (content.length === 0) return 'This file is empty.';
  if (content.includes(0)) return 'This file is not text.';
  const text = new TextDecoder().decode(content.subarray(0, MAX_SHOWN));
  return content.length > MAX_SHOWN ? `${text}\n(cut off here)` : text;
}

const emptyCard = (): Sectors =>
  Object.fromEntries([...formatCard()].map(([at, bytes]) => [at, encodeSector(bytes)]));

/** Shows the files on a memory card, and moves files between it and the computer. */
export function CardFiles({ partId }: { partId: string }) {
  const sectors = useSimulation((s) => s.memories[partId]);
  const isRunning = useSimulation((s) => s.running !== null);
  const changeMemories = useSimulation((s) => s.changeMemories);
  const eraseMemory = useSimulation((s) => s.eraseMemory);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const files = useMemo(() => (sectors ? readFiles(sectors) : []), [sectors]);
  const open = files.find((file) => file.path === openPath);

  const add = async (chosen: File[]) => {
    setError(null);
    try {
      const total = chosen.reduce((sum, file) => sum + file.size, 0);
      if (total > MAX_ADDED) throw new Error(`Add at most ${sizeOf(MAX_ADDED)} at a time.`);
      const contents = await Promise.all(chosen.map((file) => file.arrayBuffer()));
      // The program may have started while the files were read, and has the card now.
      const { running, memories } = useSimulation.getState();
      if (running) throw new Error('Stop the program first.');
      let card = memories[partId] ?? emptyCard();
      let last: string | null = null;
      chosen.forEach((file, i) => {
        const bytes = new Uint8Array(contents[i] ?? new ArrayBuffer(0));
        const { path, changes } = writeFile(card, file.name, bytes, new Date());
        card = { ...card, ...changes };
        last = path;
      });
      changeMemories({ [partId]: card });
      setOpenPath(last);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const whenStopped = (title: string) => ({
    disabled: isRunning,
    title: isRunning ? 'Stop the program first' : title,
  });
  return (
    <section className="card-files" aria-label="Files on the card">
      {open && <pre>{textOf(open.content)}</pre>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div>
        {files.length === 0 && <span className="empty">The card is empty</span>}
        {files.map(({ path, content }) => (
          <button
            key={path}
            type="button"
            aria-pressed={path === openPath}
            onClick={() => setOpenPath(path === openPath ? null : path)}
          >
            {path} <small>{sizeOf(content.length)}</small>
          </button>
        ))}
      </div>
      <div>
        <button
          type="button"
          {...whenStopped('Names are cut to 8 letters, as the SD library needs it')}
          onClick={() => input.current?.click()}
        >
          Add files…
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label="Files for the card"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            // So that choosing the same file again counts as a change.
            e.target.value = '';
            if (chosen.length > 0) void add(chosen);
          }}
        />
        {open && (
          <button
            type="button"
            title="Save this file to your computer"
            onClick={() =>
              download(new Blob([open.content.slice()]), open.path.split('/').at(-1) ?? open.path)
            }
          >
            Download {open.path}
          </button>
        )}
        {files.length > 0 && (
          <button
            type="button"
            {...whenStopped('Remove all files')}
            onClick={() => {
              setError(null);
              eraseMemory(partId);
            }}
          >
            Erase card
          </button>
        )}
      </div>
    </section>
  );
}
