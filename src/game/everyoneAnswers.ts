import { listeningUnlocksOnTts } from './phases';
import type { AnswerMode, AnswerSource, OverlapFlag, TtsOutcome } from '../types';

/** Everyone Answers awards a flat point. Wrong and blank answers add nothing. */
export const EVERYONE_CORRECT_POINTS = 1;

export interface EveryoneScoreInput {
  playerId: string;
  correct: boolean;
  answered: boolean;
}

export interface EveryoneAttemptRecord {
  playerId: string;
  choiceIndex: number | null;
  isCorrect: boolean;
  inputSource: AnswerSource | 'tts';
}

export interface EveryoneReveal {
  playerId: string;
  playerName: string;
  choiceIndex: number | null;
  correct: boolean;
  points: number;
  answered: boolean;
}

const SPOKEN_PLACES = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
] as const;

export function pointsForEveryoneAnswer(answer: Pick<EveryoneScoreInput, 'correct' | 'answered'>): number {
  if (!answer.answered || !answer.correct) {
    return 0;
  }
  return EVERYONE_CORRECT_POINTS;
}

/** Host speech is never an attempt. A missing record scores 0. */
export function pointsForRecordedAttempt(
  attempt: { isCorrect: boolean; inputSource: AnswerSource | 'tts' } | null | undefined,
): number {
  if (!attempt) {
    return 0;
  }
  if (attempt.inputSource === 'tts' || attempt.inputSource === 'host' || attempt.inputSource === 'skip') {
    return 0;
  }
  return attempt.isCorrect ? EVERYONE_CORRECT_POINTS : 0;
}

export function applyEveryoneScores<T extends { id: string; score: number }>(
  players: readonly T[],
  answers: readonly EveryoneScoreInput[],
): T[] {
  const byId = new Map(answers.map((answer) => [answer.playerId, answer]));
  return players.map((player) => {
    const answer = byId.get(player.id);
    const delta = answer ? pointsForEveryoneAnswer(answer) : 0;
    const score = player.score + delta;
    return { ...player, score: score < 0 ? 0 : score };
  });
}

export function revealEveryoneRound<T extends { id: string; name: string; score: number }>(
  players: readonly T[],
  attempts: readonly EveryoneAttemptRecord[],
): { reveals: EveryoneReveal[]; players: T[] } {
  const firstAttempt = new Map<string, EveryoneAttemptRecord>();
  for (const attempt of attempts) {
    if (!firstAttempt.has(attempt.playerId)) {
      firstAttempt.set(attempt.playerId, attempt);
    }
  }
  const reveals = players.map((player) => {
    const attempt = firstAttempt.get(player.id);
    const recorded =
      attempt &&
      attempt.inputSource !== 'tts' &&
      attempt.inputSource !== 'host' &&
      attempt.inputSource !== 'skip'
        ? attempt
        : undefined;
    const points = pointsForRecordedAttempt(recorded);
    return {
      playerId: player.id,
      playerName: player.name,
      choiceIndex: recorded?.choiceIndex ?? null,
      correct: Boolean(recorded?.isCorrect) && points > 0,
      points,
      answered: Boolean(recorded),
    };
  });
  const playersNext = applyEveryoneScores(
    players,
    reveals.map((row) => ({
      playerId: row.playerId,
      correct: row.correct,
      answered: row.answered,
    })),
  );
  return { reveals, players: playersNext };
}

/** In-place Fisher-Yates. `random` returns a value in [0, 1). */
export function fisherYates<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const current = copy[i];
    const swap = copy[j];
    if (current === undefined || swap === undefined) {
      continue;
    }
    copy[i] = swap;
    copy[j] = current;
  }
  return copy;
}

export function isPermutation(original: readonly string[], next: readonly string[]): boolean {
  if (original.length !== next.length) {
    return false;
  }
  const counts = new Map<string, number>();
  for (const id of original) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const id of next) {
    const left = counts.get(id);
    if (!left) {
      return false;
    }
    counts.set(id, left - 1);
  }
  return [...counts.values()].every((count) => count === 0);
}

