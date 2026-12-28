import { useDeferredValue, useMemo, useState } from 'react';
import { type Reading, readNumbers, ticksFor, valueAt } from './serialNumbers';

/** As many as there are colours in `app.css`. More lines would be hard to tell apart. */
const MOST_LINES = 6;
/** The graph is this wide at first, so that a few readings do not make long, flat lines. */
const FEWEST_READINGS = 50;
const HEIGHT = 100;

const plain = new Intl.NumberFormat('en', { maximumFractionDigits: 3, useGrouping: false });
const short = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 5 });
const format = (value: number) => (Math.abs(value) < 1e5 ? plain : short).format(value);

const colorOf = (index: number) => `var(--line-${index + 1})`;

/** Draws the numbers that a program prints. Its colours follow the names, also when some are hidden. */
export function SerialGraph({ text }: { text: string }) {
  // Drawing may lag behind when a program prints a lot, so that the rest of the page does not.
  const latest = useDeferredValue(text);
  const { names, readings } = useMemo(() => readNumbers(latest), [latest]);
  const [hidden, setHidden] = useState<string[]>([]);
  /** Where the pointer is, from 0 at the left to 1. */
  const [pointer, setPointer] = useState<number | null>(null);

  if (readings.length === 0) {
    return (
      <p className="graph-empty hint">
        Numbers from Serial.println() appear here as lines. Name them like this: light:512,heat:20
      </p>
    );
  }

  const shown = names.slice(0, MOST_LINES);
  const visible = shown.filter((name) => !hidden.includes(name));
  const ticks = ticksFor(
    readings.flatMap((reading) => visible.flatMap((name) => reading[name] ?? [])),
  );
  const bottom = ticks[0] ?? 0;
  const top = ticks.at(-1) ?? 1;
  const steps = Math.max(readings.length, FEWEST_READINGS) - 1;
  const toY = (value: number) => HEIGHT * (1 - (value - bottom) / (top - bottom));
  const pointsOf = (name: string) => {
    const points = readings.flatMap((reading: Reading, i) => {
      const value = reading[name];
      return value === undefined ? [] : `${i},${toY(value).toFixed(2)}`;
    });
    // A line needs two points, also if they are the same.
    return [...points, points.at(-1)].join(' ');
  };
  const last = readings.length - 1;
  const index = pointer === null ? last : Math.min(last, Math.round(pointer * steps));

  return (
    <div className="graph">
      <div className="graph-names">
        {shown.map((name, i) => {
          const value = valueAt(readings, name, index);
          return (
            <button
              key={name}
              type="button"
              className="graph-name"
              title="Show or hide this line"
              aria-pressed={visible.includes(name)}
              onClick={() =>
                setHidden((all) =>
                  all.includes(name) ? all.filter((other) => other !== name) : [...all, name],
                )
              }
            >
              <i style={{ background: colorOf(i) }} />
              {name}
              <output>{value === undefined ? '–' : format(value)}</output>
            </button>
          );
        })}
        {names.length > MOST_LINES && (
          <span className="hint">{names.length - MOST_LINES} more not shown</span>
        )}
      </div>
      <div className="graph-plot">
        {ticks.map((tick) => (
          <span key={tick} className="graph-tick" style={{ top: `${toY(tick)}%` }}>
            {format(tick)}
          </span>
        ))}
        <div
          className="graph-area"
          onPointerMove={(e) => {
            const { left, width } = e.currentTarget.getBoundingClientRect();
            setPointer((e.clientX - left) / width);
          }}
          onPointerLeave={() => setPointer(null)}
        >
          <svg
            viewBox={`0 0 ${steps} ${HEIGHT}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Graph of ${visible.join(', ') || 'nothing'}, last ${readings.length} readings`}
          >
            {ticks.map((tick) => (
              <line key={tick} className="grid" x2={steps} y1={toY(tick)} y2={toY(tick)} />
            ))}
            {shown.map(
              (name, i) =>
                visible.includes(name) && (
                  <polyline key={name} points={pointsOf(name)} stroke={colorOf(i)} />
                ),
            )}
          </svg>
          {pointer !== null && (
            <div className="graph-cursor" style={{ left: `${(index / steps) * 100}%` }} />
          )}
        </div>
      </div>
    </div>
  );
}
