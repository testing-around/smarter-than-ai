import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GAME_HEADER_CONTROLS,
  GAME_MORE_CONTROLS,
  GAME_QUICK_CONTROLS,
  gameControlLabels,
  hasDuplicateGameControls,
} from './gameUi';

describe('game UI controls', () => {
  it('keeps a compact header and hides host utilities in More', () => {
    assert.deepEqual([...GAME_HEADER_CONTROLS], ['Pause', 'More']);
    assert.deepEqual([...GAME_QUICK_CONTROLS], ['Repeat', 'Skip']);
    assert.equal(GAME_MORE_CONTROLS.includes('Reveal answer'), true);
    assert.equal(GAME_MORE_CONTROLS.includes('Home'), true);
    assert.equal(GAME_MORE_CONTROLS.includes('Event log'), true);
  });

  it('does not repeat any game control label', () => {
    assert.equal(hasDuplicateGameControls(), false);
    assert.equal(new Set(gameControlLabels()).size, gameControlLabels().length);
  });
});
