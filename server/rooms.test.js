'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { createRoomManager, ROOM_CODE_ALPHABET } = require('./rooms');

function manager(now = 1_000) {
  return createRoomManager({ now: () => now, idleMs: 2 * 60 * 60 * 1000 });
}

describe('room manager', () => {
  it('creates a 4-letter room code without ambiguous characters', () => {
    const rooms = manager();
    const created = rooms.createRoom();
    assert.equal(created.code.length, 4);
    assert.equal(created.code, created.code.toUpperCase());
    for (const ch of created.code) {
      assert.equal(ROOM_CODE_ALPHABET.includes(ch), true);
    }
    assert.equal(/[O0I1-9]/.test(created.code), false);
    assert.equal(typeof created.hostToken, 'string');
    assert.ok(created.hostToken.length >= 8);
  });

  it('lets multiple players join and lists them for the host', () => {
    const rooms = manager();
    const host = rooms.createRoom();
    const a = rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    const b = rooms.joinRoom(host.code, { name: 'Dorian', avatar: '🦖' });
    assert.ok(a.playerId);
    assert.ok(a.reconnectToken);
    assert.notEqual(a.playerId, b.playerId);
    const snap = rooms.hostSnapshot(host.code, host.hostToken);
    assert.deepEqual(
      snap.players.map((p) => p.name),
      ['Damian', 'Dorian'],
    );
  });

  it('does not leak the correct answer in a pushed question', () => {
    const rooms = manager();
    const host = rooms.createRoom();
    rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    rooms.startGame(host.code, host.hostToken);
    rooms.pushQuestion(host.code, host.hostToken, {
      questionId: 'q1',
      text: 'What planet is known as the Red Planet?',
      category: 'Space',
      difficulty: 2,
      choices: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
      index: 1,
      total: 5,
      countdownSeconds: 20,
      correctAnswer: 'Mars',
      explanation: 'Mars looks red because of iron oxide.',
    });
    const playerView = rooms.playerSnapshot(host.code, rooms.hostSnapshot(host.code, host.hostToken).players[0].id);
    const encoded = JSON.stringify(playerView);
    assert.equal(encoded.includes('correctAnswer'), false);
    assert.equal(encoded.includes('Mars looks red'), false);
    assert.equal(playerView.question.text.includes('Red Planet'), true);
    assert.equal(playerView.question.choices.length, 4);
  });

  it('records the first answer, rejects duplicates, and tells the host only that the player locked in', () => {
    const rooms = manager();
    const host = rooms.createRoom();
    const player = rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    rooms.startGame(host.code, host.hostToken);
    rooms.pushQuestion(host.code, host.hostToken, {
      questionId: 'q1',
      text: '2+2?',
      category: 'Math',
      difficulty: 1,
      choices: ['3', '4', '5', '6'],
      index: 1,
      total: 5,
      countdownSeconds: 20,
      correctAnswer: '4',
    });
    const first = rooms.submitAnswer(host.code, player.playerId, player.reconnectToken, {
      questionId: 'q1',
      choice: 1,
    });
    assert.equal(first.ok, true);
    assert.equal(first.hostNotice.type, 'player_locked');
    assert.equal(first.hostNotice.playerId, player.playerId);
    assert.equal('choice' in first.hostNotice, false);
    const dup = rooms.submitAnswer(host.code, player.playerId, player.reconnectToken, {
      questionId: 'q1',
      choice: 0,
    });
    assert.equal(dup.ok, false);
    const locked = rooms.collectAnswers(host.code, host.hostToken, 'q1');
    assert.equal(locked.answers[0].choice, 1);
  });

  it('scores +1 for right and 0 for wrong or blank on reveal', () => {
    const rooms = manager();
    const host = rooms.createRoom();
    const right = rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    const wrong = rooms.joinRoom(host.code, { name: 'Dorian', avatar: '🦖' });
    rooms.joinRoom(host.code, { name: 'Delissa', avatar: '⚡' });
    rooms.startGame(host.code, host.hostToken);
    rooms.pushQuestion(host.code, host.hostToken, {
      questionId: 'q1',
      text: '2+2?',
      category: 'Math',
      difficulty: 1,
      choices: ['3', '4', '5', '6'],
      index: 1,
      total: 5,
      countdownSeconds: 20,
      correctAnswer: '4',
      correctIndex: 1,
      explanation: 'Two plus two is four.',
    });
    rooms.submitAnswer(host.code, right.playerId, right.reconnectToken, { questionId: 'q1', choice: 1 });
    rooms.submitAnswer(host.code, wrong.playerId, wrong.reconnectToken, { questionId: 'q1', choice: 0 });
    const reveal = rooms.revealRound(host.code, host.hostToken, { questionId: 'q1' });
    const byName = Object.fromEntries(reveal.results.map((row) => [row.name, row]));
    assert.equal(byName.Damian.points, 1);
    assert.equal(byName.Damian.correct, true);
    assert.equal(byName.Dorian.points, 0);
    assert.equal(byName.Delissa.points, 0);
    assert.equal(byName.Delissa.answered, false);
    assert.equal(reveal.correctAnswer, '4');
    assert.equal(reveal.explanation, 'Two plus two is four.');
    const board = Object.fromEntries(reveal.scoreboard.map((row) => [row.name, row.score]));
    assert.equal(board.Damian, 1);
    assert.equal(board.Dorian, 0);
    assert.equal(board.Delissa, 0);
  });

  it('restores seat, score, and current question after reconnect', () => {
    const rooms = manager();
    const host = rooms.createRoom();
    const player = rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    rooms.startGame(host.code, host.hostToken);
    rooms.pushQuestion(host.code, host.hostToken, {
      questionId: 'q1',
      text: '2+2?',
      category: 'Math',
      difficulty: 1,
      choices: ['3', '4', '5', '6'],
      index: 1,
      total: 5,
      countdownSeconds: 20,
      correctAnswer: '4',
      correctIndex: 1,
      explanation: 'Two plus two is four.',
    });
    rooms.submitAnswer(host.code, player.playerId, player.reconnectToken, { questionId: 'q1', choice: 1 });
    rooms.revealRound(host.code, host.hostToken, { questionId: 'q1' });
    rooms.markDisconnected(host.code, player.playerId);
    const restored = rooms.reconnect(host.code, player.playerId, player.reconnectToken);
    assert.equal(restored.playerId, player.playerId);
    assert.equal(restored.player.name, 'Damian');
    assert.equal(restored.player.score, 1);
    assert.equal(restored.question.questionId, 'q1');
    assert.equal(restored.lockedIn, true);
    assert.equal(restored.reveal.correctAnswer, '4');
  });

  it('kicks a player and cleans idle rooms after two hours', () => {
    let now = 5_000;
    const rooms = createRoomManager({ now: () => now, idleMs: 2 * 60 * 60 * 1000 });
    const host = rooms.createRoom();
    const player = rooms.joinRoom(host.code, { name: 'Damian', avatar: '🧠' });
    rooms.kickPlayer(host.code, host.hostToken, player.playerId);
    assert.equal(rooms.hostSnapshot(host.code, host.hostToken).players.length, 0);
    now += 2 * 60 * 60 * 1000 + 1;
    rooms.cleanupIdle();
    assert.equal(rooms.roomCount(), 0);
  });
});