/**
 * Shuffle answer order. When there are 2 or more players, the previous
 * question's first player is not first again.
 */
export function shuffleAnswerOrder(
  playerIds: readonly string[],
  previousFirstId: string | null,
  random: () => number = Math.random,
): string[] {
  if (playerIds.length <= 1) {
    return [...playerIds];
  }
  const order = fisherYates(playerIds, random);
  if (previousFirstId && order[0] === previousFirstId) {
    const swapAt = 1 + Math.floor(random() * (order.length - 1));
    const first = order[0];
    const other = order[swapAt];
    if (first !== undefined && other !== undefined) {
      order[0] = other;
      order[swapAt] = first;
    }
  }
  return order;
}

export function placeLabel(index: number): string {
  const place = index + 1;
  const mod100 = place % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${place}th`;
  }
  switch (place % 10) {
    case 1:
      return `${place}st`;
    case 2:
      return `${place}nd`;
    case 3:
      return `${place}rd`;
    default:
      return `${place}th`;
  }
}

export function spokenPlace(index: number): string {
  return SPOKEN_PLACES[index] ?? placeLabel(index);
}

export function turnAnnouncement(name: string, index: number): string {
  const who = name.trim() || 'Player';
  return `${who}, you're ${spokenPlace(index)}.`;
}

/** Same gate as the rest of the host: listening starts only on a real onDone. */
export function everyoneListeningReady(outcome: TtsOutcome): boolean {
  return listeningUnlocksOnTts(outcome);
}

export function attributeEveryoneAttempt(input: {
  activePlayerId: string | null;
  identifiedPlayerId: string | null;
  confident: boolean;
  source: 'tap' | 'voice' | 'claim';
}): { playerId: string | null; askWho: boolean } {
  if (input.source === 'claim' && input.identifiedPlayerId) {
    return { playerId: input.identifiedPlayerId, askWho: false };
  }
  if (input.source === 'tap') {
    return { playerId: input.activePlayerId, askWho: false };
  }
  if (input.confident && input.identifiedPlayerId) {
    return { playerId: input.identifiedPlayerId, askWho: false };
  }
  // The active turn is the default. Asking "Who said that?" only when there is nobody to default to.
  return { playerId: input.activePlayerId, askWho: !input.activePlayerId };
}

/**
 * The default host is clicker-assisted. In this mode that panel was swallowing
 * the first answer and never advancing the turn. An in-turn tap or a single
 * voice locks immediately. Who said that stays only for overlapping speakers
 * or when there is no active player to default to.
 */
export function everyoneAnswerShouldWaitForHost(input: {
  source: 'tap' | 'voice' | 'claim' | 'ai';
  overlap?: OverlapFlag;
  activePlayerId: string | null;
}): boolean {
  if (input.source !== 'voice') {
    return false;
  }
  if (input.overlap === 'MULTIPLE_SPEAKERS') {
    return true;
  }
  return !input.activePlayerId;
}

export function shouldAutoResolveOnTimeout(answerMode: AnswerMode): boolean {
  return answerMode !== 'everyone';
}

export interface EveryoneTurnState {
  order: readonly string[];
  turnIndex: number;
  lockedIds: readonly string[];
}

export interface EveryoneLockStep {
  state: EveryoneTurnState;
  rejected: boolean;
  lockedPlayerId: string | null;
  announcement: string | null;
  listenAfterSpeech: boolean;
  readyToSubmit: boolean;
}

