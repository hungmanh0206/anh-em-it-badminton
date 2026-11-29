export const ELO_INITIAL_RATING = 1000;
export const ELO_K_FACTOR = 32;
export const ELO_SCALE = 400;
// The top ELO_LEVEL_ONE_SIZE active members are Level 1, everyone else Level 2 (6 + 4 in a club of 10).
export const ELO_LEVEL_ONE_SIZE = 6;
export const ELO_ACCEPTANCE_TOLERANCE = 0.5;
// Partner ELO gap at which a team's points are split fully by individual expectation (see calculateDoublesElo).
export const ELO_SPLIT_GAP = 2000;
// Matches played on or after this session date use the split rule; earlier matches keep the equal split.
export const ELO_SPLIT_FROM_DATE = "2026-09-27";
