'use strict';

const assert = require('node:assert/strict');
const { describe, it, before, after } = require('node:test');
const { WebSocket } = require('ws');
const { createRoomServer } = require('./index');

function waitFor(socket, predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for message')), timeoutMs);
    const onMessage = (raw) => {
      const msg = JSON.parse(String(raw));
      if (predicate(msg)) {
        clearTimeout(timer);
        socket.off('message', onMessage);
        resolve(msg);
      }
    };
    socket.on('message', onMessage);
  });
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

describe('room server HTTP and WebSocket', () => {
  let app;
  let base;
  let wsBase;

  before(async () => {
    app = createRoomServer({ idleMs: 2 * 60 * 60 * 1000 });
    const address = await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${address.port}`;
    wsBase = `ws://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await app.close();
  });

  it('returns health with ok, rooms, and version', async () => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(typeof body.rooms, 'number');
    assert.equal(typeof body.version, 'string');
  });

  it('serves the mobile player page and a join URL with the room code', async () => {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, /Smarter Then AI/);
    assert.match(homeHtml, /Join Game/);
    const join = await fetch(`${base}/join/ABCD`);
    assert.equal(join.status, 200);
    const joinHtml = await join.text();
    assert.match(joinHtml, /value="ABCD"/);
    assert.equal(joinHtml.includes("prefill !== 'ABCD'"), false);
  });

  it('creates a room, joins two players, hides answers until reveal, and scores +1/0', async () => {
    const host = await openSocket(wsBase);
    host.send(JSON.stringify({ type: 'create_room' }));
    const created = await waitFor(host, (msg) => msg.type === 'room_created');
    assert.equal(created.code.length, 4);

    const p1 = await openSocket(wsBase);
    p1.send(JSON.stringify({ type: 'join_room', code: created.code, name: 'Damian', avatar: '🧠' }));
    const joined1 = await waitFor(p1, (msg) => msg.type === 'joined');

    const p2 = await openSocket(wsBase);
    p2.send(JSON.stringify({ type: 'join_room', code: created.code, name: 'Dorian', avatar: '🦖' }));
    await waitFor(p2, (msg) => msg.type === 'joined');

    host.send(JSON.stringify({ type: 'start_game', hostToken: created.hostToken }));
    await waitFor(p1, (msg) => msg.type === 'game_started');

    host.send(
      JSON.stringify({
        type: 'push_question',
        hostToken: created.hostToken,
        question: {
          questionId: 'q1',
          text: 'What planet is known as the Red Planet?',
          category: 'Space',
          difficulty: 2,
          choices: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
          index: 1,
          total: 5,
          countdownSeconds: 20,
          correctAnswer: 'Mars',
          correctIndex: 1,
          explanation: 'Mars looks red because of iron oxide.',
        },
      }),
    );
    const q1 = await waitFor(p1, (msg) => msg.type === 'question');
    const q2 = await waitFor(p2, (msg) => msg.type === 'question');
    assert.equal(JSON.stringify(q1).includes('correctAnswer'), false);
    assert.equal(JSON.stringify(q1).includes('iron oxide'), false);
    assert.equal(q2.question.questionId, 'q1');

    p1.send(JSON.stringify({ type: 'submit_answer', questionId: 'q1', choice: 1 }));
    const locked = await waitFor(host, (msg) => msg.type === 'player_locked');
    assert.equal(locked.playerId, joined1.playerId);
    assert.equal('choice' in locked, false);

    p1.send(JSON.stringify({ type: 'submit_answer', questionId: 'q1', choice: 0 }));
    const rejected = await waitFor(p1, (msg) => msg.type === 'error');
    assert.match(rejected.message, /already/i);

    p2.send(JSON.stringify({ type: 'submit_answer', questionId: 'q1', choice: 0 }));
    await waitFor(host, (msg) => msg.type === 'player_locked' && msg.playerId !== joined1.playerId);

    host.send(JSON.stringify({ type: 'reveal_round', hostToken: created.hostToken, questionId: 'q1' }));
    const reveal = await waitFor(p1, (msg) => msg.type === 'reveal');
    assert.equal(reveal.correctAnswer, 'Mars');
    const damian = reveal.results.find((row) => row.name === 'Damian');
    const dorian = reveal.results.find((row) => row.name === 'Dorian');
    assert.equal(damian.points, 1);
    assert.equal(dorian.points, 0);

    p1.close();
    const p1b = await openSocket(wsBase);
    p1b.send(
      JSON.stringify({
        type: 'reconnect',
        roomCode: created.code,
        playerId: joined1.playerId,
        reconnectToken: joined1.reconnectToken,
      }),
    );
    const restored = await waitFor(p1b, (msg) => msg.type === 'reconnected');
    assert.equal(restored.player.score, 1);
    assert.equal(restored.reveal.correctAnswer, 'Mars');

    host.close();
    p2.close();
    p1b.close();
  });
});