/** Record one attributed answer and move to the next player who has not answered. */
export function lockEveryoneTurn(
  state: EveryoneTurnState,
  input: {
    playerId: string;
    names: Readonly<Record<string, string>>;
    reason?: 'answer' | 'timeout';
  },
): EveryoneLockStep {
  const playerId = input.playerId;
  if (!playerId || !state.order.includes(playerId) || state.lockedIds.includes(playerId)) {
    return {
      state,
      rejected: true,
      lockedPlayerId: null,
      announcement: null,
      listenAfterSpeech: false,
      readyToSubmit: false,
    };
  }
  const lockedIds = [...state.lockedIds, playerId];
  const next = nextUnansweredIndex(state.order, new Set(lockedIds), state.turnIndex, playerId);
  const name = input.names[playerId]?.trim() || 'Player';
  const lead = input.reason === 'timeout' ? "Time's up. " : '';
  if (next === null) {
    return {
      state: { ...state, lockedIds },
      rejected: false,
      lockedPlayerId: playerId,
      announcement:
        input.reason === 'timeout'
          ? "Time's up. Tap Submit to reveal."
          : `${name} is locked in. Tap Submit to reveal.`,
      listenAfterSpeech: false,
      readyToSubmit: true,
    };
  }
  const nextId = state.order[next] ?? '';
  const nextName = input.names[nextId]?.trim() || 'Player';
  const lockedBit = input.reason === 'timeout' ? `${name} locked in` : `${name} is locked in`;
  return {
    state: { order: state.order, turnIndex: next, lockedIds },
    rejected: false,
    lockedPlayerId: playerId,
    announcement: `${lead}${lockedBit}. ${turnAnnouncement(nextName, next)}`,
    listenAfterSpeech: true,
    readyToSubmit: false,
  };
}

/** How long to wait for expo-speech onDone before clearing the announcing state. */
export function ttsFailSafeMs(utterance: string): number {
  const chars = Math.max(utterance.trim().length, 1);
  return Math.min(20000, Math.max(2500, 1200 + chars * 70));
}

export function everyoneTurnBanner(name: string, emoji: string): string {
  const who = name.trim() || 'Player';
  return `${emoji} ${who.toUpperCase()}'S TURN`;
}

/** Choices stay tappable for the active player even while the host is still speaking. */
export function everyoneChoicesOpen(input: {
  activePlayerId: string | null;
  answered: boolean;
  paused: boolean;
  identifying: boolean;
  roundClosed: boolean;
}): boolean {
  return (
    Boolean(input.activePlayerId) &&
    !input.answered &&
    !input.paused &&
    !input.identifying &&
    !input.roundClosed
  );
}

export const EVERYONE_TURN_SECOND_OPTIONS = [10, 15, 20, 30] as const;
export type EveryoneTurnSeconds = (typeof EVERYONE_TURN_SECOND_OPTIONS)[number];

export function everyoneTurnSeconds(value: number | undefined): EveryoneTurnSeconds {
  if (value === 10 || value === 15 || value === 20 || value === 30) {
    return value;
  }
  return 20;
}

/** Next player who has not locked an answer. Null when the round is full. */
export function nextUnansweredIndex(
  order: readonly string[],
  answered: ReadonlySet<string>,
  fromIndex: number,
  lockedPlayerId: string,
): number | null {
  if (order.length === 0) {
    return null;
  }
  const start = order[fromIndex] === lockedPlayerId ? fromIndex + 1 : fromIndex;
  for (let step = 0; step < order.length; step += 1) {
    const index = (start + step) % order.length;
    const id = order[index];
    if (id && !answered.has(id)) {
      return index;
    }
  }
  return null;
}

export function everyoneRevealLine(reveals: readonly { playerName: string; correct: boolean }[]): string {
  const names = reveals.filter((row) => row.correct).map((row) => row.playerName);
  if (names.length === 0) {
    return 'No correct answers. Nobody loses a point.';
  }
  if (names.length === 1) {
    return `${names[0]} got it.`;
  }
  const last = names[names.length - 1];
  return `${names.slice(0, -1).join(', ')} and ${last} got it.`;
}

export function everyoneRosterIds(
  players: readonly { id: string }[],
  tiebreak: boolean,
  leaderIds: readonly string[],
): string[] {
  if (tiebreak && leaderIds.length > 0) {
    return players.filter((player) => leaderIds.includes(player.id)).map((player) => player.id);
  }
  return players.map((player) => player.id);
}
