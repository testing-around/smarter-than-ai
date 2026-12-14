import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SETTINGS } from '../services/storage';
import { MemoryStore, createGameSessionStore } from '../services/gameSessionStore';
import type { Player, QuestionAttempt } from '../types';
import { createGameSession, migrateSession } from './gameSession';
import { decideAttemptOutcome } from './attemptEngine';
import {
  applyEveryoneScores,
  attributeEveryoneAttempt,
  everyoneAnswerShouldWaitForHost,
  everyoneChoicesOpen,
  everyoneListeningReady,
  everyoneTurnBanner,
  everyoneTurnSeconds,
  fisherYates,
  isPermutation,
  lockEveryoneTurn,
  nextUnansweredIndex,
  placeLabel,
  pointsForRecordedAttempt,
  revealEveryoneRound,
  shouldAutoResolveOnTimeout,
  shuffleAnswerOrder,
  ttsFailSafeMs,
  turnAnnouncement,
} from './everyoneAnswers';

const daniel: Player = { id: 'daniel', name: 'Daniel', emoji: '🧠', score: 0, enrolled: true };
const dorian: Player = { id: 'dorian', name: 'Dorian', emoji: '🦖', score: 4, enrolled: true };
const delissa: Player = { id: 'delissa', name: 'Delissa', emoji: '🌙', score: 2, enrolled: true };

describe('everyone answers scoring', () => {
  it('awards +1 only for a correct answer', () => {
    const next = applyEveryoneScores(
      [daniel, dorian, delissa],
      [
        { playerId: 'daniel', correct: true, answered: true },
        { playerId: 'dorian', correct: false, answered: true },
        { playerId: 'delissa', correct: true, answered: false },
      ],
    );
    assert.deepEqual(
      next.map((player) => player.score),
      [1, 4, 2],
    );
  });

  it('never subtracts for a wrong or blank answer', () => {
    const next = applyEveryoneScores(
      [daniel, dorian, delissa],
      [
        { playerId: 'daniel', correct: false, answered: true },
        { playerId: 'dorian', correct: false, answered: false },
      ],
    );
    assert.deepEqual(
      next.map((player) => player.score),
      [0, 4, 2],
    );
    assert.ok(next.every((player, index) => player.score >= [daniel, dorian, delissa][index]!.score));
  });

  it('scores a full round from locked attempts and leaves blanks at +0', () => {
    const { reveals, players } = revealEveryoneRound(
      [daniel, dorian, delissa],
      [
        {
          playerId: 'daniel',
          choiceIndex: 1,
          isCorrect: true,
          inputSource: 'voice',
        },
        {
          playerId: 'dorian',
          choiceIndex: 0,
          isCorrect: false,
          inputSource: 'tap',
        },
      ],
    );
    assert.equal(reveals.find((row) => row.playerId === 'daniel')?.points, 1);
    assert.equal(reveals.find((row) => row.playerId === 'dorian')?.points, 0);
    assert.equal(reveals.find((row) => row.playerId === 'dorian')?.correct, false);
    assert.equal(reveals.find((row) => row.playerId === 'delissa')?.answered, false);
    assert.equal(reveals.find((row) => row.playerId === 'delissa')?.points, 0);
    assert.deepEqual(
      players.map((player) => player.score),
      [1, 4, 2],
    );
  });

  it('does not award points for host speech', () => {
    assert.equal(pointsForRecordedAttempt(null), 0);
    assert.equal(
      pointsForRecordedAttempt({ isCorrect: true, inputSource: 'tts' }),
      0,
    );
    assert.equal(
      pointsForRecordedAttempt({ isCorrect: true, inputSource: 'host' }),
      0,
    );
    assert.equal(
      pointsForRecordedAttempt({ isCorrect: false, inputSource: 'voice' }),
      0,
    );
    assert.equal(
      pointsForRecordedAttempt({ isCorrect: true, inputSource: 'voice' }),
      1,
    );
  });

  it('keeps a classic wrong answer from ending the question', () => {
    const outcome = decideAttemptOutcome({
      player: daniel,
      source: 'voice',
      timedOut: false,
      correct: false,
    });
    assert.equal(outcome.action, 'stay_live');
    assert.equal(outcome.reason, 'wrong');
  });
});

