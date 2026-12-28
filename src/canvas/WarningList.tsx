import { useEffect, useState } from 'react';
import type { Warning } from '../parts/warnings';

interface WarningListProps {
  warnings: Warning[];
  isRunning: boolean;
  onSelect: (partId: string) => void;
}

/**
 * Says what is wrong with the wiring. It is closed at first, as half of a circuit always has something
 * missing, and opens when the user runs the program.
 */
export function WarningList({ warnings, isRunning, onSelect }: WarningListProps) {
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (isRunning) setOpen(true);
  }, [isRunning]);

  if (warnings.length === 0) return null;
  return (
    <section
      className="warnings"
      aria-label="Wiring warnings"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="warnings-toggle"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        {warnings.length === 1 ? '1 wiring warning' : `${warnings.length} wiring warnings`}
      </button>
      {isOpen && (
        <ul>
          {warnings.map(({ partId, problem, advice }) => (
            <li key={`${partId} ${problem}`}>
              <button
                type="button"
                className="warning"
                title="Show the part"
                onClick={() => onSelect(partId)}
              >
                <strong>{problem}</strong>
                <span>{advice}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
