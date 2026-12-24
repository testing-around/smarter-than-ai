import { revealEveryoneRound, type EveryoneAttemptRecord, type EveryoneReveal } from '../game/everyoneAnswers';
import { correctChoiceIndex } from '../data/questionAccess';
import type { Player, Question } from '../types';

export interface PublicQuestionPayload {
  questionId: string;
  text: string;
  category: string;
  difficulty: number | string;
  choices: string[];
  index: number;
  total: number;
  countdownSeconds: number;
}

export interface QrLockStripEntry {
  playerId: string;
  name: string;
  emoji: string;
  lockedIn: boolean;
}

export interface QrRevealPayload {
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

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function httpToWsUrl(serverUrl: string): string {
  const normalized = normalizeServerUrl(serverUrl);
  if (normalized.startsWith('https://')) {
    return `wss://${normalized.slice('https://'.length)}`;
  }
  if (normalized.startsWith('http://')) {
    return `ws://${normalized.slice('http://'.length)}`;
  }
  return normalized;
}

export function publicQuestionPayload(
  question: Question,
  index: number,
  total: number,
  countdownSeconds: number,
): PublicQuestionPayload {
  return {
    questionId: question.question_id,
    text: question.question,
    category: question.category,
    difficulty: question.difficulty,
    choices: [...question.choices],
    index,
    total,
    countdownSeconds,
  };
}

/** Host-only fields stay off the public payload. The room server stores them until reveal. */
export function hostQuestionPayload(
  question: Question,
  index: number,
  total: number,
  countdownSeconds: number,
): PublicQuestionPayload & {
  correctAnswer: string;
  correctIndex: number;
  explanation: string;
} {
  return {
    ...publicQuestionPayload(question, index, total, countdownSeconds),
    correctAnswer: question.correct_answer,
    correctIndex: correctChoiceIndex(question),
    explanation: question.explanation,
  };
}

export function applyLockNotice(
  strip: readonly QrLockStripEntry[],
  notice: { playerId: string },
): QrLockStripEntry[] {
  return strip.map((entry) =>
    entry.playerId === notice.playerId ? { ...entry, lockedIn: true } : entry,
  );
}

export function playerStatusLabel(entry: QrLockStripEntry): string {
  return entry.lockedIn ? '✓ Locked in' : '⏳ Answering';
}

export function allPlayersLocked(strip: readonly QrLockStripEntry[]): boolean {
  return strip.length > 0 && strip.every((entry) => entry.lockedIn);
}

export function scoreQrRound(
  players: readonly Player[],
  attempts: readonly EveryoneAttemptRecord[],
): { reveals: EveryoneReveal[]; players: Player[] } {
  return revealEveryoneRound(players, attempts);
}

export const ROOM_SERVER_URL_KEY = '@sta/roomServerUrl';
export const DEFAULT_ROOM_SERVER_URL = 'http://192.168.1.20:8787';
