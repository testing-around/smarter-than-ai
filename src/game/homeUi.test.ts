import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { HOME_HOST_QR_LABEL, HOME_NEW_GAME_LABEL, HOME_PAST_GAMES_LABEL, HOME_PRIMARY_ACTIONS } from './homeUi';

const homeSource = readFileSync(new URL('../screens/HomeScreen.tsx', import.meta.url), 'utf8');
const contextSource = readFileSync(new URL('../context/GameContext.tsx', import.meta.url), 'utf8');

describe('home QR host action', () => {
  it('keeps Home to the existing primary actions plus Host QR Game', () => {
    assert.deepEqual([...HOME_PRIMARY_ACTIONS], ['New game', 'Host QR Game', 'Past games']);
    assert.equal(HOME_NEW_GAME_LABEL, 'New game');
    assert.equal(HOME_HOST_QR_LABEL, 'Host QR Game');
    assert.equal(HOME_PAST_GAMES_LABEL, 'Past games');
  });

  it('exposes Host QR Game on HomeScreen right under New game', () => {
    assert.match(homeSource, /HOME_HOST_QR_LABEL/);
    assert.match(homeSource, /goHostQr/);
    const renderSource = homeSource.slice(homeSource.indexOf('return ('));
    const newGameAt = renderSource.indexOf('HOME_NEW_GAME_LABEL');
    const hostQrAt = renderSource.indexOf('HOME_HOST_QR_LABEL');
    const pastGamesAt = renderSource.indexOf('HOME_PAST_GAMES_LABEL');
    assert.equal(newGameAt >= 0, true);
    assert.equal(hostQrAt > newGameAt, true);
    assert.equal(pastGamesAt > hostQrAt, true);
  });

  it('adds goHostQr in GameContext so Setup opens already in QR mode', () => {
    assert.match(contextSource, /goHostQr/);
    assert.match(contextSource, /hostQrSetupPatch/);
  });
});
