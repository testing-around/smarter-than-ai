import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SETTINGS } from '../services/storage';
import { createGameSession, migrateSession } from '../game/gameSession';
import {
  allPlayersLocked,
  applyLockNotice,
  httpToWsUrl,
  normalizeServerUrl,
  playerStatusLabel,
  publicQuestionPayload,
  scoreQrRound,
} from './roomProtocol';
import type { Player, Question } from '../types';

const question: Question = {
  question_id: 'q-mars',
  category: 'Space',
  subcategory: 'Planets',
  difficulty: 2,
  grade_min: 1,
  grade_max: 4,
  question_type: 'MULTIPLE_CHOICE',
  question: 'What planet is known as the Red Planet?',
  choices: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
  correct_answer: 'Mars',
  accepted_answers: ['Mars'],
  explanation: 'Mars looks red because of iron oxide.',
  time_limit_seconds: 20,
  base_points: 100,
  speed_bonus: false,
  steal_allowed: false,
  source_verified: true,
  active: true,
  quality_score: 1,
};

const damian: Player = { id: 'p1', name: 'Damian', emoji: '🧠', score: 0, enrolled: false };
const dorian: Player = { id: 'p2', name: 'Dorian', emoji: '🦖', score: 2, enrolled: false };

describe('QR room protocol helpers', () => {
  it('normalizes a pasted server URL and builds a websocket URL', () => {
    assert.equal(normalizeServerUrl(' 192.168.1.20:8787 '), 'http://192.168.1.20:8787');
    assert.equal(normalizeServerUrl('http://192.168.1.20:8787/'), 'http://192.168.1.20:8787');
    assert.equal(httpToWsUrl('http://192.168.1.20:8787'), 'ws://192.168.1.20:8787');
    assert.equal(httpToWsUrl('https://rooms.example.com'), 'wss://rooms.example.com');
  });

  it('never puts the correct answer on a public question payload', () => {
    const payload = publicQuestionPayload(question, 1, 5, 20);
    const encoded = JSON.stringify(payload);
    assert.equal(encoded.includes('correct_answer'), false);
    assert.equal(encoded.includes('Mars looks red'), false);
    assert.equal(payload.text, question.question);
    assert.deepEqual(payload.choices, question.choices);
  });

  it('tracks lock-in without storing the hidden pick on the host strip', () => {
    const strip = applyLockNotice(
      [
        { playerId: 'p1', name: 'Damian', emoji: '🧠', lockedIn: false },
        { playerId: 'p2', name: 'Dorian', emoji: '🦖', lockedIn: false },
      ],
      { playerId: 'p1' },
    );
    assert.equal(strip[0]?.lockedIn, true);
    assert.equal(playerStatusLabel(strip[0]!), '✓ Locked in');
    assert.equal(playerStatusLabel(strip[1]!), '⏳ Answering');
    assert.equal(allPlayersLocked(strip), false);
  });

  it('scores a simultaneous QR round as +1 or 0', () => {
    const scored = scoreQrRound(
      [damian, dorian],
      [
        { playerId: 'p1', choiceIndex: 1, isCorrect: true, inputSource: 'tap' },
        { playerId: 'p2', choiceIndex: 0, isCorrect: false, inputSource: 'tap' },
      ],
    );
    assert.equal(scored.players.find((p) => p.id === 'p1')?.score, 1);
    assert.equal(scored.players.find((p) => p.id === 'p2')?.score, 2);
    assert.equal(scored.reveals.find((row) => row.playerId === 'p2')?.points, 0);
  });

  it('loads an old v1 save after the QR answer mode exists', () => {
    const session = createGameSession({
      settings: { ...DEFAULT_SETTINGS, answerMode: 'qr' },
      players: [damian],
      questionOrder: ['q-mars'],
      remainingQuestionIds: [],
      currentQuestionId: 'q-mars',
      questionNumber: 1,
    });
    const loaded = migrateSession(JSON.parse(JSON.stringify(session)));
    assert.equal(loaded?.settings.answerMode, 'qr');
    const legacy = migrateSession({
      id: 'gs_old',
      settings: { ...DEFAULT_SETTINGS, answerMode: 'shout' },
      questionOrder: ['q-mars'],
    });
    assert.equal(legacy?.settings.answerMode, 'shout');
    assert.equal(legacy?.saveVersion, 1);
  });
});
