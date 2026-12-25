import { httpToWsUrl, normalizeServerUrl, type PublicQuestionPayload } from './roomProtocol';

export interface RoomPlayer {
  id: string;
  name: string;
  avatar: string;
  score: number;
  connected: boolean;
  lockedIn: boolean;
}

export type HostRoomEvent =
  | { type: 'room_created'; code: string; hostToken: string }
  | { type: 'lobby'; players: RoomPlayer[] }
  | { type: 'player_locked'; playerId: string; name: string; avatar?: string }
  | {
      type: 'reveal';
      questionId: string;
      correctAnswer: string;
      explanation: string;
      results: {
        playerId: string;
        name: string;
        avatar: string;
        choiceIndex: number | null;
        correct: boolean;
        points: number;
        answered: boolean;
      }[];
      scoreboard: {
        playerId: string;
        name: string;
        avatar: string;
        score: number;
      }[];
    }
  | { type: 'error'; message: string }
  | { type: 'closed' };

type Listener = (event: HostRoomEvent) => void;

export class HostRoomClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  hostToken: string | null = null;
  code: string | null = null;

  constructor(private serverUrl: string) {}

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: HostRoomEvent) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  connect(): Promise<void> {
    const url = httpToWsUrl(normalizeServerUrl(this.serverUrl));
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error('Could not reach the room server'));
      socket.onclose = () => this.emit({ type: 'closed' });
      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as HostRoomEvent & { players?: RoomPlayer[] };
          if (msg.type === 'room_created') {
            this.code = msg.code;
            this.hostToken = msg.hostToken;
          }
          this.emit(msg);
        } catch {
          this.emit({ type: 'error', message: 'Bad message from room server' });
        }
      };
    });
  }

  private send(payload: Record<string, unknown>) {
    if (!this.socket || this.socket.readyState !== 1) {
      throw new Error('Room server is not connected');
    }
    this.socket.send(JSON.stringify(payload));
  }

  createRoom() {
    this.send({ type: 'create_room' });
  }

  startGame() {
    this.send({ type: 'start_game', hostToken: this.hostToken });
  }

  pushQuestion(question: PublicQuestionPayload | (PublicQuestionPayload & {
    correctAnswer: string;
    correctIndex: number;
    explanation: string;
  })) {
    this.send({ type: 'push_question', hostToken: this.hostToken, question });
  }

  revealRound(questionId: string) {
    this.send({ type: 'reveal_round', hostToken: this.hostToken, questionId });
  }

  nextQuestion() {
    this.send({ type: 'next_question', hostToken: this.hostToken });
  }

  endGame() {
    this.send({ type: 'end_game', hostToken: this.hostToken });
  }

  kickPlayer(playerId: string) {
    this.send({ type: 'kick_player', hostToken: this.hostToken, playerId });
  }

  close() {
    this.socket?.close();
    this.socket = null;
  }
}

export class LocalPlayerClient {
  private socket: WebSocket | null = null;
  playerId: string | null = null;
  reconnectToken: string | null = null;

  constructor(
    private serverUrl: string,
    private code: string,
  ) {}

  join(name: string, avatar: string): Promise<{ playerId: string; reconnectToken: string }> {
    const url = httpToWsUrl(normalizeServerUrl(this.serverUrl));
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.onerror = () => reject(new Error('Host player could not join the room'));
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'join_room', code: this.code, name, avatar }));
      };
      socket.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as {
          type: string;
          playerId?: string;
          reconnectToken?: string;
        };
        if (msg.type === 'joined' && msg.playerId && msg.reconnectToken) {
          this.playerId = msg.playerId;
          this.reconnectToken = msg.reconnectToken;
          resolve({ playerId: msg.playerId, reconnectToken: msg.reconnectToken });
        }
      };
    });
  }

  submit(questionId: string, choice: number) {
    this.socket?.send(JSON.stringify({ type: 'submit_answer', questionId, choice }));
  }

  close() {
    this.socket?.close();
    this.socket = null;
  }
}

export async function testRoomServer(serverUrl: string): Promise<boolean> {
  const base = normalizeServerUrl(serverUrl);
  if (!base) {
    return false;
  }
  try {
    const res = await fetch(`${base}/health`);
    if (!res.ok) {
      return false;
    }
    const body = (await res.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}