describe('everyone answers shuffle', () => {
  it('runs a Fisher-Yates permutation', () => {
    const draws: number[] = [];
    const random = () => {
      draws.push(0);
      return 0;
    };
    assert.deepEqual(fisherYates(['a', 'b', 'c', 'd'], random), ['b', 'c', 'd', 'a']);
    assert.equal(draws.length, 3);
  });

  it('returns a permutation and does not repeat the first player when n is 2 or more', () => {
    const ids = ['daniel', 'dorian', 'delissa', 'damian', 'guest'];
    const previous = 'daniel';
    for (let trial = 0; trial < 200; trial += 1) {
      const order = shuffleAnswerOrder(ids, previous);
      assert.equal(isPermutation(ids, order), true);
      assert.notEqual(order[0], previous);
    }
  });

  it('swaps a repeated first player off the front and still returns a permutation', () => {
    const random = () => 0;
    const order = shuffleAnswerOrder(['a', 'b', 'c', 'd'], 'b', random);
    assert.equal(isPermutation(['a', 'b', 'c', 'd'], order), true);
    assert.notEqual(order[0], 'b');
    assert.deepEqual(shuffleAnswerOrder(['a', 'b', 'c', 'd'], null, () => 0), ['b', 'c', 'd', 'a']);
  });

  it('allows the only player to go first again', () => {
    assert.deepEqual(shuffleAnswerOrder(['daniel'], 'daniel', () => 0), ['daniel']);
    assert.deepEqual(shuffleAnswerOrder([], 'daniel'), []);
  });

  it('announces the spoken place and shows 1st, 2nd, 3rd on screen', () => {
    assert.equal(turnAnnouncement('Damian', 0), "Damian, you're first.");
    assert.equal(turnAnnouncement('Dorian', 1), "Dorian, you're second.");
    assert.equal(turnAnnouncement('Delissa', 2), "Delissa, you're third.");
    assert.equal(placeLabel(0), '1st');
    assert.equal(placeLabel(1), '2nd');
    assert.equal(placeLabel(2), '3rd');
    assert.equal(placeLabel(3), '4th');
    assert.equal(placeLabel(4), '5th');
    assert.equal(placeLabel(10), '11th');
    assert.equal(placeLabel(20), '21st');
  });

  it('opens listening only after host TTS finishes', () => {
    assert.equal(everyoneListeningReady('done'), true);
    assert.equal(everyoneListeningReady('stopped'), false);
    assert.equal(everyoneListeningReady('error'), false);
    assert.equal(everyoneListeningReady('unavailable'), false);
  });
});

