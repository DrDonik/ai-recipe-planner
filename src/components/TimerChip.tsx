import React from 'react';
import { Timer as TimerIcon, BellRing, Pause } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useTimers } from '../contexts/TimerContext';
import { formatDuration } from '../utils/parseTimers';

interface TimerChipProps {
  /**
   * Stable identity of this phrase (`recipeId::stepIndex::segmentIndex`).
   * Identical across the grid and focus views of the same recipe, so the chip
   * keeps showing a running timer after a remount.
   */
  sourceId: string;
  /** The matched time phrase, e.g. "5 minutes". */
  text: string;
  durationMs: number;
  /** For ranges, the extra time counted after `durationMs` has elapsed. */
  followUpMs?: number;
  /** The instruction sentence containing the phrase, used as the timer's label in the tray. */
  label: string;
  /** Punctuation following the phrase, kept on the chip's line. */
  trailing: string;
}

/**
 * An inline, clickable time phrase inside a recipe step. Tapping it starts a
 * countdown (shown in place and in the tray); tapping again cancels it. A range
 * counts its shorter end first, chimes, then counts the remainder in amber.
 * Lives inside a step <li> that toggles its own highlight, so clicks/keys are
 * stopped from bubbling to the parent.
 */
export const TimerChip: React.FC<TimerChipProps> = ({ sourceId, text, durationMs, followUpMs, label, trailing }) => {
  const { t } = useSettings();
  const { timers, startTimer, cancelTimer } = useTimers();

  // Derive from global state (rather than local state) so the chip survives
  // remounts — e.g. opening the same recipe in the focus view.
  const timer = timers.find((t) => t.sourceId === sourceId);
  const done = timer?.status === 'done';
  const paused = timer?.status === 'paused';
  const running = timer?.status === 'running';
  const followUp = timer?.phase === 'followUp';

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (timer) {
      cancelTimer(timer.id);
    } else {
      startTimer(sourceId, label, durationMs, followUpMs);
    }
  };

  // Stop Enter/Space from also toggling the parent step's highlight.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };

  const display = done ? t.timers.done : timer ? formatDuration(timer.remainingMs) : text;

  // Spoken time: announce the follow-up as such, and — before the start —
  // spell out that a range begins at its shorter end.
  const spokenTime = timer
    ? followUp ? `${t.timers.followUp} ${display}` : display
    : followUpMs
      ? `${formatDuration(durationMs)} + ${formatDuration(followUpMs)} ${t.timers.followUp}`
      : display;

  // Amber marks the extra time of a range as well as the finished timer; only
  // the finished one pulses. Pausing keeps the tone and adds the dashed border.
  const tone = done || followUp
    ? 'bg-warning/15 text-warning-text border-warning/30 hover:bg-warning/25'
    : paused
      ? 'bg-secondary/5 text-secondary/60 border-secondary/30 hover:bg-secondary/15'
      : running
        ? 'bg-secondary/15 text-secondary border-secondary/30 hover:bg-secondary/25'
        : 'bg-primary/10 text-primary border-primary/20 hover:bg-primary/20';
  const colors = `${tone}${done ? ' animate-pulse' : ''}${paused ? ' border-dashed' : ''}`;

  return (
    <span className="whitespace-nowrap">
      <button
        type="button"
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        aria-label={`${spokenTime} — ${done ? t.timers.dismiss : timer ? t.timers.cancel : t.timers.startAria}`}
        className={`inline-flex items-center gap-1 align-middle rounded-full border px-1.5 py-0.5 mx-0.5 text-[0.85em] font-medium leading-none transition-colors ${colors}`}
      >
        {done ? <BellRing size={13} /> : paused ? <Pause size={13} /> : <TimerIcon size={13} />}
        <span className="tabular-nums">{display}</span>
      </button>
      {trailing}
    </span>
  );
};
