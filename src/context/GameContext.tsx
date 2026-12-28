import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import type { ClickerWho } from '../components/ClickerPanel';
import { APP_TAGLINE } from '../branding';
import { QUESTIONS } from '../data/bank';
import { AI_PLAYER, FAMILY_PLAYERS, createPlayer } from '../data/players';
import { correctChoiceIndex, isBossQuestion } from '../data/questionAccess';
import { isEarlyAnswerArmed, isEarlyShoutArmed, isEarlyTapArmed } from '../game/earlyShout';
import {
  hostCorrectLine,
  hostTieLine,
  hostWrongReaction,
  resetPersonalityHistory,
} from '../game/hostPersonality';
import { detectLeaders, isPlayerInTiebreak, tieAnnouncement } from '../game/tieDetection';
import { evaluateMatchEnd } from '../game/winConditions';
import { neverRandomWinner, pickWinnerLine } from '../game/winnerEngine';
import {
  LISTEN_BUFFER_MS,
  createAttempt,
  decideAttemptOutcome,
  isPlayerLockedOut,
  lockoutsAfterWrong,
  resetLockouts,
} from '../game/attemptEngine';
import {
  attributeEveryoneAttempt,
  everyoneAnswerShouldWaitForHost,
  everyoneListeningReady,
  everyoneRevealLine,
  everyoneRosterIds,
  everyoneTurnSeconds,
  lockEveryoneTurn,
  nextUnansweredIndex,
  revealEveryoneRound,
  shouldAutoResolveOnTimeout,
  shuffleAnswerOrder,
  ttsFailSafeMs,
  turnAnnouncement,
} from '../game/everyoneAnswers';
import { createGameSession, GAME_SESSION_SAVE_VERSION, isResumable } from '../game/gameSession';
import { hostQrSetupPatch } from '../game/setupUi';
import {
  bannerFor,
  canAcceptAnswers,
  canStartListening,
  isWaitingForAnswers,
} from '../game/phases';
import { createQuestionSessionId, isLiveSession } from '../game/session';
import {
  evaluateTranscript,
  isContestantInterrupt,
  judgeChoice,
  whoSaidPrompt,
} from '../services/answerJudgeEngine';
import { buildVoiceProfile, canMarkVoiceReady } from '../game/enrollmentMachine';
import {
  SPEAKER_AUTO_THRESHOLD,
  guessSpeaker,
  shouldAskWhoSaidThat,
} from '../services/speakerMatch';
import {
  loadVoiceProfiles,
  profileForPlayer,
  removeProfile,
  saveVoiceProfiles,
  upsertProfile,
} from '../services/voiceProfiles';
import { appendGameEvent, createGameEvent } from '../services/gameEventLog';
import { buildQuestionUtterance, speakQuestion } from '../services/hostQuestionEngine';
import { closePlayerMic, startPlayerListening } from '../services/playerListeningEngine';
import {
  nextAdaptiveDifficulty,
  pickDeck,
  questionById,
  takeMatching,
} from '../services/questionBank';
import { gameSessionStore } from '../services/gameSessionStore';
import { scoreForAnswer } from '../services/scoring';
import {
  DEFAULT_SETTINGS,
  loadPersisted,
  mergeLeaderboard,
  saveLeaderboard,
  savePlayers,
  saveSettings,
} from '../services/storage';
import { configureHostVoice, hostCopy, hostSay, stopHostVoice } from '../services/tts';
import { shuffle } from '../utils/shuffle';
import { warmHostVoice } from '../services/hostVoice';
import { checkVoiceAvailable } from '../services/voice';
import { HostRoomClient, LocalPlayerClient, testRoomServer } from '../multiDevice/hostRoomClient';
import {
  allPlayersLocked,
  applyLockNotice,
  DEFAULT_ROOM_SERVER_URL,
  hostQuestionPayload,
  normalizeServerUrl,
  type QrLockStripEntry,
  type QrRevealPayload,
} from '../multiDevice/roomProtocol';
import { joinUrlForRoom } from '../qr/qrMatrix';
import { loadRoomServerUrl, saveRoomServerUrl } from '../services/roomServerStorage';
import type { RoomPlayer } from '../multiDevice/hostRoomClient';
import type {
  AnswerMode,
  AnswerSource,
  GameDifficulty,
  GameEvent,
  GameEventType,
  GameSession,
  GameSessionSummary,
  GameSettings,
  LeaderboardRow,
  PendingAnswer,
  PhaseBannerId,
  Player,
  Question,
  QuestionAttempt,
  QuestionDifficulty,
  QuickModeId,
  RoundPhase,
  RoundResult,
  ScreenName,
  EnrollmentSample,
  VoiceProfile,
  VoiceStatus,
  WhoSaidThat,
} from '../types';

const QUICK_MODES: Record<
  QuickModeId,
  Partial<GameSettings> & { beatTheAi: boolean }
> = {
  family: {
    questionCount: 10,
    answerMode: 'shout',
    difficulty: 'adaptive',
    timerSeconds: 15,
    beatTheAi: false,
    earlyShoutOut: true,
    earlyTapIn: true,
  },
  lightning: {
    questionCount: 5,
    answerMode: 'shout',
    difficulty: 'easy',
    timerSeconds: 8,
    beatTheAi: false,
    earlyShoutOut: true,
    earlyTapIn: true,
  },
  beatAi: {
    questionCount: 10,
    answerMode: 'shout',
    difficulty: 'adaptive',
    timerSeconds: 15,
    beatTheAi: true,
    earlyShoutOut: true,
    earlyTapIn: true,
  },
  grade: {
    questionCount: 10,
    answerMode: 'turn',
    difficulty: 'hard',
    timerSeconds: 20,
    beatTheAi: false,
    earlyShoutOut: false,
    earlyTapIn: false,
    wrongAnswerLockout: true,
  },
};

const FEEDBACK_PAUSE_MS = 700;

