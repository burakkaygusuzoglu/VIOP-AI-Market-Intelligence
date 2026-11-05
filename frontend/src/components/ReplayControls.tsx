import { useId, useState } from 'react';
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from '../domain/replay';

/**
 * Replay transport controls (Phase 11).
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
  const speedId = useId();
  const stepsId = useId();
  const [steps, setSteps] = useState(10);
  const bounded = Math.max(1, Math.min(steps, props.maxSteps));

  return (
    <section className="replay-controls" aria-labelledby="replay-controls-heading">
      <h3 id="replay-controls-heading">Market replay controls</h3>

      {props.atEnd && (
        <p className="replay-controls__end" role="status">
          Every candle in this dataset has been revealed. To watch the same data again, start a new
          session; market replay only moves forward.
        </p>
      )}

      <div className="replay-controls__row">
        <button
          type="button"
          className="replay-controls__step"
          disabled={props.atEnd || props.busy}
          onClick={() => props.onStep(1)}
        >
          STEP ONE CANDLE
        </button>

        {props.playing ? (
          <button type="button" onClick={props.onPause}>
            PAUSE
          </button>
        ) : (
          <button type="button" disabled={props.atEnd} onClick={props.onPlay}>
            PLAY
          </button>
        )}

        <label htmlFor={speedId}>Playback speed</label>
        <select
          id={speedId}
          value={props.speed}
          onChange={(event) => props.onSpeed(Number(event.target.value) as PlaybackSpeed)}
        >
          {PLAYBACK_SPEEDS.map((value) => (
            <option key={value} value={value}>
              {value}x
            </option>
          ))}
        </select>
      </div>

      <p className="replay-controls__note">
        Playback speed only changes the wait between commands. The same sequence of commands
        produces the same candles, the same fills and the same results at any speed.
      </p>

      <div className="replay-controls__row">
        <label htmlFor={stepsId}>How many candles</label>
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
          STEP {bounded} CANDLES
        </button>
        <span className="replay-controls__limit">At most {props.maxSteps} candles</span>
      </div>

      <div className="replay-controls__row">
        <button type="button" disabled={props.busy} onClick={props.onAnalyse}>
          ANALYSE THIS MOMENT
        </button>
        <button type="button" disabled={props.busy} onClick={props.onMeasure}>
          SESSION PERFORMANCE
        </button>
        <button type="button" onClick={props.onClose}>
          SESSION LIST
        </button>
      </div>
      <p className="replay-controls__note">
        The analysis runs only when you ask: stepping forward produces no analysis by itself and
        starts no language model call.
      </p>
    </section>
  );
}
