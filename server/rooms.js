'use strict';

const crypto = require('node:crypto');

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEFAULT_IDLE_MS = 2 * 60 * 60 * 1000;

function randomToken() {
  return crypto.randomBytes(16).toString('hex');
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function makeCode(existing) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    for (let i = 0; i < 4; i += 1) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) {
      return code;
    }
  }
  throw new Error('Could not allocate a room code');
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    avatar: player.avatar,
    score: player.score,
    connected: player.connected,
    lockedIn: Boolean(player.answer),
  };
}

function publicQuestion(question) {
  if (!question) {
    return null;
  }
  return {
    questionId: question.questionId,
    text: question.text,
    category: question.category,
    difficulty: question.difficulty,
    choices: question.choices,
    index: question.index,
    total: question.total,
    countdownSeconds: question.countdownSeconds,
  };
}

function createRoomManager(options = {}) {
  const now = options.now ?? (() => Date.now());
  const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  const rooms = new Map();

  function touch(room) {
    room.updatedAt = now();
  }

  function getRoom(code) {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) {
      throw new Error('Room not found');
    }
    return room;
  }

  function requireHost(room, hostToken) {
    if (!hostToken || hostToken !== room.hostToken) {
      throw new Error('Host token required');
    }
  }

  function findPlayer(room, playerId) {
    const player = room.players.find((entry) => entry.id === playerId);
    if (!player) {
      throw new Error('Player not found');
    }
    return player;
  }

  function createRoom() {
    const code = makeCode(rooms);
    const room = {
      code,
      hostToken: randomToken(),
      createdAt: now(),
      updatedAt: now(),
      status: 'lobby',
      players: [],
      question: null,
      reveal: null,
    };
    rooms.set(code, room);
    return { code, hostToken: room.hostToken };
  }

  function joinRoom(code, input) {
    const room = getRoom(code);
    const name = String(input?.name || '').trim() || 'Player';
    const avatar = String(input?.avatar || '🎮').trim() || '🎮';
    const player = {
      id: randomId('pl'),
      reconnectToken: randomToken(),
      name,
      avatar,
      score: 0,
      connected: true,
      answer: null,
    };
    room.players.push(player);
    touch(room);
    return {
      playerId: player.id,
      reconnectToken: player.reconnectToken,
      player: publicPlayer(player),
      players: room.players.map(publicPlayer),
      status: room.status,
    };
  }

  function reconnect(code, playerId, reconnectToken) {
    const room = getRoom(code);
    const player = findPlayer(room, playerId);
    if (player.reconnectToken !== reconnectToken) {
      throw new Error('Reconnect token rejected');
    }
    player.connected = true;
    touch(room);
    return {
      playerId: player.id,
      reconnectToken: player.reconnectToken,
      player: publicPlayer(player),
      players: room.players.map(publicPlayer),
      status: room.status,
      question: publicQuestion(room.question),
      lockedIn: Boolean(player.answer),
      reveal: room.reveal,
    };
  }

  function markDisconnected(code, playerId) {
    const room = getRoom(code);
    const player = room.players.find((entry) => entry.id === playerId);
    if (player) {
      player.connected = false;
      touch(room);
    }
  }

  function startGame(code, hostToken) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    room.status = 'playing';
    room.question = null;
    room.reveal = null;
    for (const player of room.players) {
      player.answer = null;
    }
    touch(room);
    return hostSnapshot(code, hostToken);
  }

  function pushQuestion(code, hostToken, payload) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    const choices = Array.isArray(payload?.choices) ? payload.choices.map(String) : [];
    room.question = {
      questionId: String(payload.questionId),
      text: String(payload.text || ''),
      category: String(payload.category || ''),
      difficulty: payload.difficulty ?? '',
      choices,
      index: Number(payload.index) || 1,
      total: Number(payload.total) || 1,
      countdownSeconds: Number(payload.countdownSeconds) || 20,
      correctAnswer: String(payload.correctAnswer || ''),
      correctIndex:
        typeof payload.correctIndex === 'number'
          ? payload.correctIndex
          : choices.findIndex(
              (choice) => choice.trim().toLowerCase() === String(payload.correctAnswer || '').trim().toLowerCase(),
            ),
      explanation: String(payload.explanation || ''),
    };
    room.reveal = null;
    room.status = 'question';
    for (const player of room.players) {
      player.answer = null;
    }
    touch(room);
    return publicQuestion(room.question);
  }

  function submitAnswer(code, playerId, reconnectToken, payload) {
    const room = getRoom(code);
    const player = findPlayer(room, playerId);
    if (player.reconnectToken !== reconnectToken) {
      throw new Error('Reconnect token rejected');
    }
    if (!room.question || room.question.questionId !== payload?.questionId) {
      return { ok: false, message: 'No live question' };
    }
    if (room.reveal) {
      return { ok: false, message: 'Round already revealed' };
    }
    if (player.answer) {
      return { ok: false, message: 'Answer already locked in' };
    }
    const choice = Number(payload.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice >= room.question.choices.length) {
      return { ok: false, message: 'Pick A, B, C, or D' };
    }
    player.answer = {
      questionId: room.question.questionId,
      choice,
      submittedAt: now(),
    };
    touch(room);
    return {
      ok: true,
      hostNotice: {
        type: 'player_locked',
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
      },
    };
  }

  function collectAnswers(code, hostToken, questionId) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    return {
      questionId,
      answers: room.players
        .filter((player) => player.answer && player.answer.questionId === questionId)
        .map((player) => ({
          playerId: player.id,
          name: player.name,
          choice: player.answer.choice,
          submittedAt: player.answer.submittedAt,
        })),
    };
  }

  function revealRound(code, hostToken, payload) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    if (!room.question || room.question.questionId !== payload?.questionId) {
      throw new Error('No live question to reveal');
    }
    const question = room.question;
    const results = room.players.map((player) => {
      const answered = Boolean(player.answer && player.answer.questionId === question.questionId);
      const choice = answered ? player.answer.choice : null;
      const correct = answered && choice === question.correctIndex;
      const points = correct ? 1 : 0;
      player.score += points;
      return {
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        choiceIndex: choice,
        choiceText: choice === null ? null : question.choices[choice] ?? null,
        correct,
        points,
        answered,
      };
    });
    room.reveal = {
      questionId: question.questionId,
      correctAnswer: question.correctAnswer,
      correctIndex: question.correctIndex,
      explanation: question.explanation,
      results,
      scoreboard: room.players
        .map((player) => ({
          playerId: player.id,
          name: player.name,
          avatar: player.avatar,
          score: player.score,
        }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
    };
    room.status = 'reveal';
    touch(room);
    return room.reveal;
  }

  function nextQuestion(code, hostToken) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    room.question = null;
    room.reveal = null;
    room.status = 'playing';
    for (const player of room.players) {
      player.answer = null;
    }
    touch(room);
    return { status: room.status };
  }

  function endGame(code, hostToken) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    room.status = 'ended';
    room.reveal = room.reveal;
    touch(room);
    return {
      status: 'ended',
      scoreboard: room.players
        .map((player) => ({
          playerId: player.id,
          name: player.name,
          avatar: player.avatar,
          score: player.score,
        }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
    };
  }

  function kickPlayer(code, hostToken, playerId) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    room.players = room.players.filter((player) => player.id !== playerId);
    touch(room);
    return hostSnapshot(code, hostToken);
  }

  function hostSnapshot(code, hostToken) {
    const room = getRoom(code);
    requireHost(room, hostToken);
    return {
      code: room.code,
      status: room.status,
      players: room.players.map(publicPlayer),
      question: publicQuestion(room.question),
      reveal: room.reveal,
    };
  }

  function playerSnapshot(code, playerId) {
    const room = getRoom(code);
    const player = findPlayer(room, playerId);
    return {
      code: room.code,
      status: room.status,
      player: publicPlayer(player),
      players: room.players.map(publicPlayer),
      question: publicQuestion(room.question),
      lockedIn: Boolean(player.answer),
      reveal: room.reveal,
    };
  }

  function cleanupIdle() {
    const cutoff = now() - idleMs;
    for (const [code, room] of rooms) {
      if (room.updatedAt <= cutoff) {
        rooms.delete(code);
      }
    }
  }

  function roomCount() {
    return rooms.size;
  }

  function getRoomUnsafe(code) {
    return rooms.get(String(code || '').toUpperCase()) ?? null;
  }

  return {
    createRoom,
    joinRoom,
    reconnect,
    markDisconnected,
    startGame,
    pushQuestion,
    submitAnswer,
    collectAnswers,
    revealRound,
    nextQuestion,
    endGame,
    kickPlayer,
    hostSnapshot,
    playerSnapshot,
    cleanupIdle,
    roomCount,
    getRoomUnsafe,
  };
}

module.exports = {
  ROOM_CODE_ALPHABET,
  DEFAULT_IDLE_MS,
  createRoomManager,
};
