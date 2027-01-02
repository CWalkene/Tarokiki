import React from 'react';
import {
  LEADERBOARD_FEATURED_BADGE_CLASS,
  LEADERBOARD_PLAYER_TAG_BADGE_CLASS,
  type ResolvedLeaderboardPlayerTag,
} from '../../services/leaderboard/shared';

export const LeaderboardPlayerTagBadge: React.FC<{
  tag: ResolvedLeaderboardPlayerTag;
}> = ({ tag }) => (
  <span
    title={tag.label}
    className={`max-w-[7.5rem] ${
      tag.isOfficial ? LEADERBOARD_FEATURED_BADGE_CLASS : LEADERBOARD_PLAYER_TAG_BADGE_CLASS
    }`}
  >
    <span className="truncate">{tag.label}</span>
  </span>
);
