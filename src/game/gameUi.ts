/** Visible Game-screen controls after the simplification pass. */
export const GAME_HEADER_CONTROLS = ['Pause', 'More'] as const;
export const GAME_QUICK_CONTROLS = ['Repeat', 'Skip'] as const;
export const GAME_MORE_CONTROLS = [
  'Reveal answer',
  'Identify player',
  'Save game',
  'Stop host speaking',
  'Settings',
  'Home',
  'Event log',
] as const;

export function gameControlLabels(): string[] {
  return [...GAME_HEADER_CONTROLS, ...GAME_QUICK_CONTROLS, ...GAME_MORE_CONTROLS];
}

export function hasDuplicateGameControls(): boolean {
  const labels = gameControlLabels();
  return new Set(labels).size !== labels.length;
}