interface GameContextValue {
  screen: ScreenName;
  players: Player[];
  settings: GameSettings;
  leaderboard: LeaderboardRow[];
  voice: VoiceStatus;
  hostLine: string;
  transcript: string;
  listening: boolean;
  current: Question | null;
  questionNumber: number;
  questionTotal: number;
  timeLeft: number;
  locked: boolean;
  isBoss: boolean;
  multiplier: number;
  buzzedPlayerId: string | null;
  turnPlayerId: string | null;
  whoSaidThat: WhoSaidThat | null;
  lastResult: RoundResult | null;
  results: RoundResult[];
  hydrated: boolean;
  phase: RoundPhase;
  banner: PhaseBannerId;
  sessionId: string;
  hostSpeaking: boolean;
  pendingAnswer: PendingAnswer | null;
  clickerOpen: boolean;
  clickerWho: ClickerWho | null;
  clickerCorrect: boolean | null;
  paused: boolean;
  canAdvance: boolean;
  eventLog: GameEvent[];
  ttsFailed: boolean;
  interruptAlert: boolean;
  questionAttempts: QuestionAttempt[];
  answerOrder: string[];
  lockoutPlayerIds: string[];
  wrongOverlay: QuestionAttempt | null;
  resumeCountdown: number | null;
  sessionSummaries: GameSessionSummary[];
  activeSessionSummary: GameSessionSummary | null;
  crashRecovery: GameSessionSummary | null;
  goHome: () => void;
  goSetup: () => void;
  goHostQr: () => void;
  goPastGames: () => void;
  applyQuickMode: (id: QuickModeId) => void;
  setPlayerName: (id: string, name: string) => void;
  setPlayerEmoji: (id: string, emoji: string) => void;
  addPlayer: () => void;
  removePlayer: (id: string) => void;
  loadFamily: () => void;
  patchSettings: (patch: Partial<GameSettings>) => void;
  continueToVoiceCheck: () => void;
  voiceProfiles: VoiceProfile[];
  completeVoiceEnrollment: (
    playerId: string,
    name: string,
    samples: EnrollmentSample[],
  ) => VoiceProfile;
  deleteVoiceProfile: (playerId: string) => void;
  skipPlayerVoice: (id: string) => void;
  skipVoiceAndLobby: () => void;
  finishVoiceCheck: () => void;
  startMatch: () => void;
  submitAnswer: (playerId: string, choiceIndex: number, source: AnswerSource) => void;
  submitEveryoneRound: () => void;
  submitQrRound: () => void;
  tapChoice: (choiceIndex: number) => void;
  roomServerUrl: string;
  roomServerStatus: 'idle' | 'connected' | 'offline';
  setRoomServerUrl: (url: string) => void;
  testRoomServerConnection: () => void;
  createQrRoom: () => void;
  qrRoomCode: string | null;
  qrJoinUrl: string | null;
  qrPlayers: RoomPlayer[];
  qrLockStrip: QrLockStripEntry[];
  localHostPlayerId: string | null;
  kickQrPlayer: (playerId: string) => void;
  addLocalHostPlayer: () => void;
  startQrMatch: () => void;
  lockLocalHostAnswer: (choiceIndex: number) => void;
  buzzIn: (playerId: string) => void;
  claimAnswer: (playerId: string) => void;
  continueAfterRound: () => void;
  rematch: () => void;
  playAgain: () => void;
  listenNow: () => void;
  pauseRound: () => void;
  resumeRound: () => void;
  repeatQuestion: () => void;
  skipQuestion: () => void;
  revealAnswer: () => void;
  identifyPlayer: () => void;
  saveGameNow: () => void;
  continueSavedGame: (id?: string) => void;
  renameSavedGame: (id: string, name: string) => void;
  deleteSavedGame: (id: string) => void;
  dismissCrashRecovery: () => void;
  stopHostSpeaking: () => void;
  retryHostSpeech: () => void;
  skipToListening: () => void;
  setClickerWho: (who: ClickerWho) => void;
  setClickerCorrect: (value: boolean | null) => void;
  confirmClicker: () => void;
  logSpeakerCorrection: (fromId: string | null, toId: string) => void;
  logTranscriptCorrection: (fromText: string, toText: string) => void;
  tiebreakActive: boolean;
  tiebreakLeaderIds: string[];
  abandonActiveGame: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

function withAi(players: Player[], beatTheAi: boolean): Player[] {
  const humans = players.filter((p) => !p.isAi);
  if (!beatTheAi) {
    return humans;
  }
  if (humans.some((p) => p.isAi) || players.some((p) => p.isAi)) {
    return [...humans, { ...AI_PLAYER, score: 0 }];
  }
  return [...humans, { ...AI_PLAYER, score: 0 }];
}

function aiAccuracy(difficulty: GameDifficulty): number {
  if (difficulty === 'easy') {
    return 0.9;
  }
  if (difficulty === 'hard') {
    return 0.45;
  }
  return 0.7;
}

function aiDelayMs(timerSeconds: number): number {
  return Math.min(timerSeconds * 1000 - 800, 1800 + Math.random() * 2800);
}

function usesClicker(mode: GameSettings['hostMode']): boolean {
  return mode === 'AI_HOST_PLUS_HUMAN_CLICKER' || mode === 'HUMAN_HOST_PLUS_AI_ASSIST';
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [screen, setScreen] = useState<ScreenName>('HOME');
  const [players, setPlayers] = useState<Player[]>(FAMILY_PLAYERS.map((p) => ({ ...p })));
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [voice, setVoice] = useState<VoiceStatus>({
    available: false,
    detail: 'Checking speech recognition…',
  });
  const [hostLine, setHostLine] = useState(APP_TAGLINE);
  const [tiebreakActive, setTiebreakActive] = useState(false);
  const [tiebreakLeaderIds, setTiebreakLeaderIds] = useState<string[]>([]);
  const tiebreakRef = useRef(false);
  const tiebreakLeadersRef = useRef<string[]>([]);
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [remaining, setRemaining] = useState<Question[]>([]);
  const [current, setCurrent] = useState<Question | null>(null);
  const [questionNumber, setQuestionNumber] = useState(0);
  const [timeLeft, setTimeLeft] = useState(15);
  const [locked, setLocked] = useState(false);
  const [isBoss, setIsBoss] = useState(false);
  const [adaptiveLevel, setAdaptiveLevel] = useState<QuestionDifficulty>('medium');
  const [buzzedPlayerId, setBuzzedPlayerId] = useState<string | null>(null);
  const [turnIndex, setTurnIndex] = useState(0);
  const [whoSaidThat, setWhoSaidThat] = useState<WhoSaidThat | null>(null);
  const [lastResult, setLastResult] = useState<RoundResult | null>(null);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [roomServerUrl, setRoomServerUrlState] = useState(DEFAULT_ROOM_SERVER_URL);
  const [roomServerStatus, setRoomServerStatus] = useState<'idle' | 'connected' | 'offline'>('idle');
  const [qrRoomCode, setQrRoomCode] = useState<string | null>(null);
  const [qrJoinUrl, setQrJoinUrl] = useState<string | null>(null);
  const [qrPlayers, setQrPlayers] = useState<RoomPlayer[]>([]);
  const [qrLockStrip, setQrLockStrip] = useState<QrLockStripEntry[]>([]);
  const [localHostPlayerId, setLocalHostPlayerId] = useState<string | null>(null);
  const qrPlayersRef = useRef<RoomPlayer[]>([]);
  const qrLockStripRef = useRef<QrLockStripEntry[]>([]);
  const roomServerUrlRef = useRef(DEFAULT_ROOM_SERVER_URL);
  qrPlayersRef.current = qrPlayers;
  qrLockStripRef.current = qrLockStrip;
  roomServerUrlRef.current = roomServerUrl;
  const [phase, setPhase] = useState<RoundPhase>('IDLE');
  const [banner, setBanner] = useState<PhaseBannerId>('asking');
  const [sessionId, setSessionId] = useState('');
  const [hostSpeaking, setHostSpeaking] = useState(false);
  const [pendingAnswer, setPendingAnswer] = useState<PendingAnswer | null>(null);
  const [clickerOpen, setClickerOpen] = useState(false);
  const [clickerWho, setClickerWhoState] = useState<ClickerWho | null>(null);
  const [clickerCorrect, setClickerCorrectState] = useState<boolean | null>(null);
  const [paused, setPaused] = useState(false);
  const [canAdvance, setCanAdvance] = useState(false);
  const [eventLog, setEventLog] = useState<GameEvent[]>([]);
  const [ttsFailed, setTtsFailed] = useState(false);
  const [voiceProfiles, setVoiceProfiles] = useState<VoiceProfile[]>([]);
  const [interruptAlert, setInterruptAlert] = useState(false);
  const [questionAttempts, setQuestionAttempts] = useState<QuestionAttempt[]>([]);
  const [answerOrder, setAnswerOrder] = useState<string[]>([]);
  const [everyoneTurnIndex, setEveryoneTurnIndex] = useState(0);
  const [lockoutPlayerIds, setLockoutPlayerIds] = useState<string[]>([]);
  const [wrongOverlay, setWrongOverlay] = useState<QuestionAttempt | null>(null);
  const [resumeCountdown, setResumeCountdown] = useState<number | null>(null);
  const [sessionSummaries, setSessionSummaries] = useState<GameSessionSummary[]>([]);
  const [crashRecovery, setCrashRecovery] = useState<GameSessionSummary | null>(null);

  const playersRef = useRef(players);
  const settingsRef = useRef(settings);
  const currentRef = useRef(current);
  const lockedRef = useRef(locked);
  const startedAtRef = useRef(0);
  const timerArmedRef = useRef(false);
  const buzzedRef = useRef<string | null>(null);
  const turnRef = useRef(0);
  const whoRef = useRef<WhoSaidThat | null>(null);
  const resultsRef = useRef<RoundResult[]>([]);
  const remainingRef = useRef<Question[]>([]);
  const questionNumberRef = useRef(0);
  const adaptiveRef = useRef<QuestionDifficulty>('medium');
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingClaimRef = useRef<{ choiceIndex: number; responseMs: number } | null>(
    null,
  );
  const sessionIdRef = useRef('');
  const phaseRef = useRef<RoundPhase>('IDLE');
  const hostSpeakingRef = useRef(false);
  const pausedRef = useRef(false);
  const pausedFromRef = useRef<RoundPhase>('IDLE');
  const lastCorrectRef = useRef<boolean | null>(null);
  const clickerOpenRef = useRef(false);
  const pendingAnswerRef = useRef<PendingAnswer | null>(null);
  const voiceAvailableRef = useRef(false);
  const isBossRef = useRef(false);
  const questionTotalRef = useRef(10);
  const voiceProfilesRef = useRef<VoiceProfile[]>([]);
  const listenStartedAtRef = useRef(0);
  const listenEmbeddingRef = useRef<number[] | null>(null);
  const interruptRef = useRef(false);
  const resumeAfterWrongRef = useRef<(sessionId: string, question: Question) => void>(
    () => undefined,
  );
  const persistSessionRef = useRef<() => void>(() => undefined);
  const readQuestionRef = useRef<
    (
      question: Question,
      number: number,
      total: number,
      liveSession: string,
      options?: { repeating?: boolean },
    ) => Promise<void>
  >(async () => undefined);
  const attemptsRef = useRef<QuestionAttempt[]>([]);
  const lockoutsRef = useRef<string[]>([]);
  const questionOrderRef = useRef<string[]>([]);
  const gameSessionIdRef = useRef<string | null>(null);
  const gameSessionNameRef = useRef('Saved game');
  const gameSessionCreatedRef = useRef(Date.now());
  const eventLogRef = useRef<GameEvent[]>([]);
  const timeLeftRef = useRef(15);
  const repeatingRef = useRef(false);
  const resumeTimeLeftRef = useRef<number | null>(null);
  const listenBufferRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answerOrderRef = useRef<string[]>([]);
  const everyoneTurnRef = useRef(0);
  const previousFirstRef = useRef<string | null>(null);
  const everyoneClosedRef = useRef(false);
  const everyoneSpeechRef = useRef(0);
  const speechGenRef = useRef(0);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announceTurnRef = useRef<(liveSession: string, question: Question) => void>(() => undefined);
  const lockEveryoneRef = useRef<
    (input: {
      player: Player | null;
      choiceIndex: number | null;
      source: AnswerSource;
      responseMs: number;
      timedOut: boolean;
      correctOverride?: boolean;
      sessionId: string;
      speakerConfidence?: number | null;
    }) => void
  >(() => undefined);
  const submitEveryoneRef = useRef<(reveal?: boolean) => void>(() => undefined);
  const submitQrRef = useRef<() => void>(() => undefined);
  const hostRoomRef = useRef<HostRoomClient | null>(null);
  const localPlayerRef = useRef<LocalPlayerClient | null>(null);
  const qrRevealWaitRef = useRef<((payload: QrRevealPayload) => void) | null>(null);

  playersRef.current = players;
  settingsRef.current = settings;
  currentRef.current = current;
  lockedRef.current = locked;
  buzzedRef.current = buzzedPlayerId;
  turnRef.current = turnIndex;
  whoRef.current = whoSaidThat;
  resultsRef.current = results;
  remainingRef.current = remaining;
  questionNumberRef.current = questionNumber;
  adaptiveRef.current = adaptiveLevel;
  clickerOpenRef.current = clickerOpen;
  pendingAnswerRef.current = pendingAnswer;
  voiceAvailableRef.current = voice.available;
  isBossRef.current = isBoss;
  questionTotalRef.current = settings.questionCount;
  voiceProfilesRef.current = voiceProfiles;
  attemptsRef.current = questionAttempts;
  answerOrderRef.current = answerOrder;
  everyoneTurnRef.current = everyoneTurnIndex;
  lockoutsRef.current = lockoutPlayerIds;
  eventLogRef.current = eventLog;
  timeLeftRef.current = timeLeft;

  const turnPlayerId =
    settings.answerMode === 'everyone'
      ? (answerOrder[everyoneTurnIndex] ?? null)
      : (players[turnIndex % Math.max(players.length, 1)]?.id ?? null);
  const multiplier = isBoss ? 3 : 1;

  const logEvent = useCallback((type: GameEventType, detail?: string) => {
    const event = createGameEvent(
      type,
      sessionIdRef.current,
      currentRef.current?.question_id ?? null,
      detail,
    );
    setEventLog((prev) => appendGameEvent(prev, event));
  }, []);

  const applyPhase = useCallback((next: RoundPhase) => {
    phaseRef.current = next;
    setPhase(next);
    setBanner(
      bannerFor(next, lastCorrectRef.current, {
        earlyShoutOut: isEarlyShoutArmed(settingsRef.current),
        earlyTapIn: isEarlyTapArmed(settingsRef.current),
        interrupt: interruptRef.current,
      }),
    );
  }, []);

  const haltHostForInterrupt = useCallback(() => {
    if (hostSpeakingRef.current) {
      void stopHostVoice();
      hostSpeakingRef.current = false;
      setHostSpeaking(false);
    }
    interruptRef.current = true;
    setInterruptAlert(true);
    logEvent('EARLY_INTERRUPT');
    setBanner(
      bannerFor('ANSWER_DETECTED', null, {
        earlyShoutOut: true,
        interrupt: true,
      }),
    );
  }, [logEvent]);

  const beginSession = useCallback((questionId: string) => {
    const next = createQuestionSessionId(questionId);
    sessionIdRef.current = next;
    setSessionId(next);
    return next;
  }, []);

  const isCurrentSession = useCallback((id: string) => {
    return isLiveSession(id, sessionIdRef.current);
  }, []);

  const ttsRequest = useCallback(
    (id: string) => ({
      sessionId: id,
      isCurrent: () => isCurrentSession(id),
    }),
    [isCurrentSession],
  );

  const setLine = useCallback((line: string, speak = true) => {
    setHostLine(line);
    if (speak) {
      void hostSay(line);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const saved = await loadPersisted();
      const [voiceStatus, profiles, savedRoomUrl] = await Promise.all([
        checkVoiceAvailable(),
        loadVoiceProfiles(),
        loadRoomServerUrl(),
      ]);
      if (cancelled) {
        return;
      }
      setPlayers(saved.players);
      setSettings(saved.settings);
      setLeaderboard(saved.leaderboard);
      setRoomServerUrlState(savedRoomUrl);
      roomServerUrlRef.current = savedRoomUrl;
      setVoiceProfiles(profiles);
      voiceProfilesRef.current = profiles;
      configureHostVoice(saved.settings.hostVoice ?? 'british-female');
      void warmHostVoice();
      setVoice(voiceStatus);
      const [summaries, active] = await Promise.all([
        gameSessionStore.listSessions(),
        gameSessionStore.loadActiveSession(),
      ]);
      if (cancelled) {
        return;
      }
      setSessionSummaries(summaries);
      if (active && isResumable(active)) {
        setCrashRecovery({
          id: active.id,
          name: active.name,
          status: active.status,
          createdAt: active.createdAt,
          updatedAt: active.updatedAt,
          questionNumber: active.questionNumber,
          questionTotal: active.questionTotal,
          playerNames: active.players.filter((p) => !p.isAi).map((p) => p.name),
        });
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistRoster = useCallback(async (nextPlayers: Player[], nextSettings: GameSettings) => {
    await Promise.all([savePlayers(nextPlayers), saveSettings(nextSettings)]);
  }, []);

  const clearAiTimer = useCallback(() => {
    if (aiTimerRef.current) {
      clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  }, []);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const resetRoundUi = useCallback(() => {
    setWhoSaidThat(null);
    whoRef.current = null;
    setPendingAnswer(null);
    pendingAnswerRef.current = null;
    setClickerOpen(false);
    clickerOpenRef.current = false;
    setClickerWhoState(null);
    setClickerCorrectState(null);
    setTranscript('');
    setTtsFailed(false);
    setInterruptAlert(false);
    interruptRef.current = false;
    setPaused(false);
    pausedRef.current = false;
    setCanAdvance(false);
    lastCorrectRef.current = null;
    pendingClaimRef.current = null;
    setWrongOverlay(null);
  }, []);

  const refreshSessionLists = useCallback(async () => {
    const rows = await gameSessionStore.listSessions();
    setSessionSummaries(rows);
  }, []);

  const snapshotSession = useCallback((): GameSession | null => {
    const id = gameSessionIdRef.current;
    if (!id || !currentRef.current) {
      return null;
    }
    return {
      saveVersion: GAME_SESSION_SAVE_VERSION,
      id,
      name: gameSessionNameRef.current,
      status: 'in_progress',
      createdAt: gameSessionCreatedRef.current,
      updatedAt: Date.now(),
      settings: settingsRef.current,
      players: playersRef.current,
      questionOrder: [...questionOrderRef.current],
      remainingQuestionIds: remainingRef.current.map((q) => q.question_id),
      questionNumber: questionNumberRef.current,
      questionTotal: questionTotalRef.current,
      currentQuestionId: currentRef.current.question_id,
      questionState: phaseRef.current,
      questionAttempts: attemptsRef.current,
      lockoutPlayerIds: lockoutsRef.current,
      remainingTimeMs: timerArmedRef.current
        ? Math.max(0, timeLeftRef.current) * 1000
        : settingsRef.current.timerSeconds * 1000,
      results: resultsRef.current,
      eventLog: eventLogRef.current,
      adaptiveLevel: adaptiveRef.current,
      turnIndex: turnRef.current,
      isBoss: isBossRef.current,
      pendingAnswer: pendingAnswerRef.current,
      buzzedPlayerId: buzzedRef.current,
      questionSessionId: sessionIdRef.current,
      hostLine: '',
      tiebreakActive: tiebreakRef.current,
      answerOrder: [...answerOrderRef.current],
      everyoneTurnIndex: everyoneTurnRef.current,
      previousFirstPlayerId: previousFirstRef.current,
    };
  }, []);

  const persistSession = useCallback(() => {
    const snap = snapshotSession();
    if (!snap) {
      return;
    }
    void gameSessionStore.saveSession(snap).then(() => {
      void refreshSessionLists();
    });
  }, [refreshSessionLists, snapshotSession]);
  persistSessionRef.current = persistSession;

  const goHome = useCallback(() => {
    clearAiTimer();
    clearFeedbackTimer();
    void closePlayerMic();
    void stopHostVoice();
    hostSpeakingRef.current = false;
    setHostSpeaking(false);
    setListening(false);
    timerArmedRef.current = false;
    applyPhase('IDLE');
    persistSessionRef.current();
    setScreen('HOME');
    setLocked(false);
    lockedRef.current = false;
    setCurrent(null);
    resetRoundUi();
    setLine(hostCopy.welcome, false);
  }, [applyPhase, clearAiTimer, clearFeedbackTimer, resetRoundUi, setLine]);

  const goSetup = useCallback(() => {
    setScreen('SETUP');
    setLine('Set the rules, then enroll voices.', false);
  }, [setLine]);

  const goHostQr = useCallback(() => {
    const patch = hostQrSetupPatch();
    setSettings((prev) => ({ ...prev, ...patch }));
    settingsRef.current = { ...settingsRef.current, ...patch };
    setPlayers((prev) => prev.filter((player) => !player.isAi));
    setScreen('SETUP');
    setLine('Host a QR game. Start the room server, then create a room.', false);
  }, [setLine]);

  const goPastGames = useCallback(() => {
    void refreshSessionLists();
    setScreen('PAST_GAMES');
  }, [refreshSessionLists]);

  const dismissCrashRecovery = useCallback(() => {
    setCrashRecovery(null);
  }, []);

  const applyQuickMode = useCallback(
    (id: QuickModeId) => {
      const preset = QUICK_MODES[id];
      setSettings((prev) => ({ ...prev, ...preset, voiceEnabled: true }));
      if (preset.beatTheAi) {
        setPlayers((prev) => withAi(prev, true));
      } else {
        setPlayers((prev) => prev.filter((p) => !p.isAi));
      }
      setScreen('SETUP');
      setLine('Quick mode loaded. Tweak anything, then continue.');
    },
    [setLine],
  );

  const setPlayerName = useCallback((id: string, name: string) => {
    setPlayers((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  }, []);

  const setPlayerEmoji = useCallback((id: string, emoji: string) => {
    setPlayers((prev) => prev.map((p) => (p.id === id ? { ...p, emoji } : p)));
  }, []);

  const addPlayer = useCallback(() => {
    setPlayers((prev) => {
      if (prev.filter((p) => !p.isAi).length >= 6) {
        return prev;
      }
      return [...prev, createPlayer(`Player ${prev.length + 1}`, '🌟')];
    });
  }, []);

  const removePlayer = useCallback((id: string) => {
    setPlayers((prev) => {
      const next = prev.filter((p) => p.id !== id);
      return next.length ? next : prev;
    });
  }, []);

  const loadFamily = useCallback(() => {
    setPlayers(FAMILY_PLAYERS.map((p) => ({ ...p })));
  }, []);

  const patchSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    const beatTheAi = patch.beatTheAi;
    if (beatTheAi !== undefined) {
      setPlayers((prev) => withAi(prev, beatTheAi));
    }
    if (patch.hostVoice) {
      configureHostVoice(patch.hostVoice);
      void warmHostVoice();
    }
  }, []);

  const continueToVoiceCheck = useCallback(() => {
    const roster = withAi(playersRef.current, settingsRef.current.beatTheAi).map((p) => {
      const saved = profileForPlayer(voiceProfilesRef.current, p.id);
      const name = p.name.trim() || 'Player';
      const ready =
        Boolean(p.isAi) ||
        (saved?.quality.voiceReady &&
          saved.name.trim().toLowerCase() === name.toLowerCase());
      return {
        ...p,
        name,
        score: 0,
        enrolled: Boolean(ready),
        voiceReady: Boolean(ready),
        tapOnly: false,
      };
    });
    setPlayers(roster);
    void persistRoster(roster, settingsRef.current);
    setScreen('VOICE_CHECK');
    setLine('Train each voice with a few short phrases, or skip to tap-only.');
  }, [persistRoster, setLine]);

  const completeVoiceEnrollment = useCallback(
    (playerId: string, name: string, samples: EnrollmentSample[]): VoiceProfile => {
      const profile = buildVoiceProfile(playerId, name, samples);
      const ready = canMarkVoiceReady(profile);
      if (ready) {
        setPlayers((prev) =>
          prev.map((p) =>
            p.id === playerId
              ? { ...p, enrolled: true, voiceReady: true, tapOnly: false }
              : p,
          ),
        );
      }
      setVoiceProfiles((prev) => {
        const next = upsertProfile(prev, profile);
        voiceProfilesRef.current = next;
        void saveVoiceProfiles(next);
        return next;
      });
      return profile;
    },
    [],
  );

  const deleteVoiceProfile = useCallback((playerId: string) => {
    setVoiceProfiles((prev) => {
      const next = removeProfile(prev, playerId);
      voiceProfilesRef.current = next;
      void saveVoiceProfiles(next);
      return next;
    });
    setPlayers((prev) =>
      prev.map((p) =>
        p.id === playerId ? { ...p, enrolled: false, voiceReady: false, tapOnly: false } : p,
      ),
    );
  }, []);

  const skipPlayerVoice = useCallback((id: string) => {
    setPlayers((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, enrolled: false, voiceReady: false, tapOnly: true } : p,
      ),
    );
  }, []);

  const skipVoiceAndLobby = useCallback(() => {
    setSettings((prev) => ({ ...prev, voiceEnabled: false }));
    setPlayers((prev) =>
      prev.map((p) =>
        p.isAi ? p : { ...p, enrolled: false, voiceReady: false, tapOnly: true },
      ),
    );
    setScreen('LOBBY');
    const names = playersRef.current.map((p) => p.name).join(', ');
    setLine(hostCopy.lobby(names));
  }, [setLine]);

  const finishVoiceCheck = useCallback(() => {
    const humans = playersRef.current.filter((p) => !p.isAi);
    const voiceOn = settingsRef.current.voiceEnabled && voiceAvailableRef.current;
    if (voiceOn && humans.some((p) => !p.voiceReady && !p.tapOnly)) {
      return;
    }
    if (!humans.some((p) => p.voiceReady)) {
      setSettings((prev) => ({ ...prev, voiceEnabled: false }));
    }
    setScreen('LOBBY');
    const names = playersRef.current.map((p) => p.name).join(', ');
    setLine(hostCopy.lobby(names));
  }, [setLine]);

  const resolveRound = useCallback(
    (input: {
      player: Player | null;
      choiceIndex: number | null;
      source: AnswerSource;
      responseMs: number;
      timedOut: boolean;
      correctOverride?: boolean;
      sessionId: string;
      speakerConfidence?: number | null;
    }) => {
      if (!isCurrentSession(input.sessionId)) {
        return;
      }
      if (settingsRef.current.answerMode === 'qr') {
        if (input.source === 'skip' || input.source === 'host' || input.source === 'timeout') {
          submitQrRef.current();
        }
        return;
      }
      if (settingsRef.current.answerMode === 'everyone') {
        if (input.source === 'skip' || input.source === 'host') {
          submitEveryoneRef.current(input.source === 'host');
          return;
        }
        if (input.source === 'timeout' || !input.player) {
          return;
        }
        lockEveryoneRef.current(input);
        return;
      }
      const question = currentRef.current;
      if (!question || lockedRef.current) {
        return;
      }
      if (
        input.player &&
        isPlayerLockedOut(
          lockoutsRef.current,
          input.player.id,
          settingsRef.current.wrongAnswerLockout !== false,
        )
      ) {
        return;
      }

      const suggested = judgeChoice(question, input.choiceIndex);
      const correct = input.correctOverride ?? suggested;
      const outcome = decideAttemptOutcome({
        player: input.player,
        source: input.source,
        timedOut: input.timedOut,
        correct,
      });
      if (outcome.action === 'reject_unattributed') {
        return;
      }

      lockedRef.current = true;
      setLocked(true);
      clearAiTimer();
      void closePlayerMic();
      setListening(false);
      timerArmedRef.current = false;
      setWhoSaidThat(null);
      whoRef.current = null;
      setClickerOpen(false);
      clickerOpenRef.current = false;
      applyPhase('ANSWER_JUDGING');

      const overridden = input.correctOverride !== undefined && input.correctOverride !== suggested;
      if (overridden) {
        logEvent('JUDGMENT_OVERRIDE', `${suggested} → ${correct}`);
      }

      let recorded: QuestionAttempt | null = null;
      if (input.player && outcome.reason !== 'skip' && outcome.reason !== 'reveal') {
        recorded = createAttempt({
          question,
          player: input.player,
          choiceIndex: input.choiceIndex,
          isCorrect: correct,
          responseTimeMs: input.responseMs,
          inputSource: input.source,
          speakerConfidence: input.speakerConfidence,
          priorAttempts: attemptsRef.current,
        });
        const nextAttempts = [...attemptsRef.current, recorded];
        attemptsRef.current = nextAttempts;
        setQuestionAttempts(nextAttempts);
        logEvent('ATTEMPT_RECORDED', `${recorded.playerName} ${recorded.answer} ${recorded.isCorrect}`);
      }

      applyPhase('SCORE_UPDATE');
      const boss = isBossQuestion(question, isBossRef.current);
      const points =
        outcome.action === 'complete' && correct
          ? scoreForAnswer(true, input.responseMs, boss ? 3 : 1, question)
          : 0;
      const result: RoundResult = {
        question,
        playerId: input.player?.id ?? null,
        playerName: input.player?.name ?? null,
        choiceIndex: input.choiceIndex,
        correct,
        points,
        responseMs: input.responseMs,
        timedOut: input.timedOut,
        source: input.source,
        isBoss: boss,
        overridden,
      };

      lastCorrectRef.current = outcome.action === 'complete' ? correct : false;
      logEvent(
        'ANSWER_JUDGED',
        `${input.player?.name ?? 'host'} ${correct ? 'correct' : 'wrong'} ${input.source}`,
      );

      if (input.player && points > 0) {
        const nextPlayers = playersRef.current.map((p) =>
          p.id === input.player?.id ? { ...p, score: p.score + points } : p,
        );
        playersRef.current = nextPlayers;
        setPlayers(nextPlayers);
        logEvent('SCORE_UPDATED', `${input.player.name} +${points}`);
      }

      if (outcome.action === 'stay_live') {
        if (recorded && outcome.reason === 'wrong') {
          const nextLock = lockoutsAfterWrong(
            lockoutsRef.current,
            recorded.playerId,
            settingsRef.current.wrongAnswerLockout,
          );
          lockoutsRef.current = nextLock;
          setLockoutPlayerIds(nextLock);
          setWrongOverlay(recorded);
          if (overlayTimerRef.current) {
            clearTimeout(overlayTimerRef.current);
          }
          overlayTimerRef.current = setTimeout(() => setWrongOverlay(null), 2200);
        }
        setInterruptAlert(false);
        logEvent('WRONG_STAY', input.player?.name ?? 'timeout');
        applyPhase('WRONG_ATTEMPT');
        const heard =
          input.choiceIndex !== null ? (question.choices[input.choiceIndex] ?? '') : '';
        const line = input.player
          ? hostWrongReaction(
              settingsRef.current.hostPersonality ?? 'FUNNY',
              input.player.name,
              heard,
            )
          : hostCopy.timeout;
        setHostLine(line);
        persistSessionRef.current();
        void (async () => {
          await hostSay(line, ttsRequest(input.sessionId));
          if (!isCurrentSession(input.sessionId)) {
            return;
          }
          hostSpeakingRef.current = false;
          setHostSpeaking(false);
          resumeAfterWrongRef.current(input.sessionId, question);
        })();
        return;
      }

      applyPhase('QUESTION_COMPLETE');
      setLastResult(result);
      setResults((prev) => [...prev, result]);
      setCanAdvance(false);
      setScreen('ROUND_RESULT');
      persistSessionRef.current();

      let line = hostCopy.timeout;
      if (outcome.reason === 'skip') {
        line = hostCopy.skip;
      } else if (outcome.reason === 'reveal') {
        line = hostCopy.reveal(question.correct_answer);
        logEvent('QUESTION_REVEALED', question.correct_answer);
      } else if (input.player && correct) {
        line = hostCorrectLine(
          settingsRef.current.hostPersonality ?? 'FUNNY',
          input.player.name,
          question.correct_answer,
        );
      }
      applyPhase('HOST_FEEDBACK');
      setHostLine(line);
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      logEvent('HOST_RESPONSE_STARTED', line);

      void (async () => {
        const sayOutcome = await hostSay(line, ttsRequest(input.sessionId));
        if (!isCurrentSession(input.sessionId)) {
          return;
        }
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        logEvent('HOST_RESPONSE_FINISHED', sayOutcome);
        applyPhase('HOST_FEEDBACK_TTS_COMPLETE');
        clearFeedbackTimer();
        feedbackTimerRef.current = setTimeout(() => {
          if (!isCurrentSession(input.sessionId)) {
            return;
          }
          setCanAdvance(true);
          if (settingsRef.current.hostMode === 'FULL_AI_HOST') {
            continueAfterRoundRef.current();
          }
        }, FEEDBACK_PAUSE_MS);
      })();
    },
    [applyPhase, clearAiTimer, clearFeedbackTimer, isCurrentSession, logEvent, ttsRequest],
  );

  const continueAfterRoundRef = useRef<() => void>(() => undefined);

  const submitAnswer = useCallback(
    (playerId: string, choiceIndex: number, source: AnswerSource) => {
      const early =
        source === 'voice'
          ? isEarlyShoutArmed(settingsRef.current)
          : isEarlyAnswerArmed(settingsRef.current);
      const hostTap =
        settingsRef.current.answerMode === 'everyone' && source !== 'voice' && source !== 'timeout';
      if ((!canAcceptAnswers(phaseRef.current, early) && !hostTap) || lockedRef.current) {
        return;
      }
      if (hostSpeakingRef.current && !early && !hostTap) {
        return;
      }
      if (whoRef.current || clickerOpenRef.current) {
        return;
      }
      if (early && hostSpeakingRef.current) {
        haltHostForInterrupt();
      }
      const cfg = settingsRef.current;
      const roster = playersRef.current;
      const player = roster.find((p) => p.id === playerId);
      if (!player) {
        return;
      }
      if (
        isPlayerLockedOut(
          lockoutsRef.current,
          player.id,
          settingsRef.current.wrongAnswerLockout !== false,
        )
      ) {
        setLine('That player is locked out on this question.', true);
        return;
      }
      if (
        tiebreakRef.current &&
        !isPlayerInTiebreak(
          player.id,
          playersRef.current.filter((p) => tiebreakLeadersRef.current.includes(p.id)),
        )
      ) {
        setLine('Sudden death is only for the leaders.', true);
        return;
      }

      if (cfg.answerMode === 'turn') {
        const currentTurn = roster[turnRef.current % roster.length];
        if (currentTurn && currentTurn.id !== playerId && source !== 'ai') {
          return;
        }
      }

      if (cfg.answerMode === 'everyone' && (source === 'tap' || source === 'ai')) {
        const active = answerOrderRef.current[everyoneTurnRef.current];
        if (active && active !== playerId) {
          return;
        }
      }

      if (cfg.answerMode === 'buzz' && source !== 'ai') {
        if (!buzzedRef.current) {
          buzzedRef.current = playerId;
          setBuzzedPlayerId(playerId);
          if (source === 'tap') {
            return;
          }
        } else if (buzzedRef.current !== playerId) {
          return;
        }
      }

      applyPhase('ANSWER_DETECTED');
      resolveRound({
        player,
        choiceIndex,
        source,
        responseMs: timerArmedRef.current ? Date.now() - startedAtRef.current : 0,
        timedOut: false,
        sessionId: sessionIdRef.current,
      });
    },
    [applyPhase, haltHostForInterrupt, resolveRound],
  );

  const openWhoSaidThat = useCallback(
    (choiceIndex: number, heard: string) => {
      if (
        !canAcceptAnswers(phaseRef.current, isEarlyAnswerArmed(settingsRef.current)) ||
        lockedRef.current ||
        whoRef.current
      ) {
        return;
      }
      applyPhase('SPEAKER_IDENTIFICATION');
      pendingClaimRef.current = {
        choiceIndex,
        responseMs: timerArmedRef.current ? Date.now() - startedAtRef.current : 0,
      };
      const question = currentRef.current;
      const label = question?.choices[choiceIndex] ?? heard;
      setWhoSaidThat({ transcript: heard, choiceIndex });
      void closePlayerMic();
      setListening(false);
      clearAiTimer();
      logEvent('SPEAKER_UNKNOWN', heard);
      setLine(whoSaidPrompt(heard, label), true);
    },
    [applyPhase, clearAiTimer, logEvent, setLine],
  );

  const openClicker = useCallback(
    (pending: PendingAnswer) => {
      applyPhase('SPEAKER_IDENTIFICATION');
      pendingAnswerRef.current = pending;
      setPendingAnswer(pending);
      setClickerOpen(true);
      clickerOpenRef.current = true;
      setClickerWhoState(pending.suggestedPlayerId);
      setClickerCorrectState(null);
      void closePlayerMic();
      setListening(false);
      clearAiTimer();
      const question = currentRef.current;
      const label = question?.choices[pending.choiceIndex] ?? pending.transcript;
      logEvent(
        pending.suggestedPlayerId ? 'SPEAKER_GUESSED' : 'SPEAKER_UNKNOWN',
        pending.transcript,
      );
      setLine(whoSaidPrompt(pending.transcript, label), true);
    },
    [applyPhase, clearAiTimer, logEvent, setLine],
  );

  const tapChoice = useCallback(
    (choiceIndex: number) => {
      const early = isEarlyAnswerArmed(settingsRef.current);
      const everyoneTurn = settingsRef.current.answerMode === 'everyone';
      if (everyoneTurn) {
        if (lockedRef.current || whoRef.current || clickerOpenRef.current || pausedRef.current) {
          return;
        }
      } else if (!canAcceptAnswers(phaseRef.current, early) || lockedRef.current) {
        return;
      } else if (hostSpeakingRef.current && !early) {
        return;
      }
      if (whoRef.current || clickerOpenRef.current) {
        return;
      }
      if (early && hostSpeakingRef.current) {
        haltHostForInterrupt();
      }
      const cfg = settingsRef.current;
      const roster = playersRef.current;
      const responseMs = timerArmedRef.current ? Date.now() - startedAtRef.current : 0;
      const pending: PendingAnswer = {
        transcript: 'Tapped answer',
        choiceIndex,
        suggestedPlayerId:
          cfg.answerMode === 'everyone'
            ? (answerOrderRef.current[everyoneTurnRef.current] ?? null)
            : cfg.answerMode === 'turn'
              ? (roster[turnRef.current % roster.length]?.id ?? null)
              : cfg.answerMode === 'buzz'
                ? buzzedRef.current
                : roster.filter((p) => !p.isAi).length === 1
                  ? (roster.find((p) => !p.isAi)?.id ?? null)
                  : null,
        suggestedCorrect: judgeChoice(currentRef.current!, choiceIndex),
        responseMs,
        overlap: 'SINGLE',
      };

      if (cfg.answerMode === 'everyone') {
        const active = answerOrderRef.current[everyoneTurnRef.current] ?? null;
        if (
          everyoneAnswerShouldWaitForHost({
            source: 'tap',
            overlap: 'SINGLE',
            activePlayerId: active,
          })
        ) {
          openWhoSaidThat(choiceIndex, 'Tapped answer — who claimed it?');
          return;
        }
        if (active) {
          submitAnswer(active, choiceIndex, 'tap');
        }
        return;
      }

      if (usesClicker(cfg.hostMode)) {
        openClicker(pending);
        return;
      }
      if (cfg.answerMode === 'turn') {
        const currentTurn = roster[turnRef.current % roster.length];
        if (currentTurn && !currentTurn.isAi) {
          submitAnswer(currentTurn.id, choiceIndex, 'tap');
        }
        return;
      }
      if (cfg.answerMode === 'buzz') {
        if (buzzedRef.current) {
          submitAnswer(buzzedRef.current, choiceIndex, 'buzz');
        }
        return;
      }
      const humans = roster.filter((p) => !p.isAi);
      if (humans.length === 1 && humans[0]) {
        submitAnswer(humans[0].id, choiceIndex, 'tap');
        return;
      }
      openWhoSaidThat(choiceIndex, 'Tapped answer — who claimed it?');
    },
    [haltHostForInterrupt, openClicker, openWhoSaidThat, submitAnswer],
  );

  const handleTranscript = useCallback(
    (text: string, isFinal: boolean) => {
      setTranscript(text);
      logEvent(isFinal ? 'SPEECH_FINAL' : 'SPEECH_PARTIAL', text);
      const early = isEarlyShoutArmed(settingsRef.current);
      if (
        !canAcceptAnswers(phaseRef.current, early) ||
        lockedRef.current ||
        whoRef.current ||
        clickerOpenRef.current
      ) {
        return;
      }
      if (hostSpeakingRef.current && !early) {
        return;
      }
      const question = currentRef.current;
      if (!question) {
        return;
      }
      if (early && phaseRef.current === 'HOST_SPEAKING') {
        if (!isContestantInterrupt(text, question, playersRef.current)) {
          return;
        }
        const named = playersRef.current.some(
          (p) => !p.isAi && text.toLowerCase().includes(p.name.toLowerCase()),
        );
        if (!isFinal && !named) {
          return;
        }
        haltHostForInterrupt();
      }
      const responseMs = timerArmedRef.current ? Date.now() - startedAtRef.current : 0;
      const pending = evaluateTranscript(text, playersRef.current, question, responseMs);
      if (!pending) {
        return;
      }
      const durationMs = listenStartedAtRef.current
        ? Date.now() - listenStartedAtRef.current
        : responseMs;
      const guess = guessSpeaker(
        text,
        durationMs,
        playersRef.current,
        voiceProfilesRef.current,
        isFinal ? listenEmbeddingRef.current : null,
      );
      pending.speakerGuess = guess.playerId;
      pending.speakerConfidence = guess.confidence;
      if (guess.playerId) {
        pending.suggestedPlayerId = guess.playerId;
      }
      logEvent(
        'TRANSCRIPT',
        `${text} · guess=${guess.playerId ?? 'none'} ${Math.round(guess.confidence * 100)}%`,
      );

      const cfg = settingsRef.current;
      if (cfg.answerMode === 'everyone') {
        const active = answerOrderRef.current[everyoneTurnRef.current] ?? null;
        const confident =
          Boolean(pending.suggestedPlayerId) &&
          !shouldAskWhoSaidThat(guess) &&
          guess.confidence >= SPEAKER_AUTO_THRESHOLD;
        if (
          everyoneAnswerShouldWaitForHost({
            source: 'voice',
            overlap: pending.overlap,
            activePlayerId: active,
          })
        ) {
          openWhoSaidThat(pending.choiceIndex, text);
          return;
        }
        const decision = attributeEveryoneAttempt({
          activePlayerId: active,
          identifiedPlayerId: pending.suggestedPlayerId,
          confident,
          source: 'voice',
        });
        if (decision.askWho || !decision.playerId) {
          openWhoSaidThat(pending.choiceIndex, text);
          return;
        }
        logEvent('SPEAKER_IDENTIFIED', decision.playerId);
        submitAnswer(decision.playerId, pending.choiceIndex, 'voice');
        return;
      }
      if (usesClicker(cfg.hostMode) || pending.overlap === 'MULTIPLE_SPEAKERS') {
        openClicker({
          ...pending,
          suggestedPlayerId: guess.playerId ?? pending.suggestedPlayerId,
        });
        return;
      }

      if (
        pending.suggestedPlayerId &&
        !shouldAskWhoSaidThat(guess) &&
        guess.confidence >= SPEAKER_AUTO_THRESHOLD
      ) {
        if (cfg.answerMode === 'turn') {
          const currentTurn = playersRef.current[turnRef.current % playersRef.current.length];
          if (currentTurn && currentTurn.id !== pending.suggestedPlayerId) {
            return;
          }
        }
        logEvent(
          'SPEAKER_IDENTIFIED',
          `${pending.suggestedPlayerId} ${Math.round(guess.confidence * 100)}%`,
        );
        submitAnswer(pending.suggestedPlayerId, pending.choiceIndex, 'voice');
        return;
      }

      if (cfg.answerMode === 'turn') {
        const currentTurn = playersRef.current[turnRef.current % playersRef.current.length];
        if (currentTurn && !currentTurn.isAi) {
          submitAnswer(currentTurn.id, pending.choiceIndex, 'voice');
        }
        return;
      }

      if (cfg.answerMode === 'buzz' && buzzedRef.current) {
        submitAnswer(buzzedRef.current, pending.choiceIndex, 'voice');
        return;
      }

      if (isFinal || !pending.suggestedPlayerId) {
        openWhoSaidThat(pending.choiceIndex, text);
      }
    },
    [haltHostForInterrupt, logEvent, openClicker, openWhoSaidThat, submitAnswer],
  );

  const listeningGate = useCallback(
    () => ({
      sessionId: sessionIdRef.current,
      phase: phaseRef.current,
      hostSpeaking: hostSpeakingRef.current,
      listeningEnabled: settingsRef.current.voiceEnabled && voiceAvailableRef.current,
      earlyShoutOut: isEarlyShoutArmed(settingsRef.current) && !repeatingRef.current,
      repeating: repeatingRef.current,
    }),
    [],
  );

  const beginListening = useCallback(() => {
    const gate = listeningGate();
    if (
      !canStartListening(
        gate.phase,
        gate.hostSpeaking,
        gate.listeningEnabled,
        gate.earlyShoutOut,
        gate.repeating,
      )
    ) {
      return;
    }
    const question = currentRef.current;
    const phrases = [
      ...playersRef.current.map((p) => p.name),
      'A',
      'B',
      'C',
      'D',
      'option A',
      'option B',
      'option C',
      'option D',
      ...(question?.choices ?? []),
      ...(question?.accepted_answers ?? []),
    ];
    listenEmbeddingRef.current = null;
    void startPlayerListening(listeningGate, phrases, {
      onStart: () => {
        listenStartedAtRef.current = Date.now();
        setListening(true);
        logEvent('MIC_OPENED');
      },
      onEnd: () => {
        setListening(false);
        logEvent('MIC_CLOSED');
      },
      onPartial: (text) => handleTranscript(text, false),
      onAudio: (uri) => {
        void import('../voice/embedRecording').then(async ({ discardRecording, embedFromRecordingUri }) => {
          const embedded = await embedFromRecordingUri(uri);
          listenEmbeddingRef.current = embedded?.vector ?? null;
          await discardRecording(uri);
        });
      },
      onFinal: (text) => {
        void (async () => {
          if (!listenEmbeddingRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
          handleTranscript(text, true);
        })();
      },
      onError: () => setListening(false),
    });
  }, [handleTranscript, listeningGate, logEvent]);

  const listenNow = useCallback(() => {
    const early = isEarlyShoutArmed(settingsRef.current);
    if (!canAcceptAnswers(phaseRef.current, early)) {
      return;
    }
    if (hostSpeakingRef.current && !early) {
      return;
    }
    beginListening();
  }, [beginListening]);

  const scheduleAi = useCallback(
    (question: Question, mode: AnswerMode, liveSession: string) => {
      clearAiTimer();
      const roster = playersRef.current;
      const bot = roster.find((p) => p.isAi);
      if (!bot || !settingsRef.current.beatTheAi) {
        return;
      }
      aiTimerRef.current = setTimeout(() => {
        if (!isCurrentSession(liveSession)) {
          return;
        }
        if (
          phaseRef.current === 'HOST_SPEAKING' ||
          phaseRef.current === 'REPEATING_QUESTION' ||
          hostSpeakingRef.current ||
          !canAcceptAnswers(phaseRef.current)
        ) {
          return;
        }
        if (lockedRef.current || whoRef.current || clickerOpenRef.current) {
          return;
        }
        if (
          isPlayerLockedOut(
            lockoutsRef.current,
            bot.id,
            settingsRef.current.wrongAnswerLockout !== false,
          )
        ) {
          return;
        }
        if (tiebreakRef.current && !tiebreakLeadersRef.current.includes(bot.id)) {
          return;
        }
        if (mode === 'turn') {
          const currentTurn = roster[turnRef.current % roster.length];
          if (currentTurn?.id !== bot.id) {
            return;
          }
        }
        if (mode === 'everyone') {
          const active = answerOrderRef.current[everyoneTurnRef.current];
          if (active !== bot.id) {
            return;
          }
          if (
            attemptsRef.current.some(
              (attempt) => attempt.questionId === question.question_id && attempt.playerId === bot.id,
            )
          ) {
            return;
          }
        }
        const hits = Math.random() < aiAccuracy(settingsRef.current.difficulty);
        const correctIndex = correctChoiceIndex(question);
        const wrongPool = question.choices
          .map((_, index) => index)
          .filter((i) => i !== correctIndex);
        const pick = hits
          ? correctIndex
          : (wrongPool[Math.floor(Math.random() * wrongPool.length)] ?? 0);
        submitAnswer(bot.id, pick, 'ai');
      }, aiDelayMs(settingsRef.current.timerSeconds));
    },
    [clearAiTimer, isCurrentSession, submitAnswer],
  );

  const unlockListening = useCallback(
    (liveSession: string, question: Question) => {
      if (!isCurrentSession(liveSession) || lockedRef.current) {
        return;
      }
      applyPhase('HOST_SPEECH_FINISHED');
      void closePlayerMic();
      setListening(false);
      logEvent('TTS_FINISHED');
      if (listenBufferRef.current) {
        clearTimeout(listenBufferRef.current);
      }
      listenBufferRef.current = setTimeout(() => {
        if (!isCurrentSession(liveSession) || lockedRef.current) {
          return;
        }
        repeatingRef.current = false;
        applyPhase('WAITING_FOR_ANSWERS');
        startedAtRef.current = Date.now();
        timerArmedRef.current = true;
        const resumeLeft = resumeTimeLeftRef.current;
        resumeTimeLeftRef.current = null;
        setTimeLeft(
          resumeLeft !== null
            ? Math.max(1, Math.round(resumeLeft))
            : settingsRef.current.answerMode === 'everyone' || settingsRef.current.answerMode === 'qr'
              ? everyoneTurnSeconds(settingsRef.current.everyoneTurnSeconds)
              : settingsRef.current.timerSeconds,
        );
        if (settingsRef.current.answerMode === 'qr') {
          const strip = qrPlayersRef.current.map((player) => ({
            playerId: player.id,
            name: player.name,
            emoji: player.avatar,
            lockedIn: false,
          }));
          qrLockStripRef.current = strip;
          setQrLockStrip(strip);
          try {
            hostRoomRef.current?.pushQuestion(
              hostQuestionPayload(
                question,
                questionNumberRef.current,
                settingsRef.current.questionCount,
                everyoneTurnSeconds(settingsRef.current.everyoneTurnSeconds),
              ),
            );
          } catch {
            setLine('Could not push the question to player devices.', true);
          }
          setHostLine('Players are answering on their devices.');
          persistSessionRef.current();
          return;
        }
        setHostLine(hostCopy.listening);
        beginListening();
        scheduleAi(question, settingsRef.current.answerMode, liveSession);
        persistSessionRef.current();
      }, LISTEN_BUFFER_MS);
    },
    [applyPhase, beginListening, isCurrentSession, logEvent, scheduleAi],
  );

  const clearSpeechTimer = useCallback(() => {
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
  }, []);

  const beginWatchedSpeech = useCallback(
    (line: string, onFail: () => void) => {
      clearSpeechTimer();
      const ticket = ++speechGenRef.current;
      speechTimerRef.current = setTimeout(() => {
        if (ticket !== speechGenRef.current) {
          return;
        }
        speechGenRef.current += 1;
        void stopHostVoice();
        void closePlayerMic();
        setListening(false);
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        onFail();
      }, ttsFailSafeMs(line));
      return {
        ticket,
        live: () => ticket === speechGenRef.current,
      };
    },
    [clearSpeechTimer],
  );

  const announceTurnThenListen = useCallback(
    (liveSession: string, question: Question) => {
      if (!isCurrentSession(liveSession) || everyoneClosedRef.current) {
        return;
      }
      const order = answerOrderRef.current;
      const index = everyoneTurnRef.current;
      const playerId = order[index];
      const player = playersRef.current.find((entry) => entry.id === playerId);
      const answered = new Set(
        attemptsRef.current
          .filter((attempt) => attempt.questionId === question.question_id)
          .map((attempt) => attempt.playerId),
      );
      if (!player || (playerId && answered.has(playerId))) {
        const next = playerId
          ? nextUnansweredIndex(order, answered, index, playerId)
          : null;
        if (next === null) {
          hostSpeakingRef.current = false;
          setHostSpeaking(false);
          setHostLine('Everyone is locked in. Tap Submit.');
          applyPhase('WAITING_FOR_ANSWERS');
          return;
        }
        everyoneTurnRef.current = next;
        setEveryoneTurnIndex(next);
        announceTurnRef.current(liveSession, question);
        return;
      }
      const line = turnAnnouncement(player.name, index);
      setHostLine(line);
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      applyPhase('HOST_SPEAKING');
      void closePlayerMic();
      setListening(false);
      logEvent('TTS_STARTED', line);
      const watch = beginWatchedSpeech(line, () => {
        if (!isCurrentSession(liveSession) || everyoneClosedRef.current) {
          return;
        }
        unlockListening(liveSession, question);
      });
      void (async () => {
        const sayOutcome = await hostSay(line, ttsRequest(liveSession));
        if (!watch.live()) {
          return;
        }
        clearSpeechTimer();
        if (!isCurrentSession(liveSession) || everyoneClosedRef.current) {
          return;
        }
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        if (everyoneListeningReady(sayOutcome)) {
          unlockListening(liveSession, question);
          return;
        }
        if (sayOutcome === 'stopped') {
          applyPhase('HOST_STOPPED');
          logEvent('TTS_STOPPED');
          return;
        }
        applyPhase('TTS_ERROR');
        setTtsFailed(true);
        logEvent('TTS_ERROR', sayOutcome);
        setHostLine('Host voice failed. Retry, or read it yourself and start listening.');
      })();
    },
    [applyPhase, beginWatchedSpeech, clearSpeechTimer, isCurrentSession, logEvent, ttsRequest, unlockListening],
  );
  announceTurnRef.current = announceTurnThenListen;

  const lockEveryoneAnswer = useCallback(
    (input: {
      player: Player | null;
      choiceIndex: number | null;
      source: AnswerSource;
      responseMs: number;
      timedOut: boolean;
      correctOverride?: boolean;
      sessionId: string;
      speakerConfidence?: number | null;
    }) => {
      if (everyoneClosedRef.current || lockedRef.current || !input.player) {
        return;
      }
      if (!isCurrentSession(input.sessionId)) {
        return;
      }
      const question = currentRef.current;
      if (!question) {
        return;
      }
      const already = attemptsRef.current.some(
        (attempt) =>
          attempt.questionId === question.question_id && attempt.playerId === input.player?.id,
      );
      if (already) {
        setHostLine(`${input.player.name} is already locked in.`);
        return;
      }
      const correct = input.correctOverride ?? judgeChoice(question, input.choiceIndex);
      const recorded = createAttempt({
        question,
        player: input.player,
        choiceIndex: input.choiceIndex,
        isCorrect: correct,
        responseTimeMs: input.responseMs,
        inputSource: input.source,
        speakerConfidence: input.speakerConfidence,
        priorAttempts: attemptsRef.current,
      });
      const nextAttempts = [...attemptsRef.current, recorded];
      attemptsRef.current = nextAttempts;
      setQuestionAttempts(nextAttempts);
      logEvent('ATTEMPT_RECORDED', `${recorded.playerName} locked in`);
      setWhoSaidThat(null);
      whoRef.current = null;
      setClickerOpen(false);
      clickerOpenRef.current = false;
      setPendingAnswer(null);
      pendingAnswerRef.current = null;
      pendingClaimRef.current = null;
      setClickerWhoState(null);
      setClickerCorrectState(null);
      setInterruptAlert(false);
      interruptRef.current = false;
      clearAiTimer();
      void closePlayerMic();
      setListening(false);
      const priorLocked = nextAttempts
        .filter(
          (attempt) =>
            attempt.questionId === question.question_id && attempt.playerId !== input.player?.id,
        )
        .map((attempt) => attempt.playerId);
      const names: Record<string, string> = {};
      for (const player of playersRef.current) {
        names[player.id] = player.name;
      }
      const step = lockEveryoneTurn(
        {
          order: answerOrderRef.current,
          turnIndex: everyoneTurnRef.current,
          lockedIds: priorLocked,
        },
        {
          playerId: input.player.id,
          names,
          reason: input.source === 'timeout' || input.timedOut ? 'timeout' : 'answer',
        },
      );
      if (step.rejected || !step.announcement) {
        return;
      }
      everyoneTurnRef.current = step.state.turnIndex;
      setEveryoneTurnIndex(step.state.turnIndex);
      if (!step.listenAfterSpeech) {
        timerArmedRef.current = false;
      }
      if (listenBufferRef.current) {
        clearTimeout(listenBufferRef.current);
        listenBufferRef.current = null;
      }
      persistSessionRef.current();
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      const line = step.announcement;
      setHostLine(line);
      applyPhase('HOST_SPEAKING');
      logEvent('TTS_STARTED', line);
      const listenAfter = step.listenAfterSpeech;
      const speechId = ++everyoneSpeechRef.current;
      const watch = beginWatchedSpeech(line, () => {
        if (speechId !== everyoneSpeechRef.current) {
          return;
        }
        if (!isCurrentSession(input.sessionId) || everyoneClosedRef.current) {
          return;
        }
        if (listenAfter) {
          unlockListening(input.sessionId, question);
          return;
        }
        applyPhase('WAITING_FOR_ANSWERS');
      });
      void (async () => {
        const outcome = await hostSay(line, ttsRequest(input.sessionId));
        if (!watch.live() || speechId !== everyoneSpeechRef.current) {
          return;
        }
        clearSpeechTimer();
        if (!isCurrentSession(input.sessionId) || everyoneClosedRef.current) {
          return;
        }
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        if (!everyoneListeningReady(outcome)) {
          if (outcome === 'stopped') {
            applyPhase('HOST_STOPPED');
            logEvent('TTS_STOPPED');
            return;
          }
          applyPhase('TTS_ERROR');
          setTtsFailed(true);
          logEvent('TTS_ERROR', outcome);
          setHostLine('Host voice failed. Retry, or read it yourself and start listening.');
          return;
        }
        if (listenAfter) {
          unlockListening(input.sessionId, question);
          return;
        }
        applyPhase('WAITING_FOR_ANSWERS');
      })();
    },
    [applyPhase, beginWatchedSpeech, clearAiTimer, clearSpeechTimer, isCurrentSession, logEvent, ttsRequest, unlockListening],
  );
  lockEveryoneRef.current = lockEveryoneAnswer;

  const submitEveryoneRound = useCallback(
    (reveal = false) => {
      if (settingsRef.current.answerMode !== 'everyone' || everyoneClosedRef.current) {
        return;
      }
      const question = currentRef.current;
      if (!question) {
        return;
      }
      everyoneClosedRef.current = true;
      lockedRef.current = true;
      setLocked(true);
      clearAiTimer();
      clearFeedbackTimer();
      void closePlayerMic();
      void stopHostVoice();
      setListening(false);
      hostSpeakingRef.current = false;
      setHostSpeaking(false);
      timerArmedRef.current = false;
      setWhoSaidThat(null);
      whoRef.current = null;
      setClickerOpen(false);
      clickerOpenRef.current = false;
      setPendingAnswer(null);
      pendingAnswerRef.current = null;
      pendingClaimRef.current = null;
      const attempts = attemptsRef.current
        .filter((attempt) => attempt.questionId === question.question_id)
        .map((attempt) => ({
          playerId: attempt.playerId,
          choiceIndex: attempt.answerChoice,
          isCorrect: attempt.isCorrect,
          inputSource: attempt.inputSource,
        }));
      const scored = revealEveryoneRound(playersRef.current, attempts);
      playersRef.current = scored.players;
      setPlayers(scored.players);
      for (const row of scored.reveals) {
        if (row.points > 0) {
          logEvent('SCORE_UPDATED', `${row.playerName} +${row.points}`);
        }
      }
      const points = scored.reveals.reduce((sum, row) => sum + row.points, 0);
      const anyCorrect = scored.reveals.some((row) => row.correct);
      const result: RoundResult = {
        question,
        playerId: null,
        playerName: null,
        choiceIndex: null,
        correct: anyCorrect,
        points,
        responseMs: 0,
        timedOut: false,
        source: reveal ? 'host' : 'tap',
        isBoss: isBossQuestion(question, isBossRef.current),
        everyoneReveals: scored.reveals,
      };
      lastCorrectRef.current = anyCorrect;
      const nextResults = [...resultsRef.current, result];
      resultsRef.current = nextResults;
      setResults(nextResults);
      setLastResult(result);
      setCanAdvance(false);
      setScreen('ROUND_RESULT');
      applyPhase('QUESTION_COMPLETE');
      persistSessionRef.current();
      const summary = everyoneRevealLine(scored.reveals);
      const line = reveal ? `${summary} ${hostCopy.reveal(question.correct_answer)}` : summary;
      if (reveal) {
        logEvent('QUESTION_REVEALED', question.correct_answer);
      }
      applyPhase('HOST_FEEDBACK');
      setHostLine(line);
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      logEvent('HOST_RESPONSE_STARTED', line);
      const live = sessionIdRef.current;
      void (async () => {
        const sayOutcome = await hostSay(line, ttsRequest(live));
        if (!isCurrentSession(live)) {
          return;
        }
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        logEvent('HOST_RESPONSE_FINISHED', sayOutcome);
        applyPhase('HOST_FEEDBACK_TTS_COMPLETE');
        clearFeedbackTimer();
        feedbackTimerRef.current = setTimeout(() => {
          if (!isCurrentSession(live)) {
            return;
          }
          setCanAdvance(true);
          if (settingsRef.current.hostMode === 'FULL_AI_HOST') {
            continueAfterRoundRef.current();
          }
        }, FEEDBACK_PAUSE_MS);
      })();
    },
    [
      applyPhase,
      clearAiTimer,
      clearFeedbackTimer,
      isCurrentSession,
      logEvent,
      ttsRequest,
    ],
  );
  submitEveryoneRef.current = submitEveryoneRound;

  const applyQrReveal = useCallback(
    (reveal: QrRevealPayload, revealHost = false) => {
      const question = currentRef.current;
      if (!question) {
        return;
      }
      const reveals = reveal.results.map((row) => ({
        playerId: row.playerId,
        playerName: row.name,
        choiceIndex: row.choiceIndex,
        correct: row.correct,
        points: row.points,
        answered: row.answered,
      }));
      const scoredPlayers = playersRef.current.map((player) => {
        const board = reveal.scoreboard.find((row) => row.playerId === player.id);
        return board ? { ...player, score: board.score } : player;
      });
      playersRef.current = scoredPlayers;
      setPlayers(scoredPlayers);
      const points = reveals.reduce((sum, row) => sum + row.points, 0);
      const anyCorrect = reveals.some((row) => row.correct);
      const result: RoundResult = {
        question,
        playerId: null,
        playerName: null,
        choiceIndex: null,
        correct: anyCorrect,
        points,
        responseMs: 0,
        timedOut: false,
        source: revealHost ? 'host' : 'tap',
        isBoss: isBossQuestion(question, isBossRef.current),
        everyoneReveals: reveals,
      };
      lastCorrectRef.current = anyCorrect;
      const nextResults = [...resultsRef.current, result];
      resultsRef.current = nextResults;
      setResults(nextResults);
      setLastResult(result);
      setCanAdvance(false);
      setScreen('ROUND_RESULT');
      applyPhase('QUESTION_COMPLETE');
      persistSessionRef.current();
      const summary = everyoneRevealLine(reveals);
      const line = revealHost ? `${summary} ${hostCopy.reveal(question.correct_answer)}` : summary;
      applyPhase('HOST_FEEDBACK');
      setHostLine(line);
      setCanAdvance(true);
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      const live = sessionIdRef.current;
      void (async () => {
        const sayOutcome = await hostSay(line, ttsRequest(live));
        if (!isCurrentSession(live)) {
          return;
        }
        hostSpeakingRef.current = false;
        setHostSpeaking(false);
        logEvent('HOST_RESPONSE_FINISHED', sayOutcome);
        applyPhase('HOST_FEEDBACK_TTS_COMPLETE');
      })();
    },
    [applyPhase, isCurrentSession, logEvent, ttsRequest],
  );

  const submitQrRound = useCallback(() => {
    if (settingsRef.current.answerMode !== 'qr' || everyoneClosedRef.current) {
      return;
    }
    const question = currentRef.current;
    if (!question) {
      return;
    }
    everyoneClosedRef.current = true;
    lockedRef.current = true;
    setLocked(true);
    timerArmedRef.current = false;
    void closePlayerMic();
    void stopHostVoice();
    setListening(false);
    hostSpeakingRef.current = false;
    setHostSpeaking(false);
    qrRevealWaitRef.current = (payload) => applyQrReveal(payload);
    try {
      hostRoomRef.current?.revealRound(question.question_id);
    } catch {
      setLine('Could not reveal the round on player devices.', true);
    }
  }, [applyQrReveal, setLine]);
  submitQrRef.current = submitQrRound;

  const resumeAfterWrong = useCallback(
    (liveSession: string, question: Question) => {
      if (!isCurrentSession(liveSession)) {
        return;
      }
      if (currentRef.current?.question_id !== question.question_id) {
        return;
      }
      interruptRef.current = false;
      setInterruptAlert(false);
      clickerOpenRef.current = false;
      whoRef.current = null;
      pendingAnswerRef.current = null;
      pendingClaimRef.current = null;
      setClickerOpen(false);
      setWhoSaidThat(null);
      setPendingAnswer(null);
      setClickerWhoState(null);
      setClickerCorrectState(null);
      lockedRef.current = false;
      setLocked(false);
      lastCorrectRef.current = null;
      repeatingRef.current = true;
      applyPhase('REPEATING_QUESTION');
      persistSessionRef.current();
      const live = beginSession(question.question_id);
      void readQuestionRef.current(question, questionNumberRef.current, questionTotalRef.current, live, {
        repeating: true,
      });
    },
    [applyPhase, beginSession, isCurrentSession],
  );
  resumeAfterWrongRef.current = resumeAfterWrong;

  const readQuestion = useCallback(
    async (
      question: Question,
      number: number,
      total: number,
      liveSession: string,
      options?: { repeating?: boolean },
    ) => {
      const repeating = Boolean(options?.repeating);
      repeatingRef.current = repeating;
      const boss = isBossQuestion(question, number === total);
      lockedRef.current = false;
      setLocked(false);
      applyPhase(repeating ? 'REPEATING_QUESTION' : 'QUESTION_SELECTED');
      setCurrent(question);
      currentRef.current = question;
      setQuestionNumber(number);
      setIsBoss(boss);
      isBossRef.current = boss;
      setTimeLeft(settingsRef.current.timerSeconds);
      timerArmedRef.current = false;
      startedAtRef.current = 0;
      setBuzzedPlayerId(null);
      buzzedRef.current = null;
      if (!repeating) {
        resetRoundUi();
      } else {
        setClickerOpen(false);
        clickerOpenRef.current = false;
        setWhoSaidThat(null);
        whoRef.current = null;
        setPendingAnswer(null);
        pendingAnswerRef.current = null;
        setInterruptAlert(false);
        interruptRef.current = false;
      }
      setScreen('GAME');
      applyPhase('QUESTION_DISPLAYED');
      logEvent(repeating ? 'REPEAT_QUESTION' : 'QUESTION_LOADED', question.question_id);
      logEvent('DISPLAYED', question.question);
      persistSessionRef.current();

      const utterance = buildQuestionUtterance(question, number, boss);
      setHostLine(utterance);
      applyPhase(repeating ? 'REPEATING_QUESTION' : 'HOST_SPEAKING');
      hostSpeakingRef.current = true;
      setHostSpeaking(true);
      logEvent('TTS_STARTED');

      if (isEarlyShoutArmed(settingsRef.current) && !repeating) {
        beginListening();
      } else {
        void closePlayerMic();
        setListening(false);
      }

      const watch = beginWatchedSpeech(utterance, () => {
        if (!isCurrentSession(liveSession) || everyoneClosedRef.current) {
          return;
        }
        if (settingsRef.current.answerMode === 'everyone') {
          announceTurnRef.current(liveSession, question);
          return;
        }
        unlockListening(liveSession, question);
      });
      const outcome = await speakQuestion(question, number, boss, ttsRequest(liveSession));
      if (!watch.live() || !isCurrentSession(liveSession)) {
        return;
      }
      clearSpeechTimer();

      const interruptInFlight =
        interruptRef.current ||
        clickerOpenRef.current ||
        Boolean(whoRef.current) ||
        lockedRef.current;

      hostSpeakingRef.current = false;
      setHostSpeaking(false);

      if (interruptInFlight) {
        if (outcome === 'stopped') {
          logEvent('TTS_STOPPED', 'interrupt');
        }
        return;
      }

      if (outcome === 'done') {
        if (settingsRef.current.answerMode === 'everyone') {
          announceTurnRef.current(liveSession, question);
          return;
        }
        unlockListening(liveSession, question);
        return;
      }
      if (outcome === 'stopped') {
        applyPhase('HOST_STOPPED');
        logEvent('TTS_STOPPED');
        return;
      }
      applyPhase('TTS_ERROR');
      setTtsFailed(true);
      logEvent('TTS_ERROR', outcome);
      setHostLine('Host voice failed. Retry, or read it yourself and start listening.');
    },
    [
      applyPhase,
      beginListening,
      beginWatchedSpeech,
      clearSpeechTimer,
      isCurrentSession,
      logEvent,
      resetRoundUi,
      ttsRequest,
      unlockListening,
    ],
  );
  readQuestionRef.current = readQuestion;

  const openQuestion = useCallback(
    (question: Question, number: number, total: number) => {
      attemptsRef.current = [];
      lockoutsRef.current = resetLockouts();
      setQuestionAttempts([]);
      setLockoutPlayerIds([]);
      setWrongOverlay(null);
      repeatingRef.current = false;
      everyoneClosedRef.current = false;
      if (settingsRef.current.answerMode === 'qr') {
        const strip = qrPlayersRef.current.map((player) => ({
          playerId: player.id,
          name: player.name,
          emoji: player.avatar,
          lockedIn: false,
        }));
        qrLockStripRef.current = strip;
        setQrLockStrip(strip);
      }
      if (settingsRef.current.answerMode === 'everyone') {
        const ids = everyoneRosterIds(
          playersRef.current,
          tiebreakRef.current,
          tiebreakLeadersRef.current,
        );
        const order = shuffleAnswerOrder(ids, previousFirstRef.current);
        previousFirstRef.current = order[0] ?? previousFirstRef.current;
        answerOrderRef.current = order;
        everyoneTurnRef.current = 0;
        setAnswerOrder(order);
        setEveryoneTurnIndex(0);
      }
      const live = beginSession(question.question_id);
      logEvent('NEXT_QUESTION', `${number}/${total}`);
      void readQuestion(question, number, total, live);
      persistSessionRef.current();
    },
    [beginSession, logEvent, readQuestion],
  );

  const mapRoomPlayers = (roomPlayers: RoomPlayer[]): Player[] =>
    roomPlayers.map((player) => ({
      id: player.id,
      name: player.name,
      emoji: player.avatar,
      score: player.score,
      enrolled: false,
      tapOnly: true,
    }));

  const attachHostRoom = useCallback((client: HostRoomClient) => {
    client.on((event) => {
      if (event.type === 'lobby') {
        setQrPlayers(event.players);
        qrPlayersRef.current = event.players;
        if (settingsRef.current.answerMode === 'qr') {
          setPlayers(mapRoomPlayers(event.players).map((player) => {
            const currentPlayer = playersRef.current.find((entry) => entry.id === player.id);
            return currentPlayer ? { ...player, score: currentPlayer.score } : player;
          }));
        }
      }
      if (event.type === 'player_locked') {
        const next = applyLockNotice(qrLockStripRef.current, { playerId: event.playerId });
        qrLockStripRef.current = next;
        setQrLockStrip(next);
        if (allPlayersLocked(next)) {
          submitQrRef.current();
        }
      }
      if (event.type === 'reveal') {
        qrRevealWaitRef.current?.(event);
        qrRevealWaitRef.current = null;
      }
    });
  }, []);

  const setRoomServerUrl = useCallback((url: string) => {
    setRoomServerUrlState(url);
    setRoomServerStatus('idle');
  }, []);

  const testRoomServerConnection = useCallback(() => {
    void (async () => {
      const url = normalizeServerUrl(roomServerUrlRef.current);
      setRoomServerUrlState(url);
      const ok = await testRoomServer(url);
      setRoomServerStatus(ok ? 'connected' : 'offline');
      if (ok) {
        void saveRoomServerUrl(url);
      }
    })();
  }, []);

  const createQrRoom = useCallback(() => {
    void (async () => {
      const url = normalizeServerUrl(roomServerUrlRef.current);
      setRoomServerUrlState(url);
      void saveRoomServerUrl(url);
      hostRoomRef.current?.close();
      localPlayerRef.current?.close();
      localPlayerRef.current = null;
      setLocalHostPlayerId(null);
      const client = new HostRoomClient(url);
      try {
        await client.connect();
      } catch {
        setRoomServerStatus('offline');
        setLine('Room server is offline. Start it on your computer, then try again.', true);
        return;
      }
      hostRoomRef.current = client;
      attachHostRoom(client);
      const created = await new Promise<{ code: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Room server did not create a room')), 4000);
        const off = client.on((event) => {
          if (event.type === 'room_created') {
            clearTimeout(timer);
            off();
            resolve(event);
          }
        });
        client.createRoom();
      });
      setQrRoomCode(created.code);
      setQrJoinUrl(joinUrlForRoom(url, created.code));
      setQrPlayers([]);
      setRoomServerStatus('connected');
      setSettings((prev) => ({ ...prev, answerMode: 'qr', beatTheAi: false, voiceEnabled: false }));
      settingsRef.current = { ...settingsRef.current, answerMode: 'qr', beatTheAi: false, voiceEnabled: false };
      setScreen('QR_LOBBY');
      setLine('Scan the QR code to join.');
    })();
  }, [attachHostRoom, setLine]);

  const kickQrPlayer = useCallback((playerId: string) => {
    hostRoomRef.current?.kickPlayer(playerId);
    if (localHostPlayerId === playerId) {
      localPlayerRef.current?.close();
      localPlayerRef.current = null;
      setLocalHostPlayerId(null);
    }
  }, [localHostPlayerId]);

  const addLocalHostPlayer = useCallback(() => {
    void (async () => {
      if (!qrRoomCode || localPlayerRef.current) {
        return;
      }
      const client = new LocalPlayerClient(roomServerUrlRef.current, qrRoomCode);
      try {
        const joined = await client.join('Host', '🎮');
        localPlayerRef.current = client;
        setLocalHostPlayerId(joined.playerId);
      } catch {
        setLine('Could not add a host player.', true);
      }
    })();
  }, [qrRoomCode, setLine]);

  const lockLocalHostAnswer = useCallback((choiceIndex: number) => {
    const question = currentRef.current;
    if (!question || !localPlayerRef.current || everyoneClosedRef.current) {
      return;
    }
    localPlayerRef.current.submit(question.question_id, choiceIndex);
  }, []);

  const startQrMatch = useCallback(() => {
    if (qrPlayersRef.current.length < 1) {
      setLine('Wait for at least one player to join.', true);
      return;
    }
    try {
      hostRoomRef.current?.startGame();
    } catch {
      setLine('Could not start the room.', true);
      return;
    }
    const roster = mapRoomPlayers(qrPlayersRef.current).map((player) => ({ ...player, score: 0 }));
    setPlayers(roster);
    playersRef.current = roster;
    const cfg = settingsRef.current;
    const deck = pickDeck(cfg.questionCount, cfg.difficulty);
    const firstDifficulty: QuestionDifficulty =
      cfg.difficulty === 'easy' ? 'easy' : cfg.difficulty === 'hard' ? 'hard' : 'medium';
    const { next, rest } = takeMatching(deck, firstDifficulty);
    questionOrderRef.current = [next.question_id, ...rest.map((q) => q.question_id)];
    const created = createGameSession({
      settings: cfg,
      players: roster,
      questionOrder: questionOrderRef.current,
      remainingQuestionIds: rest.map((q) => q.question_id),
      currentQuestionId: next.question_id,
      questionNumber: 1,
    });
    gameSessionIdRef.current = created.id;
    gameSessionNameRef.current = created.name;
    gameSessionCreatedRef.current = created.createdAt;
    void gameSessionStore.saveSession(created).then(() => {
      void refreshSessionLists();
    });
    setRemaining(rest);
    remainingRef.current = rest;
    setAdaptiveLevel(firstDifficulty);
    adaptiveRef.current = firstDifficulty;
    setResults([]);
    resultsRef.current = [];
    previousFirstRef.current = null;
    everyoneClosedRef.current = false;
    setLastResult(null);
    setEventLog([]);
    tiebreakRef.current = false;
    setTiebreakActive(false);
    setTiebreakLeaderIds([]);
    tiebreakLeadersRef.current = [];
    resetPersonalityHistory();
    openQuestion(next, 1, cfg.questionCount);
  }, [openQuestion, refreshSessionLists, setLine]);

  const startMatch = useCallback(() => {
    const cfg = settingsRef.current;
    const humans = playersRef.current.filter((p) => !p.isAi);
    if (cfg.voiceEnabled && humans.some((p) => !p.voiceReady && !p.tapOnly)) {
      setScreen('VOICE_CHECK');
      setLine('Train or skip each voice before the host starts listening.');
      return;
    }
    const roster = withAi(playersRef.current, cfg.beatTheAi).map((p) => ({
      ...p,
      score: 0,
    }));
    setPlayers(roster);
    const deck = pickDeck(cfg.questionCount, cfg.difficulty);
    const firstDifficulty: QuestionDifficulty =
      cfg.difficulty === 'easy' ? 'easy' : cfg.difficulty === 'hard' ? 'hard' : 'medium';
    const { next, rest } = takeMatching(deck, firstDifficulty);
    questionOrderRef.current = [next.question_id, ...rest.map((q) => q.question_id)];
    const created = createGameSession({
      settings: cfg,
      players: roster,
      questionOrder: questionOrderRef.current,
      remainingQuestionIds: rest.map((q) => q.question_id),
      currentQuestionId: next.question_id,
      questionNumber: 1,
    });
    gameSessionIdRef.current = created.id;
    gameSessionNameRef.current = created.name;
    gameSessionCreatedRef.current = created.createdAt;
    void gameSessionStore.saveSession(created).then(() => {
      void refreshSessionLists();
    });
    setRemaining(rest);
    remainingRef.current = rest;
    setAdaptiveLevel(firstDifficulty);
    adaptiveRef.current = firstDifficulty;
    setResults([]);
    resultsRef.current = [];
    setTurnIndex(0);
    turnRef.current = 0;
    previousFirstRef.current = null;
    everyoneClosedRef.current = false;
    setLastResult(null);
    setEventLog([]);
    tiebreakRef.current = false;
    setTiebreakActive(false);
    setTiebreakLeaderIds([]);
    tiebreakLeadersRef.current = [];
    resetPersonalityHistory();
    openQuestion(next, 1, cfg.questionCount);
  }, [openQuestion, refreshSessionLists]);

  const buzzIn = useCallback(
    (playerId: string) => {
      if (!canAcceptAnswers(phaseRef.current) || hostSpeakingRef.current) {
        return;
      }
      if (lockedRef.current || buzzedRef.current) {
        return;
      }
      if (tiebreakRef.current && !tiebreakLeadersRef.current.includes(playerId)) {
        setLine('Sudden death is only for the leaders.', true);
        return;
      }
      buzzedRef.current = playerId;
      setBuzzedPlayerId(playerId);
      beginListening();
    },
    [beginListening, setLine],
  );

  const claimAnswer = useCallback(
    (playerId: string) => {
      const pending = pendingClaimRef.current;
      const player = playersRef.current.find((p) => p.id === playerId);
      if (!pending || !player) {
        return;
      }
      if (
        isPlayerLockedOut(
          lockoutsRef.current,
          player.id,
          settingsRef.current.wrongAnswerLockout !== false,
        )
      ) {
        setLine('That player is locked out on this question.', true);
        return;
      }
      if (tiebreakRef.current && !tiebreakLeadersRef.current.includes(player.id)) {
        setLine('Sudden death is only for the leaders.', true);
        return;
      }
      pendingClaimRef.current = null;
      setWhoSaidThat(null);
      whoRef.current = null;
      logEvent('SPEAKER_IDENTIFIED', player.name);
      resolveRound({
        player,
        choiceIndex: pending.choiceIndex,
        source: 'claim',
        responseMs: pending.responseMs,
        timedOut: false,
        sessionId: sessionIdRef.current,
      });
    },
    [logEvent, resolveRound, setLine],
  );

  const resetTiebreak = useCallback(() => {
    tiebreakRef.current = false;
    setTiebreakActive(false);
    setTiebreakLeaderIds([]);
    tiebreakLeadersRef.current = [];
  }, []);

  const applyTiebreak = useCallback(
    (leaders: Player[]) => {
      const ids = leaders.map((player) => player.id);
      tiebreakRef.current = true;
      setTiebreakActive(true);
      setTiebreakLeaderIds(ids);
      tiebreakLeadersRef.current = ids;
    },
    [],
  );

  const refillDeck = useCallback((): Question[] => {
    const used = new Set(questionOrderRef.current);
    if (currentRef.current) {
      used.add(currentRef.current.question_id);
    }
    let pool = QUESTIONS.filter((question) => question.active !== false && !used.has(question.question_id));
    if (pool.length === 0) {
      pool = QUESTIONS.filter(
        (question) => question.active !== false && question.question_id !== currentRef.current?.question_id,
      );
    }
    return shuffle(pool);
  }, []);

  const dealNextQuestion = useCallback(() => {
    const cfg = settingsRef.current;
    if (remainingRef.current.length === 0) {
      const extra = refillDeck();
      remainingRef.current = extra;
      setRemaining(extra);
    }
    const recent = resultsRef.current.map((r) => r.correct);
    let target = adaptiveRef.current;
    if (cfg.difficulty === 'adaptive') {
      target = nextAdaptiveDifficulty(recent, adaptiveRef.current);
      setAdaptiveLevel(target);
      adaptiveRef.current = target;
    } else {
      target = cfg.difficulty === 'easy' ? 'easy' : 'hard';
    }
    const { next, rest } = takeMatching(remainingRef.current, target);
    questionOrderRef.current = [...questionOrderRef.current, next.question_id];
    setRemaining(rest);
    remainingRef.current = rest;
    if (cfg.answerMode === 'turn') {
      const eligible = tiebreakRef.current
        ? playersRef.current.filter((p) => tiebreakLeadersRef.current.includes(p.id))
        : playersRef.current;
      const nextTurn = (turnRef.current + 1) % Math.max(eligible.length || playersRef.current.length, 1);
      setTurnIndex(nextTurn);
      turnRef.current = nextTurn;
    }
    openQuestion(next, questionNumberRef.current + 1, cfg.questionCount);
  }, [openQuestion, refillDeck]);

  const finishGame = useCallback(
    (winner?: Player | null) => {
      const detection = detectLeaders(playersRef.current);
      const champ = winner ?? neverRandomWinner(detection.leaders);
      if (!champ) {
        applyTiebreak(detection.leaders);
        const line = hostTieLine(
          detection.leaders.map((p) => p.name).join(' and '),
          detection.score,
        );
        logEvent('TIE_DECLARED', tieAnnouncement(detection.leaders, detection.score));
        logEvent('TIEBREAKER_STARTED', detection.leaders.map((p) => p.name).join(', '));
        setHostLine(line);
        void (async () => {
          await hostSay(line);
          dealNextQuestion();
        })();
        return;
      }
      const roster = [
        champ,
        ...playersRef.current.filter((player) => player.id !== champ.id),
      ];
      const nextBoard = mergeLeaderboard(leaderboard, roster);
      setLeaderboard(nextBoard);
      void saveLeaderboard(nextBoard);
      const snap = snapshotSession();
      if (snap) {
        void gameSessionStore.saveSession({ ...snap, status: 'completed' }).then(() => {
          void refreshSessionLists();
        });
      }
      gameSessionIdRef.current = null;
      resetTiebreak();
      setScreen('FINAL');
      applyPhase('IDLE');
      logEvent('WINNER_DECLARED', champ.name);
      setLine(pickWinnerLine(champ.name));
    },
    [
      applyPhase,
      applyTiebreak,
      dealNextQuestion,
      leaderboard,
      logEvent,
      refreshSessionLists,
      resetTiebreak,
      setLine,
      snapshotSession,
    ],
  );

  const continueAfterRound = useCallback(() => {
    clearFeedbackTimer();
    void stopHostVoice();
    hostSpeakingRef.current = false;
    setHostSpeaking(false);
    const cfg = settingsRef.current;
    const decision = evaluateMatchEnd({
      players: playersRef.current,
      winCondition: cfg.winCondition ?? 'QUESTION_LIMIT',
      pointTarget: cfg.pointTarget ?? 500,
      questionsPlayed: questionNumberRef.current,
      questionLimit: cfg.questionCount,
      remainingCount: remainingRef.current.length,
      inTiebreak: tiebreakRef.current,
    });

    if (decision.kind === 'winner') {
      if (settingsRef.current.answerMode === 'qr') {
        try {
          hostRoomRef.current?.endGame();
        } catch {
          // Player devices can refresh to see the last scoreboard.
        }
      }
      finishGame(decision.winner);
      return;
    }

    if (decision.kind === 'tiebreak') {
      const firstEntry = !tiebreakRef.current;
      applyTiebreak(decision.detection.leaders);
      if (firstEntry) {
        const names = decision.detection.leaders.map((p) => p.name).join(' and ');
        const line = hostTieLine(names, decision.detection.score);
        logEvent('TIE_DECLARED', tieAnnouncement(decision.detection.leaders, decision.detection.score));
        logEvent('TIEBREAKER_STARTED', names);
        setHostLine(line);
        void (async () => {
          await hostSay(line);
          dealNextQuestion();
        })();
        return;
      }
      dealNextQuestion();
      return;
    }

    if (settingsRef.current.answerMode === 'qr') {
      try {
        hostRoomRef.current?.nextQuestion();
      } catch {
        // The next push_question still updates player devices.
      }
    }
    dealNextQuestion();
  }, [applyTiebreak, clearFeedbackTimer, dealNextQuestion, finishGame, logEvent]);

  continueAfterRoundRef.current = continueAfterRound;

  const rematch = useCallback(() => {
    resetTiebreak();
    setPlayers((prev) => prev.map((p) => ({ ...p, score: 0 })));
    setResults([]);
    setLastResult(null);
    setCurrent(null);
    applyPhase('IDLE');
    setScreen('LOBBY');
    const names = playersRef.current.map((p) => p.name).join(', ');
    setLine(hostCopy.lobby(names));
  }, [applyPhase, resetTiebreak, setLine]);

  const playAgain = useCallback(() => {
    resetTiebreak();
    const cleared = playersRef.current.map((p) => ({ ...p, score: 0 }));
    playersRef.current = cleared;
    setPlayers(cleared);
    setResults([]);
    resultsRef.current = [];
    setLastResult(null);
    startMatch();
  }, [resetTiebreak, startMatch]);

  const abandonActiveGame = useCallback(() => {
    const snap = snapshotSession();
    if (snap) {
      void gameSessionStore.saveSession({ ...snap, status: 'abandoned' }).then(() => {
        void refreshSessionLists();
      });
    }
    gameSessionIdRef.current = null;
    resetTiebreak();
    clearAiTimer();
    clearFeedbackTimer();
    void closePlayerMic();
    void stopHostVoice();
    hostSpeakingRef.current = false;
    setHostSpeaking(false);
    setListening(false);
    timerArmedRef.current = false;
    applyPhase('IDLE');
    setScreen('HOME');
    setLocked(false);
    lockedRef.current = false;
    setCurrent(null);
    currentRef.current = null;
    resetRoundUi();
    setLine(hostCopy.welcome, false);
  }, [
    applyPhase,
    clearAiTimer,
    clearFeedbackTimer,
    refreshSessionLists,
    resetRoundUi,
    resetTiebreak,
    setLine,
    snapshotSession,
  ]);

  const pauseRound = useCallback(() => {
    if (pausedRef.current || lockedRef.current) {
      return;
    }
    pausedFromRef.current = phaseRef.current;
    pausedRef.current = true;
    setPaused(true);
    applyPhase('PAUSED');
    void closePlayerMic();
    setListening(false);
    if (hostSpeakingRef.current) {
      void stopHostVoice();
      hostSpeakingRef.current = false;
      setHostSpeaking(false);
    }
    logEvent('PAUSED');
    persistSessionRef.current();
  }, [applyPhase, logEvent]);

  const resumeRound = useCallback(() => {
    if (!pausedRef.current) {
      return;
    }
    pausedRef.current = false;
    setPaused(false);
    logEvent('RESUMED');
    const from = pausedFromRef.current;
    const question = currentRef.current;
    if (!question) {
      return;
    }
    if (from === 'HOST_SPEAKING' || from === 'QUESTION_DISPLAYED' || from === 'QUESTION_SELECTED') {
      void readQuestion(
        question,
        questionNumberRef.current,
        questionTotalRef.current,
        sessionIdRef.current,
      );
      return;
    }
    applyPhase('WAITING_FOR_ANSWERS');
    beginListening();
  }, [applyPhase, beginListening, logEvent, readQuestion]);

  const repeatQuestion = useCallback(() => {
    const question = currentRef.current;
    if (!question || lockedRef.current) {
      return;
    }
    logEvent('REPEAT_QUESTION');
    clearAiTimer();
    void closePlayerMic();
    void stopHostVoice();
    setListening(false);
    const live = beginSession(question.question_id);
    void readQuestion(question, questionNumberRef.current, questionTotalRef.current, live);
  }, [beginSession, clearAiTimer, logEvent, readQuestion]);

  const skipQuestion = useCallback(() => {
    if (screen === 'ROUND_RESULT' || phaseRef.current === 'QUESTION_COMPLETE') {
      continueAfterRound();
      return;
    }
    logEvent('SKIP_QUESTION');
    lockedRef.current = false;
    setLocked(false);
    resolveRound({
      player: null,
      choiceIndex: null,
      source: 'skip',
      responseMs: 0,
      timedOut: true,
      sessionId: sessionIdRef.current,
    });
  }, [continueAfterRound, logEvent, resolveRound, screen]);

  const revealAnswer = useCallback(() => {
    const question = currentRef.current;
    if (!question) {
      return;
    }
    lockedRef.current = false;
    setLocked(false);
    resolveRound({
      player: null,
      choiceIndex: correctChoiceIndex(question),
      source: 'host',
      responseMs: 0,
      timedOut: false,
      sessionId: sessionIdRef.current,
    });
  }, [resolveRound]);

  const identifyPlayer = useCallback(() => {
    const pending = pendingAnswerRef.current;
    if (pending) {
      setClickerOpen(true);
      clickerOpenRef.current = true;
      applyPhase('SPEAKER_IDENTIFICATION');
      return;
    }
    const claim = pendingClaimRef.current;
    if (claim) {
      setWhoSaidThat({
        transcript: currentRef.current?.choices[claim.choiceIndex] ?? 'that',
        choiceIndex: claim.choiceIndex,
      });
      applyPhase('SPEAKER_IDENTIFICATION');
      return;
    }
    setLine('I need a player and an answer before I can grade.', true);
  }, [applyPhase, setLine]);

  const saveGameNow = useCallback(() => {
    persistSession();
    logEvent('SESSION_SAVED');
    setLine('Game saved.', false);
  }, [logEvent, persistSession, setLine]);

  const applySavedSession = useCallback((session: GameSession) => {
    gameSessionIdRef.current = session.id;
    gameSessionNameRef.current = session.name;
    gameSessionCreatedRef.current = session.createdAt;
    questionOrderRef.current = session.questionOrder;
    const remaining = session.remainingQuestionIds
      .map((id) => questionById(id))
      .filter((q): q is Question => Boolean(q));
    remainingRef.current = remaining;
    setRemaining(remaining);
    const currentQ = session.currentQuestionId
      ? questionById(session.currentQuestionId)
      : null;
    setCurrent(currentQ ?? null);
    currentRef.current = currentQ ?? null;
    setPlayers(session.players);
    setSettings({ ...DEFAULT_SETTINGS, ...session.settings });
    settingsRef.current = { ...DEFAULT_SETTINGS, ...session.settings };
    setQuestionNumber(session.questionNumber);
    questionNumberRef.current = session.questionNumber;
    setResults(session.results);
    resultsRef.current = session.results;
    setQuestionAttempts(session.questionAttempts);
    attemptsRef.current = session.questionAttempts;
    setLockoutPlayerIds(session.lockoutPlayerIds);
    lockoutsRef.current = session.lockoutPlayerIds;
    setAdaptiveLevel(session.adaptiveLevel);
    adaptiveRef.current = session.adaptiveLevel;
    setTurnIndex(session.turnIndex);
    turnRef.current = session.turnIndex;
    const resumeLeaders = session.tiebreakActive
      ? detectLeaders(session.players).leaders.map((player) => player.id)
      : [];
    let restoredOrder = session.answerOrder ?? [];
    let restoredTurn = session.everyoneTurnIndex ?? 0;
    const restoredPrevious = session.previousFirstPlayerId ?? null;
    if (session.settings.answerMode === 'everyone' && restoredOrder.length === 0) {
      restoredOrder = shuffleAnswerOrder(
        everyoneRosterIds(session.players, Boolean(session.tiebreakActive), resumeLeaders),
        restoredPrevious,
      );
      restoredTurn = 0;
    }
    answerOrderRef.current = restoredOrder;
    setAnswerOrder(restoredOrder);
    everyoneTurnRef.current = restoredTurn;
    setEveryoneTurnIndex(restoredTurn);
    previousFirstRef.current = restoredOrder[0] ?? restoredPrevious;
    everyoneClosedRef.current = false;
    setIsBoss(session.isBoss);
    isBossRef.current = session.isBoss;
    setEventLog(session.eventLog);
    eventLogRef.current = session.eventLog;
    setPendingAnswer(session.pendingAnswer);
    pendingAnswerRef.current = session.pendingAnswer;
    setBuzzedPlayerId(session.buzzedPlayerId);
    buzzedRef.current = session.buzzedPlayerId;
    setLastResult(null);
    setCanAdvance(false);
    setWrongOverlay(null);
    lockedRef.current = false;
    setLocked(false);
    setPaused(false);
    pausedRef.current = false;
    sessionIdRef.current = session.questionSessionId || createQuestionSessionId(
      session.currentQuestionId ?? 'resume',
    );
    setSessionId(sessionIdRef.current);
    resumeTimeLeftRef.current = Math.max(1, Math.round(session.remainingTimeMs / 1000));
    configureHostVoice(session.settings.hostVoice ?? 'british-female');
    const resumeTie = Boolean(session.tiebreakActive);
    tiebreakRef.current = resumeTie;
    setTiebreakActive(resumeTie);
    const leaderIds = resumeTie ? detectLeaders(session.players).leaders.map((p) => p.id) : [];
    setTiebreakLeaderIds(leaderIds);
    tiebreakLeadersRef.current = leaderIds;
  }, []);

  const continueSavedGame = useCallback(
    (id?: string) => {
      void (async () => {
        const session = id
          ? await gameSessionStore.loadSession(id)
          : (await gameSessionStore.loadActiveSession()) ??
            (await gameSessionStore.unfinishedSessions().then(async (rows) =>
              rows[0] ? gameSessionStore.loadSession(rows[0].id) : null,
            ));
        if (!session || !session.currentQuestionId) {
          setLine('No saved game to continue.', false);
          return;
        }
        const question = questionById(session.currentQuestionId);
        if (!question) {
          setLine('That saved question is no longer in the bank.', false);
          return;
        }
        applySavedSession(session);
        setCrashRecovery(null);
        setScreen('GAME');
        applyPhase('QUESTION_DISPLAYED');
        logEvent('SESSION_RESUMED', session.id);
        setResumeCountdown(3);
        let count = 3;
        const tick = setInterval(() => {
          count -= 1;
          if (count <= 0) {
            clearInterval(tick);
            setResumeCountdown(null);
            const live = beginSession(question.question_id);
            void readQuestionRef.current(
              question,
              session.questionNumber,
              session.questionTotal,
              live,
              { repeating: session.questionAttempts.some((a) => !a.isCorrect) },
            );
            return;
          }
          setResumeCountdown(count);
        }, 1000);
      })();
    },
    [applyPhase, applySavedSession, beginSession, logEvent, setLine],
  );

  const renameSavedGame = useCallback((id: string, name: string) => {
    void gameSessionStore.renameSession(id, name).then(() => {
      void refreshSessionLists();
    });
  }, [refreshSessionLists]);

  const deleteSavedGame = useCallback((id: string) => {
    void gameSessionStore.deleteSession(id).then(() => {
      if (crashRecovery?.id === id) {
        setCrashRecovery(null);
      }
      void refreshSessionLists();
    });
  }, [crashRecovery?.id, refreshSessionLists]);

  const stopHostSpeaking = useCallback(() => {
    if (!hostSpeakingRef.current) {
      return;
    }
    void stopHostVoice();
  }, []);

  const retryHostSpeech = useCallback(() => {
    const question = currentRef.current;
    if (!question) {
      return;
    }
    setTtsFailed(false);
    void readQuestion(
      question,
      questionNumberRef.current,
      questionTotalRef.current,
      sessionIdRef.current,
    );
  }, [readQuestion]);

  const skipToListening = useCallback(() => {
    const question = currentRef.current;
    if (!question || lockedRef.current) {
      return;
    }
    if (phaseRef.current !== 'TTS_ERROR' && phaseRef.current !== 'HOST_STOPPED') {
      return;
    }
    hostSpeakingRef.current = false;
    setHostSpeaking(false);
    setTtsFailed(false);
    logEvent('TTS_FINISHED', 'manual-read');
    unlockListening(sessionIdRef.current, question);
  }, [logEvent, unlockListening]);

  const setClickerWho = useCallback((who: ClickerWho) => {
    setClickerWhoState(who);
    if (who !== 'unknown' && who !== 'ai') {
      logEvent('SPEAKER_IDENTIFIED', who);
    }
  }, [logEvent]);

  const setClickerCorrect = useCallback((value: boolean | null) => {
    setClickerCorrectState(value);
  }, []);

  const confirmClicker = useCallback(() => {
    const pending = pendingAnswerRef.current;
    const who = clickerWho;
    if (!pending || !who || who === 'unknown') {
      return;
    }
    const roster = playersRef.current;
    let player: Player | null = null;
    if (who === 'ai') {
      player = roster.find((p) => p.isAi) ?? { ...AI_PLAYER, score: 0 };
    } else {
      player = roster.find((p) => p.id === who) ?? null;
    }
    if (!player) {
      return;
    }
    if (
      isPlayerLockedOut(
        lockoutsRef.current,
        player.id,
        settingsRef.current.wrongAnswerLockout !== false,
      )
    ) {
      setLine('That player is locked out on this question.', true);
      return;
    }
    if (pending.suggestedPlayerId && pending.suggestedPlayerId !== player.id) {
      logEvent('SPEAKER_CORRECTED', `${pending.suggestedPlayerId} → ${player.id}`);
    }
    resolveRound({
      player,
      choiceIndex: pending.choiceIndex,
      source: who === 'ai' ? 'ai' : 'clicker',
      responseMs: pending.responseMs,
      timedOut: false,
      correctOverride: clickerCorrect ?? undefined,
      sessionId: sessionIdRef.current,
    });
  }, [clickerCorrect, clickerWho, logEvent, resolveRound, setLine]);

  const logSpeakerCorrection = useCallback(
    (fromId: string | null, toId: string) => {
      logEvent('SPEAKER_CORRECTED', `${fromId ?? 'unknown'} → ${toId}`);
    },
    [logEvent],
  );

  const logTranscriptCorrection = useCallback(
    (fromText: string, toText: string) => {
      logEvent('TRANSCRIPT_CORRECTED', `${fromText} → ${toText}`);
    },
    [logEvent],
  );

  useEffect(() => {
    if (
      screen !== 'GAME' ||
      (!isWaitingForAnswers(phase) && phase !== 'LISTENING_FOR_PLAYERS') ||
      locked ||
      paused ||
      whoSaidThat ||
      clickerOpen ||
      !timerArmedRef.current
    ) {
      return;
    }
    const id = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          if (settingsRef.current.answerMode === 'qr') {
            submitQrRef.current();
          } else if (settingsRef.current.answerMode === 'everyone') {
            const activeId = answerOrderRef.current[everyoneTurnRef.current];
            const active = playersRef.current.find((player) => player.id === activeId);
            if (active) {
              lockEveryoneRef.current({
                player: active,
                choiceIndex: null,
                source: 'timeout',
                responseMs: everyoneTurnSeconds(settingsRef.current.everyoneTurnSeconds) * 1000,
                timedOut: true,
                correctOverride: false,
                sessionId: sessionIdRef.current,
              });
            }
          } else if (shouldAutoResolveOnTimeout(settingsRef.current.answerMode)) {
            resolveRound({
              player: null,
              choiceIndex: null,
              source: 'timeout',
              responseMs: settingsRef.current.timerSeconds * 1000,
              timedOut: true,
              sessionId: sessionIdRef.current,
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [clickerOpen, locked, paused, phase, resolveRound, screen, whoSaidThat, questionNumber]);

  useEffect(
    () => () => {
      clearAiTimer();
      clearFeedbackTimer();
      void closePlayerMic();
    },
    [clearAiTimer, clearFeedbackTimer],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        persistSessionRef.current();
      }
    });
    return () => sub.remove();
  }, []);

  const value = useMemo<GameContextValue>(
    () => ({
      screen,
      players,
      settings,
      leaderboard,
      voice,
      hostLine,
      transcript,
      listening,
      current,
      questionNumber,
      questionTotal: settings.questionCount,
      timeLeft,
      locked,
      isBoss,
      multiplier,
      buzzedPlayerId,
      turnPlayerId,
      whoSaidThat,
      lastResult,
      results,
      hydrated,
      phase,
      banner,
      sessionId,
      hostSpeaking,
      pendingAnswer,
      clickerOpen,
      clickerWho,
      clickerCorrect,
      paused,
      canAdvance,
      eventLog,
      ttsFailed,
      interruptAlert,
      questionAttempts,
      answerOrder,
      lockoutPlayerIds,
      wrongOverlay,
      resumeCountdown,
      sessionSummaries,
      activeSessionSummary:
        sessionSummaries.find((row) => row.status === 'in_progress') ?? null,
      crashRecovery,
      goHome,
      goSetup,
      goHostQr,
      goPastGames,
      applyQuickMode,
      setPlayerName,
      setPlayerEmoji,
      addPlayer,
      removePlayer,
      loadFamily,
      patchSettings,
      continueToVoiceCheck,
      voiceProfiles,
      completeVoiceEnrollment,
      deleteVoiceProfile,
      skipPlayerVoice,
      skipVoiceAndLobby,
      finishVoiceCheck,
      startMatch,
      submitAnswer,
      submitEveryoneRound,
      submitQrRound,
      tapChoice,
      roomServerUrl,
      roomServerStatus,
      setRoomServerUrl,
      testRoomServerConnection,
      createQrRoom,
      qrRoomCode,
      qrJoinUrl,
      qrPlayers,
      qrLockStrip,
      localHostPlayerId,
      kickQrPlayer,
      addLocalHostPlayer,
      startQrMatch,
      lockLocalHostAnswer,
      buzzIn,
      claimAnswer,
      continueAfterRound,
      rematch,
      playAgain,
      listenNow,
      pauseRound,
      resumeRound,
      repeatQuestion,
      skipQuestion,
      revealAnswer,
      identifyPlayer,
      saveGameNow,
      continueSavedGame,
      renameSavedGame,
      deleteSavedGame,
      dismissCrashRecovery,
      stopHostSpeaking,
      retryHostSpeech,
      skipToListening,
      setClickerWho,
      setClickerCorrect,
      confirmClicker,
      logSpeakerCorrection,
      logTranscriptCorrection,
      tiebreakActive,
      tiebreakLeaderIds,
      abandonActiveGame,
    }),
    [
      abandonActiveGame,
      addPlayer,
      applyQuickMode,
      banner,
      buzzIn,
      buzzedPlayerId,
      canAdvance,
      claimAnswer,
      clickerCorrect,
      clickerOpen,
      clickerWho,
      confirmClicker,
      continueAfterRound,
      continueSavedGame,
      completeVoiceEnrollment,
      deleteVoiceProfile,
      continueToVoiceCheck,
      crashRecovery,
      current,
      deleteSavedGame,
      dismissCrashRecovery,
      eventLog,
      finishVoiceCheck,
      goHome,
      goHostQr,
      goPastGames,
      goSetup,
      hostLine,
      hostSpeaking,
      hydrated,
      identifyPlayer,
      interruptAlert,
      isBoss,
      lockoutPlayerIds,
      lastResult,
      leaderboard,
      listening,
      listenNow,
      loadFamily,
      locked,
      logSpeakerCorrection,
      logTranscriptCorrection,
      multiplier,
      patchSettings,
      pauseRound,
      paused,
      pendingAnswer,
      phase,
      playAgain,
      players,
      questionAttempts,
      answerOrder,
      questionNumber,
      rematch,
      removePlayer,
      renameSavedGame,
      repeatQuestion,
      resumeCountdown,
      revealAnswer,
      results,
      resumeRound,
      retryHostSpeech,
      saveGameNow,
      sessionSummaries,
      sessionId,
      setClickerCorrect,
      setClickerWho,
      setPlayerEmoji,
      setPlayerName,
      settings,
      skipPlayerVoice,
      skipQuestion,
      skipToListening,
      skipVoiceAndLobby,
      startMatch,
      stopHostSpeaking,
      submitAnswer,
      submitEveryoneRound,
      submitQrRound,
      tapChoice,
      roomServerUrl,
      roomServerStatus,
      setRoomServerUrl,
      testRoomServerConnection,
      createQrRoom,
      qrRoomCode,
      qrJoinUrl,
      qrPlayers,
      qrLockStrip,
      localHostPlayerId,
      kickQrPlayer,
      addLocalHostPlayer,
      startQrMatch,
      lockLocalHostAnswer,
      tiebreakActive,
      tiebreakLeaderIds,
      timeLeft,
      transcript,
      ttsFailed,
      turnPlayerId,
      voice,
      voiceProfiles,
      whoSaidThat,
      wrongOverlay,
      screen,
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) {
    throw new Error('useGame must be used inside GameProvider');
  }
  return ctx;
}
