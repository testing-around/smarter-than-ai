import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { HostRoomClient, testRoomServer } from './hostRoomClient';

const require = createRequire(import.meta.url);
const { createRoomServer } = require('../../server/index.js') as {
  createRoomServer: () => {
    listen: (port: number, host: string) => Promise<{ port: number }>;
    close: () => Promise<void>;
  };
};

describe('host room client', () => {
  it('tests health, creates a room, and sees a player join', async () => {
    const app = createRoomServer();
    const address = await app.listen(0, '127.0.0.1');
    const url = `http://127.0.0.1:${address.port}`;
    try {
      assert.equal(await testRoomServer(url), true);
      const host = new HostRoomClient(url);
      await host.connect();
      const created = await new Promise<{ code: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no room')), 2000);
        host.on((event) => {
          if (event.type === 'room_created') {
            clearTimeout(timer);
            resolve(event);
          }
        });
        host.createRoom();
      });
      assert.equal(created.code.length, 4);

      const joined = await new Promise<string[]>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no lobby')), 2000);
        host.on((event) => {
          if (event.type === 'lobby' && event.players.length === 1) {
            clearTimeout(timer);
            resolve(event.players.map((player) => player.name));
          }
        });
        const player = new WebSocket(url.replace('http', 'ws'));
        player.addEventListener('open', () => {
          player.send(
            JSON.stringify({
              type: 'join_room',
              code: created.code,
              name: 'Damian',
              avatar: '🧠',
            }),
          );
        });
        host.on((event) => {
          if (event.type === 'lobby') {
            player.close();
          }
        });
      });
      assert.deepEqual(joined, ['Damian']);
      host.close();
    } finally {
      await app.close();
    }
  });
});
