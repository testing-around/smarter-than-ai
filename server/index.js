'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const { createRoomManager, DEFAULT_IDLE_MS } = require('./rooms');

const VERSION = require('./package.json').version;
const PLAYER_HTML = fs.readFileSync(path.join(__dirname, 'player.html'), 'utf8');

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    ...corsHeaders(),
    ...headers,
  });
  res.end(payload);
}

function playerPage(code) {
  const safe = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  return PLAYER_HTML.replaceAll('__ROOM_CODE__', safe);
}

function listLanAddresses() {
  const lan = [];
  const tailscale = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) {
        continue;
      }
      if (entry.address.startsWith('100.')) {
        tailscale.push(entry.address);
      } else {
        lan.push(entry.address);
      }
    }
  }
  return { lan, tailscale };
}

function createRoomServer(options = {}) {
  const rooms = createRoomManager({
    idleMs: options.idleMs ?? DEFAULT_IDLE_MS,
    now: options.now,
  });
  const sockets = new Map();

  function remember(socket, meta) {
    sockets.set(socket, { ...(sockets.get(socket) || {}), ...meta });
  }

  function sendJson(socket, payload) {
    if (socket && socket.readyState === 1) {
      socket.send(JSON.stringify(payload));
    }
  }

  function roomSockets(code) {
    const list = [];
    for (const [socket, meta] of sockets) {
      if (meta.code === code) {
        list.push({ socket, meta });
      }
    }
    return list;
  }

  function broadcast(code, payload, filter) {
    for (const { socket, meta } of roomSockets(code)) {
      if (!filter || filter(meta)) {
        sendJson(socket, payload);
      }
    }
  }

  function lobbyPayload(code) {
    const room = rooms.getRoomUnsafe(code);
    if (!room) {
      return null;
    }
    return {
      type: 'lobby',
      code,
      players: room.players.map((player) => ({
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        score: player.score,
        connected: player.connected,
        lockedIn: Boolean(player.answer),
      })),
    };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'OPTIONS') {
      send(res, 204, '');
      return;
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      send(res, 200, { ok: true, rooms: rooms.roomCount(), version: VERSION });
      return;
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      send(res, 200, playerPage(''));
      return;
    }
    const join = url.pathname.match(/^\/join\/([A-Za-z0-9]{4})$/);
    if (req.method === 'GET' && join) {
      send(res, 200, playerPage(join[1]));
      return;
    }
    send(res, 404, { ok: false, error: 'Not found' });
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', (socket) => {
    remember(socket, { role: null, code: null, playerId: null, reconnectToken: null, hostToken: null });

    socket.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        sendJson(socket, { type: 'error', message: 'Send JSON messages.' });
        return;
      }
      try {
        handleMessage(socket, msg);
      } catch (error) {
        sendJson(socket, { type: 'error', message: error instanceof Error ? error.message : 'Request failed' });
      }
    });

    socket.on('close', () => {
      const meta = sockets.get(socket);
      sockets.delete(socket);
      if (meta?.role === 'player' && meta.code && meta.playerId) {
        rooms.markDisconnected(meta.code, meta.playerId);
        const payload = lobbyPayload(meta.code);
        if (payload) {
          broadcast(meta.code, payload);
        }
      }
    });
  });

  function handleMessage(socket, msg) {
    const type = msg?.type;
    if (type === 'create_room') {
      const created = rooms.createRoom();
      remember(socket, { role: 'host', code: created.code, hostToken: created.hostToken });
      sendJson(socket, { type: 'room_created', code: created.code, hostToken: created.hostToken });
      return;
    }
    if (type === 'join_room') {
      const joined = rooms.joinRoom(msg.code, { name: msg.name, avatar: msg.avatar });
      const code = String(msg.code || '').toUpperCase();
      remember(socket, {
        role: 'player',
        code,
        playerId: joined.playerId,
        reconnectToken: joined.reconnectToken,
      });
      sendJson(socket, {
        type: 'joined',
        code,
        playerId: joined.playerId,
        reconnectToken: joined.reconnectToken,
        player: joined.player,
        players: joined.players,
        status: joined.status,
      });
      const payload = lobbyPayload(code);
      if (payload) {
        broadcast(code, payload);
      }
      return;
    }
    if (type === 'reconnect') {
      const restored = rooms.reconnect(msg.roomCode, msg.playerId, msg.reconnectToken);
      const code = String(msg.roomCode || '').toUpperCase();
      remember(socket, {
        role: 'player',
        code,
        playerId: restored.playerId,
        reconnectToken: restored.reconnectToken,
      });
      sendJson(socket, {
        type: 'reconnected',
        code,
        playerId: restored.playerId,
        reconnectToken: restored.reconnectToken,
        player: restored.player,
        players: restored.players,
        status: restored.status,
        question: restored.question,
        lockedIn: restored.lockedIn,
        reveal: restored.reveal,
      });
      return;
    }

    const meta = sockets.get(socket) || {};
    const code = meta.code;
    if (!code) {
      throw new Error('Join or create a room first');
    }

    if (type === 'start_game') {
      rooms.startGame(code, msg.hostToken || meta.hostToken);
      broadcast(code, { type: 'game_started', code });
      return;
    }
    if (type === 'push_question') {
      const question = rooms.pushQuestion(code, msg.hostToken || meta.hostToken, msg.question || {});
      broadcast(code, { type: 'question', question }, (entry) => entry.role === 'player');
      sendJson(socket, { type: 'question_pushed', questionId: question.questionId });
      return;
    }
    if (type === 'submit_answer') {
      const result = rooms.submitAnswer(code, meta.playerId, meta.reconnectToken, {
        questionId: msg.questionId,
        choice: msg.choice,
      });
      if (!result.ok) {
        sendJson(socket, { type: 'error', message: result.message });
        return;
      }
      sendJson(socket, { type: 'answer_locked', questionId: msg.questionId });
      broadcast(code, result.hostNotice, (entry) => entry.role === 'host');
      return;
    }
    if (type === 'reveal_round') {
      const reveal = rooms.revealRound(code, msg.hostToken || meta.hostToken, { questionId: msg.questionId });
      broadcast(code, { type: 'reveal', ...reveal });
      return;
    }
    if (type === 'next_question') {
      rooms.nextQuestion(code, msg.hostToken || meta.hostToken);
      broadcast(code, { type: 'next_question' }, (entry) => entry.role === 'player');
      return;
    }
    if (type === 'end_game') {
      const ended = rooms.endGame(code, msg.hostToken || meta.hostToken);
      broadcast(code, { type: 'game_over', scoreboard: ended.scoreboard });
      return;
    }
    if (type === 'kick_player') {
      rooms.kickPlayer(code, msg.hostToken || meta.hostToken, msg.playerId);
      for (const { socket: other, meta: otherMeta } of roomSockets(code)) {
        if (otherMeta.playerId === msg.playerId) {
          sendJson(other, { type: 'kicked' });
          other.close();
        }
      }
      const payload = lobbyPayload(code);
      if (payload) {
        broadcast(code, payload);
      }
      return;
    }
    throw new Error('Unknown message type');
  }

  const cleanupTimer = setInterval(() => rooms.cleanupIdle(), Math.min(options.idleMs ?? DEFAULT_IDLE_MS, 60_000));
  cleanupTimer.unref?.();

  function listen(port = Number(process.env.PORT) || 8787, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        const address = server.address();
        resolve(typeof address === 'object' && address ? address : { port, address: host });
      });
    });
  }

  function close() {
    clearInterval(cleanupTimer);
    for (const socket of sockets.keys()) {
      try {
        socket.terminate();
      } catch {
        // Ignore sockets that already closed.
      }
    }
    sockets.clear();
    return new Promise((resolve) => {
      wss.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return { server, wss, rooms, listen, close };
}

function printStartup(port) {
  const publicUrl = process.env.PUBLIC_URL ? String(process.env.PUBLIC_URL).replace(/\/$/, '') : '';
  const { lan, tailscale } = listLanAddresses();
  console.log('');
  console.log('Smarter Then AI room server');
  console.log(`Listening on 0.0.0.0:${port}`);
  console.log(`Health: http://127.0.0.1:${port}/health`);
  if (publicUrl) {
    console.log(`Public URL: ${publicUrl}`);
  }
  for (const ip of lan) {
    console.log(`LAN: http://${ip}:${port}`);
  }
  for (const ip of tailscale) {
    console.log(`Tailscale: http://${ip}:${port}`);
  }
  if (!lan.length && !tailscale.length && !publicUrl) {
    console.log(`Local: http://127.0.0.1:${port}`);
  }
  console.log('Paste one of those URLs into the Smarter Then AI app.');
  console.log('');
}

async function main() {
  const app = createRoomServer();
  const port = Number(process.env.PORT) || 8787;
  await app.listen(port, '0.0.0.0');
  printStartup(port);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { createRoomServer, listLanAddresses };
