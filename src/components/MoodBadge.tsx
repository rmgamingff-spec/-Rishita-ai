import React from 'react';
import type { MoodState } from '../types';
import { getMoodMeta } from '../lib/mood';

interface MoodBadgeProps {
  moodState: MoodState;
  compact?: boolean;
  onClick?: () => void;
}

export const MoodBadge: React.FC<MoodBadgeProps> = ({ moodState, compact = false, onClick }) => {
  const meta = getMoodMeta(moodState.mood);
  const content = (
    <>
      <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`} />
      <span className="whitespace-nowrap">{compact ? meta.shortLabel : meta.label}</span>
      {!compact && (
        <span className="opacity-70 font-mono-tabular">
          {Math.round(moodState.annoyanceScore)}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`Mood: ${meta.label} (Annoyance ${moodState.annoyanceScore}/100). Click to manage in Settings.`}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${meta.toneClass}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={`Mood: ${meta.label} (Annoyance ${moodState.annoyanceScore}/100)`}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${meta.toneClass}`}
    >
      {content}
    </span>
  );
};
