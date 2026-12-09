import { useId, useState } from 'react';
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from '../domain/replay';
import { formatDecimal } from '../format/display';
import { useT } from '../i18n';

/**
 * Replay transport controls.
 *
 * Every control here issues a *command*. None of them carries a market time, a
 * cursor or a candle, and the speed selector is not sent anywhere at all: it
 * changes how long the browser waits between identical commands, which is a
 * presentation choice, not a market one.
 *
 * Play and Pause are conveniences over the same step. Pause stops issuing
 * commands; there is nothing on the server to pause, because a replay only
 * moves when it is asked to.
 */

export interface ReplayControlsProps {
  readonly atEnd: boolean;
  readonly busy: boolean;
  readonly playing: boolean;
  readonly speed: PlaybackSpeed;
  readonly maxSteps: number;
  readonly onStep: (steps: number) => void;
  readonly onPlay: () => void;
  readonly onPause: () => void;
  readonly onSpeed: (speed: PlaybackSpeed) => void;
  readonly onAnalyse: () => void;
  readonly onMeasure: () => void;
  readonly onClose: () => void;
}

export function ReplayControls(props: ReplayControlsProps) {
  const c = useT().replay.controls;
  const speedId = useId();
  const stepsId = useId();
  const [steps, setSteps] = useState(10);
  const bounded = Math.max(1, Math.min(steps, props.maxSteps));

  return (
    <section className="replay-controls" aria-labelledby="replay-controls-heading">
      <h3 id="replay-controls-heading">{c.heading}</h3>

      {props.atEnd && (
        <p className="replay-controls__end" role="status">
          {c.end}
        </p>
      )}

      <div className="replay-controls__row">
        <button
          type="button"
          className="replay-controls__step"
          disabled={props.atEnd || props.busy}
          onClick={() => props.onStep(1)}
        >
          {c.stepOne}
        </button>

        {props.playing ? (
          <button type="button" onClick={props.onPause}>
            {c.pause}
          </button>
        ) : (
          <button type="button" disabled={props.atEnd} onClick={props.onPlay}>
            {c.play}
          </button>
        )}

        <label htmlFor={speedId}>{c.speed}</label>
        <select
          id={speedId}
          value={props.speed}
          onChange={(event) => props.onSpeed(Number(event.target.value) as PlaybackSpeed)}
        >
          {PLAYBACK_SPEEDS.map((value) => (
            <option key={value} value={value}>
              {c.speedValue(formatDecimal(String(value)))}
            </option>
          ))}
        </select>
      </div>

      <p className="replay-controls__note">{c.speedNote}</p>

      <div className="replay-controls__row">
        <label htmlFor={stepsId}>{c.howMany}</label>
        <input
          id={stepsId}
          type="number"
          min={1}
          max={props.maxSteps}
          value={steps}
          onChange={(event) => setSteps(Number(event.target.value))}
        />
        <button
          type="button"
          disabled={props.atEnd || props.busy}
          onClick={() => props.onStep(bounded)}
        >
          {c.stepMany(String(bounded))}
        </button>
        <span className="replay-controls__limit">
          {c.limit(formatDecimal(String(props.maxSteps)))}
        </span>
      </div>

      <div className="replay-controls__row">
        <button type="button" disabled={props.busy} onClick={props.onAnalyse}>
          {c.analyse}
        </button>
        <button type="button" disabled={props.busy} onClick={props.onMeasure}>
          {c.performance}
        </button>
        <button type="button" onClick={props.onClose}>
          {c.list}
        </button>
      </div>
      <p className="replay-controls__note">{c.analysisNote}</p>
    </section>
  );
}
