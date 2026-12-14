import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

/**
 * Formats an elapsed millisecond duration into a compact live timer string
 * (e.g. "0.3s", "12.4s", "1m 05.2s").
 */
export function formatLiveDuration(ms: number): string {
  const safeMs = Math.max(0, ms);
  if (safeMs < 60_000) {
    return `${(safeMs / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (safeMs - minutes * 60_000) / 1000;
  return `${minutes}m ${seconds < 10 ? '0' : ''}${seconds.toFixed(1)}s`;
}

/**
 * Tracks live elapsed milliseconds while `running` is true, anchored to `startedAt`
 * (epoch ms) so switching tabs preserves the true elapsed duration.
 */
export function useLiveElapsedMs(running: boolean, startedAt?: number): number {
  const [elapsedMs, setElapsedMs] = useState(() =>
    running && startedAt ? Math.max(0, Date.now() - startedAt) : 0
  );

  useEffect(() => {
    if (!running) {
      setElapsedMs(0);
      return;
    }
    const origin = startedAt ?? Date.now();
    setElapsedMs(Math.max(0, Date.now() - origin));
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - origin));
    }, 100);
    return () => window.clearInterval(id);
  }, [running, startedAt]);

  return elapsedMs;
}

export function LiveQueryTimer({
  running,
  startedAt,
  label,
  compact = false,
}: {
  running: boolean;
  startedAt?: number;
  label?: string;
  compact?: boolean;
}): React.JSX.Element | null {
  const elapsedMs = useLiveElapsedMs(running, startedAt);
  if (!running) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-mono-tabular ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-[11px]'
      } font-medium`}
      style={{
        backgroundColor: 'var(--accent-soft)',
        color: 'var(--accent-text)',
        border: '1px solid var(--btn-primary-border)',
      }}
    >
      <Clock className="h-3 w-3 shrink-0 animate-pulse" />
      {label && <span className="font-sans">{label}</span>}
      <span>{formatLiveDuration(elapsedMs)}</span>
    </span>
  );
}
