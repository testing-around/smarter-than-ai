import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  SETUP_GAME_MODE_OPTIONS,
  SETUP_QR_CREATE_ROOM_LABEL,
  SETUP_QR_SERVER_SECTION,
  SETUP_SECTION_ORDER,
  hostQrSetupPatch,
  setupSectionIndex,
} from './setupUi';

const setupSource = readFileSync(new URL('../screens/SetupScreen.tsx', import.meta.url), 'utf8');

describe('setup game mode placement', () => {
  it('puts GAME MODE first, before Players and Question Count', () => {
    assert.deepEqual([...SETUP_SECTION_ORDER], ['GAME MODE', 'PLAYERS', 'QUESTIONS', 'DIFFICULTY']);
    assert.equal(setupSectionIndex('GAME MODE') < setupSectionIndex('PLAYERS'), true);
    assert.equal(setupSectionIndex('PLAYERS') < setupSectionIndex('QUESTIONS'), true);
  });

  it('keeps every existing answer mode, including MULTI-DEVICE (QR)', () => {
    assert.deepEqual(
      SETUP_GAME_MODE_OPTIONS.map((option) => option.label),
      ['SHOUT OUT', 'BUZZ-IN', 'TURN BASED', 'EVERYONE ANSWERS', 'MULTI-DEVICE (QR)'],
    );
  });

  it('renders GAME MODE at the top of SetupScreen before player inputs', () => {
    const renderSource = setupSource.slice(setupSource.indexOf('return ('));
    const gameModeAt = renderSource.indexOf('SETUP_SECTION_ORDER[0]');
    const playersAt = renderSource.indexOf('SETUP_SECTION_ORDER[1]');
    const questionsAt = renderSource.indexOf('SETUP_SECTION_ORDER[2]');
    const playerNameAt = renderSource.indexOf('placeholder="Player name"');
    assert.equal(gameModeAt >= 0, true);
    assert.equal(playersAt > gameModeAt, true);
    assert.equal(questionsAt > playersAt, true);
    assert.equal(playerNameAt > gameModeAt, true);
  });

  it('shows the QR room server controls immediately under Game Mode', () => {
    const renderSource = setupSource.slice(setupSource.indexOf('return ('));
    const gameModeAt = renderSource.indexOf('SETUP_SECTION_ORDER[0]');
    const serverAt = renderSource.indexOf('SETUP_QR_SERVER_SECTION');
    const createAt = renderSource.indexOf('SETUP_QR_CREATE_ROOM_LABEL');
    const questionsAt = renderSource.indexOf('SETUP_SECTION_ORDER[2]');
    assert.equal(serverAt > gameModeAt, true);
    assert.equal(createAt > serverAt, true);
    assert.equal(questionsAt > createAt, true);
    assert.equal(SETUP_QR_SERVER_SECTION, 'ROOM SERVER URL');
    assert.equal(SETUP_QR_CREATE_ROOM_LABEL, 'Create Room');
    assert.match(renderSource, /testRoomServerConnection/);
  });

  it('presets Host QR Game to multi-device mode', () => {
    assert.deepEqual(hostQrSetupPatch(), {
      answerMode: 'qr',
      beatTheAi: false,
      voiceEnabled: false,
    });
  });
});