describe('everyone answers turns', () => {
  it('defaults an unsure voice to the active turn instead of blocking on Who said that', () => {
    assert.deepEqual(
      attributeEveryoneAttempt({
        activePlayerId: 'daniel',
        identifiedPlayerId: null,
        confident: false,
        source: 'tap',
      }),
      { playerId: 'daniel', askWho: false },
    );
    assert.deepEqual(
      attributeEveryoneAttempt({
        activePlayerId: 'daniel',
        identifiedPlayerId: 'dorian',
        confident: true,
        source: 'voice',
      }),
      { playerId: 'dorian', askWho: false },
    );
    assert.deepEqual(
      attributeEveryoneAttempt({
        activePlayerId: 'daniel',
        identifiedPlayerId: null,
        confident: false,
        source: 'voice',
      }),
      { playerId: 'daniel', askWho: false },
    );
  });

  it('does not wait for Who said that on an in-turn tap or a single voice', () => {
    assert.equal(
      everyoneAnswerShouldWaitForHost({
        source: 'tap',
        overlap: 'SINGLE',
        activePlayerId: 'daniel',
      }),
      false,
    );
    assert.equal(
      everyoneAnswerShouldWaitForHost({
        source: 'voice',
        overlap: 'SINGLE',
        activePlayerId: 'daniel',
      }),
      false,
    );
    assert.equal(
      everyoneAnswerShouldWaitForHost({
        source: 'voice',
        overlap: 'MULTIPLE_SPEAKERS',
        activePlayerId: 'daniel',
      }),
      true,
    );
  });

  it('locks the first player and moves the turn to the next player', () => {
    const names = {
      amy: 'Amy',
      ben: 'Ben',
      cam: 'Cam',
      dee: 'Dee',
      eve: 'Eve',
    };
    let state = {
      order: ['amy', 'ben', 'cam', 'dee', 'eve'],
      turnIndex: 0,
      lockedIds: [] as string[],
    };

    const firstTap = lockEveryoneTurn(state, { playerId: 'amy', names });
    assert.equal(firstTap.rejected, false);
    assert.equal(firstTap.lockedPlayerId, 'amy');
    assert.equal(firstTap.state.turnIndex, 1);
    assert.deepEqual(firstTap.state.lockedIds, ['amy']);
    assert.equal(firstTap.readyToSubmit, false);
    assert.equal(firstTap.listenAfterSpeech, true);
    assert.equal(firstTap.announcement, "Amy is locked in. Ben, you're second.");
    assert.equal(/wrong|correct/i.test(firstTap.announcement ?? ''), false);

    const secondVoice = lockEveryoneTurn(firstTap.state, { playerId: 'ben', names });
    assert.equal(secondVoice.lockedPlayerId, 'ben');
    assert.equal(secondVoice.state.turnIndex, 2);
    assert.equal(secondVoice.listenAfterSpeech, true);
    assert.equal(secondVoice.announcement, "Ben is locked in. Cam, you're third.");
    state = secondVoice.state;

    for (const id of ['cam', 'dee'] as const) {
      const step = lockEveryoneTurn(state, { playerId: id, names });
      assert.equal(step.rejected, false);
      assert.equal(step.listenAfterSpeech, true);
      state = step.state;
    }

    const last = lockEveryoneTurn(state, { playerId: 'eve', names });
    assert.equal(last.readyToSubmit, true);
    assert.equal(last.listenAfterSpeech, false);
    assert.equal(last.announcement, 'Eve is locked in. Tap Submit to reveal.');
    assert.deepEqual(last.state.lockedIds, ['amy', 'ben', 'cam', 'dee', 'eve']);

    const scored = revealEveryoneRound(
      [
        { id: 'amy', name: 'Amy', score: 0 },
        { id: 'ben', name: 'Ben', score: 0 },
        { id: 'cam', name: 'Cam', score: 2 },
        { id: 'dee', name: 'Dee', score: 0 },
        { id: 'eve', name: 'Eve', score: 0 },
      ],
      [
        { playerId: 'amy', choiceIndex: 1, isCorrect: true, inputSource: 'tap' },
        { playerId: 'ben', choiceIndex: 0, isCorrect: false, inputSource: 'voice' },
        { playerId: 'cam', choiceIndex: 2, isCorrect: false, inputSource: 'tap' },
      ],
    );
    assert.deepEqual(
      scored.players.map((player) => player.score),
      [1, 0, 2, 0, 0],
    );
  });

  it('after the only player answers, the round is ready to submit and does not listen again', () => {
    const step = lockEveryoneTurn(
      { order: ['daniel'], turnIndex: 0, lockedIds: [] },
      { playerId: 'daniel', names: { daniel: 'Daniel' } },
    );
    assert.equal(step.readyToSubmit, true);
    assert.equal(step.listenAfterSpeech, false);
    assert.equal(step.state.turnIndex, 0);
  });

  it('clears a stuck announcement after a length-based deadline', () => {
    const shortLine = "Dyala, you're first.";
    const longLine = 'Question 1. Science. '.padEnd(400, 'a');
    const shortWait = ttsFailSafeMs(shortLine);
    const longWait = ttsFailSafeMs(longLine);
    assert.ok(shortWait >= 2500 && shortWait <= 8000);
    assert.ok(longWait > shortWait);
    assert.ok(longWait <= 20000);
    assert.equal(ttsFailSafeMs(''), 2500);
  });

  it('keeps choices open for the active player while the host is still announcing', () => {
    assert.equal(
      everyoneChoicesOpen({
        activePlayerId: 'dyala',
        answered: false,
        paused: false,
        identifying: false,
        roundClosed: false,
      }),
      true,
    );
    assert.equal(
      everyoneChoicesOpen({
        activePlayerId: 'dyala',
        answered: true,
        paused: false,
        identifying: false,
        roundClosed: false,
      }),
      false,
    );
    assert.equal(everyoneTurnBanner('Dyala', '🌙'), "🌙 DYALA'S TURN");
  });

  it('a host tap for the current player locks them and names the next player', () => {
    const step = lockEveryoneTurn(
      { order: ['dyala', 'daniel'], turnIndex: 0, lockedIds: [] },
      { playerId: 'dyala', names: { dyala: 'Dyala', daniel: 'Daniel' } },
    );
    assert.equal(step.lockedPlayerId, 'dyala');
    assert.equal(step.state.turnIndex, 1);
    assert.equal(step.announcement, "Dyala is locked in. Daniel, you're second.");
    assert.equal(everyoneTurnBanner('Daniel', '🧠'), "🧠 DANIEL'S TURN");
  });

  it("locks a timed-out player as no answer and advances", () => {
    const step = lockEveryoneTurn(
      { order: ['dyala', 'daniel', 'miraida'], turnIndex: 0, lockedIds: [] },
      { playerId: 'dyala', names: { dyala: 'Dyala', daniel: 'Daniel', miraida: 'Miraida' }, reason: 'timeout' },
    );
    assert.equal(step.lockedPlayerId, 'dyala');
    assert.equal(step.state.turnIndex, 1);
    assert.match(step.announcement ?? '', /Time's up/);
    assert.match(step.announcement ?? '', /Daniel, you're second/);
    const scored = revealEveryoneRound(
      [
        { id: 'dyala', name: 'Dyala', score: 0 },
        { id: 'daniel', name: 'Daniel', score: 3 },
      ],
      [{ playerId: 'dyala', choiceIndex: null, isCorrect: false, inputSource: 'timeout' }],
    );
    assert.equal(scored.reveals[0]?.points, 0);
    assert.equal(scored.players[0]?.score, 0);
    assert.equal(scored.players[1]?.score, 3);
    assert.equal(everyoneTurnSeconds(undefined), 20);
    assert.equal(everyoneTurnSeconds(15), 15);
    assert.equal(everyoneTurnSeconds(12), 20);
  });

  it('does not end an Everyone Answers round when the timer hits zero', () => {
    assert.equal(shouldAutoResolveOnTimeout('everyone'), false);
    assert.equal(shouldAutoResolveOnTimeout('shout'), true);
    assert.equal(shouldAutoResolveOnTimeout('buzz'), true);
    assert.equal(shouldAutoResolveOnTimeout('turn'), true);
  });

  it('advances to the next player who has not answered', () => {
    const order = ['daniel', 'dorian', 'delissa'];
    assert.equal(nextUnansweredIndex(order, new Set(['daniel']), 0, 'daniel'), 1);
    assert.equal(nextUnansweredIndex(order, new Set(['dorian']), 0, 'dorian'), 0);
    assert.equal(
      nextUnansweredIndex(order, new Set(['daniel', 'dorian', 'delissa']), 1, 'dorian'),
      null,
    );
  });
});

describe('everyone answers save and load', () => {
  it('loads an old save that has no everyone-answers fields', () => {
    const legacy = {
      id: 'legacy-1',
      name: 'Family night',
      status: 'in_progress',
      createdAt: 10,
      updatedAt: 20,
      settings: { ...DEFAULT_SETTINGS, answerMode: 'shout' as const },
      players: [{ ...daniel, score: 12 }, dorian],
      questionOrder: ['q-water', 'q-mars'],
      remainingQuestionIds: ['q-mars'],
      questionNumber: 1,
      questionTotal: 10,
      currentQuestionId: 'q-water',
      questionAttempts: [
        {
          questionId: 'q-water',
          playerId: 'daniel',
          playerName: 'Daniel',
          answer: 'Evaporation',
          answerChoice: 0,
          isCorrect: false,
          timestamp: 1,
          responseTimeMs: 800,
          inputSource: 'voice',
          speakerConfidence: 0.8,
          attemptNumber: 1,
        },
      ],
      lockoutPlayerIds: ['daniel'],
      results: [],
    };
    const loaded = migrateSession(legacy);
    assert.ok(loaded);
    assert.equal(loaded?.settings.answerMode, 'shout');
    assert.equal(loaded?.players.find((player) => player.id === 'daniel')?.score, 12);
    assert.equal(loaded?.questionAttempts[0]?.answer, 'Evaporation');
    assert.equal(loaded?.questionAttempts[0]?.isCorrect, false);
    assert.deepEqual(loaded?.lockoutPlayerIds, ['daniel']);
    assert.deepEqual(loaded?.answerOrder, []);
    assert.equal(loaded?.everyoneTurnIndex, 0);
    assert.equal(loaded?.previousFirstPlayerId, null);
    assert.equal(loaded?.saveVersion, 1);
  });

  it('round-trips an everyone-answers session through the existing save store', async () => {
    const store = createGameSessionStore(new MemoryStore());
    const session = createGameSession({
      settings: { ...DEFAULT_SETTINGS, answerMode: 'everyone' },
      players: [daniel, dorian, delissa],
      questionOrder: ['q-water', 'q-mars'],
      remainingQuestionIds: ['q-mars'],
      currentQuestionId: 'q-water',
      questionNumber: 2,
      now: 50,
    });
    const attempt: QuestionAttempt = {
      questionId: 'q-water',
      playerId: 'dorian',
      playerName: 'Dorian',
      answer: 'Condensation',
      answerChoice: 1,
      isCorrect: true,
      timestamp: 5,
      responseTimeMs: 400,
      inputSource: 'tap',
      speakerConfidence: null,
      attemptNumber: 1,
    };
    const saved = await store.saveSession({
      ...session,
      id: 'everyone-1',
      answerOrder: ['delissa', 'daniel', 'dorian'],
      everyoneTurnIndex: 1,
      previousFirstPlayerId: 'dorian',
      questionAttempts: [attempt],
      players: [
        { ...daniel, score: 1 },
        { ...dorian, score: 4 },
        delissa,
      ],
    });
    const loaded = await store.loadSession(saved.id);
    assert.ok(loaded);
    assert.equal(loaded?.settings.answerMode, 'everyone');
    assert.deepEqual(loaded?.answerOrder, ['delissa', 'daniel', 'dorian']);
    assert.equal(loaded?.everyoneTurnIndex, 1);
    assert.equal(loaded?.previousFirstPlayerId, 'dorian');
    assert.equal(loaded?.questionAttempts[0]?.playerId, 'dorian');
    assert.equal(loaded?.questionAttempts[0]?.isCorrect, true);
    assert.equal(loaded?.players.find((player) => player.id === 'daniel')?.score, 1);
    assert.equal(loaded?.currentQuestionId, 'q-water');
    assert.equal(loaded?.questionNumber, 2);
    assert.deepEqual(loaded?.questionOrder, ['q-water', 'q-mars']);
    assert.equal(loaded?.saveVersion, 1);
  });
});
