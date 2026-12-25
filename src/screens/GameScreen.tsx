import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChipSelect } from '../components/ChipSelect';
import { ChoiceButton } from '../components/ChoiceButton';
import { ClickerPanel } from '../components/ClickerPanel';
import { ExitGameModal } from '../components/ExitGameModal';
import { GameMorePanel } from '../components/GameMorePanel';
import { HostBar } from '../components/HostBar';
import { Panel } from '../components/Panel';
import { PhaseBanner } from '../components/PhaseBanner';
import { PrimaryButton } from '../components/PrimaryButton';
import { Scoreboard } from '../components/Scoreboard';
import { Screen } from '../components/Screen';
import { WhoSaidThatModal } from '../components/WhoSaidThatModal';
import { WrongAttemptCard } from '../components/WrongAttemptCard';
import { useGame } from '../context/GameContext';
import { isEarlyAnswerArmed, isEarlyShoutArmed } from '../game/earlyShout';
import { everyoneChoicesOpen, everyoneTurnBanner, everyoneTurnSeconds, placeLabel } from '../game/everyoneAnswers';
import { playerStatusLabel } from '../multiDevice/roomProtocol';
import { canAcceptAnswers } from '../game/phases';
import { CATEGORY_LABEL } from '../data/bank';
import { difficultyBand } from '../data/questionAccess';
import { colors } from '../theme/colors';
import type { HostPersonality } from '../types';

export function GameScreen() {
  const {
    current,
    players,
    settings,
    questionNumber,
    questionTotal,
    timeLeft,
    locked,
    isBoss,
    multiplier,
    buzzedPlayerId,
    turnPlayerId,
    whoSaidThat,
    hostLine,
    transcript,
    listening,
    phase,
    banner,
    hostSpeaking,
    pendingAnswer,
    clickerOpen,
    clickerWho,
    clickerCorrect,
    paused,
    eventLog,
    interruptAlert,
    wrongOverlay,
    lockoutPlayerIds,
    questionAttempts,
    answerOrder,
    resumeCountdown,
    tapChoice,
    submitEveryoneRound,
    submitQrRound,
    qrLockStrip,
    localHostPlayerId,
    lockLocalHostAnswer,
    buzzIn,
    claimAnswer,
    listenNow,
    goHome,
    abandonActiveGame,
    patchSettings,
    tiebreakActive,
    tiebreakLeaderIds,
    pauseRound,
    resumeRound,
    repeatQuestion,
    skipQuestion,
    revealAnswer,
    identifyPlayer,
    saveGameNow,
    stopHostSpeaking,
    retryHostSpeech,
    skipToListening,
    setClickerWho,
    setClickerCorrect,
    confirmClicker,
  } = useGame();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  if (!current) {
    return (
      <Screen>
        <Text style={styles.title}>Loading question…</Text>
      </Screen>
    );
  }

  const seated = players;
  const livePlayers =
    tiebreakActive && tiebreakLeaderIds.length
      ? seated.filter((p) => tiebreakLeaderIds.includes(p.id) || p.isAi)
      : seated;
  const turnPlayer = seated.find((p) => p.id === turnPlayerId);
  const buzzed = seated.find((p) => p.id === buzzedPlayerId);
  const earlyTap = isEarlyAnswerArmed(settings);
  const earlyVoice = isEarlyShoutArmed(settings);
  const everyoneMode = settings.answerMode === 'everyone';
  const qrMode = settings.answerMode === 'qr';
  const localHostLocked = Boolean(
    localHostPlayerId && qrLockStrip.find((entry) => entry.playerId === localHostPlayerId)?.lockedIn,
  );
  const answeredIds = new Set(
    questionAttempts
      .filter((attempt) => attempt.questionId === current.question_id)
      .map((attempt) => attempt.playerId),
  );
  const activeAlreadyAnswered = Boolean(turnPlayerId && answeredIds.has(turnPlayerId));
  const allLocked = answerOrder.length > 0 && answerOrder.every((id) => answeredIds.has(id));
  const lastLockedAttempt = [...questionAttempts]
    .reverse()
    .find((attempt) => attempt.questionId === current.question_id);
  const lastLockedName = lastLockedAttempt?.playerName ?? null;
  const acceptingTaps = qrMode
    ? Boolean(localHostPlayerId) && !localHostLocked && !paused && !locked
    : everyoneMode
    ? everyoneChoicesOpen({
        activePlayerId: turnPlayerId,
        answered: activeAlreadyAnswered,
        paused,
        identifying: Boolean(whoSaidThat) || clickerOpen,
        roundClosed: locked,
      })
    : canAcceptAnswers(phase, earlyTap) && !paused && (!hostSpeaking || earlyTap);
  const acceptingVoice =
    canAcceptAnswers(phase, earlyVoice) && !paused && (!hostSpeaking || earlyVoice);
  const choicesLocked =
    locked ||
    !acceptingTaps ||
    (settings.answerMode === 'buzz' && !buzzedPlayerId) ||
    (everyoneMode && (!turnPlayerId || activeAlreadyAnswered)) ||
    (qrMode && (!localHostPlayerId || localHostLocked)) ||
    Boolean(whoSaidThat) ||
    clickerOpen;

  const turnSeconds = everyoneTurnSeconds(settings.everyoneTurnSeconds);
  const qrAllLocked = qrLockStrip.length > 0 && qrLockStrip.every((entry) => entry.lockedIn);
  const timerArmed = qrMode
    ? !hostSpeaking && !qrAllLocked && !locked && (phase === 'WAITING_FOR_ANSWERS' || phase === 'LISTENING_FOR_PLAYERS')
    : everyoneMode
    ? !hostSpeaking && !allLocked && (phase === 'WAITING_FOR_ANSWERS' || phase === 'LISTENING_FOR_PLAYERS')
    : phase === 'LISTENING_FOR_PLAYERS';
  const timerColor =
    !timerArmed ? colors.muted : timeLeft <= 3 ? colors.red : timeLeft <= 6 ? colors.gold : colors.cyan;
  const showTtsRecovery = phase === 'TTS_ERROR' || phase === 'HOST_STOPPED';

  return (
    <Screen>
      <View style={styles.top}>
        <Text style={styles.kicker}>
          {tiebreakActive ? 'TIEBREAK' : `Q ${questionNumber}/${questionTotal}`}
        </Text>
        <View style={styles.topRight}>
          <Text style={[styles.timer, { color: timerColor }]}>
            {timerArmed ? `${timeLeft}s` : '—'}
          </Text>
          <Pressable
            onPress={paused ? resumeRound : pauseRound}
            style={styles.headerBtn}
            accessibilityRole="button"
          >
            <Text style={styles.headerBtnText}>{paused ? 'Resume' : 'Pause'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setMoreOpen(true)}
            style={styles.headerBtn}
            accessibilityRole="button"
          >
            <Text style={styles.headerBtnText}>More</Text>
          </Pressable>
        </View>
      </View>
      {qrMode ? (
        <View style={styles.turnBanner}>
          <Text style={styles.turnName}>EVERYONE ANSWERS</Text>
          <View style={styles.turnTrack}>
            <View
              style={[
                styles.turnFill,
                {
                  width: `${timerArmed ? Math.max(0, Math.min(100, (timeLeft / turnSeconds) * 100)) : 0}%`,
                },
              ]}
            />
          </View>
          <Text style={styles.turnClock}>
            {timerArmed ? `${timeLeft}s` : hostSpeaking ? 'Host speaking' : '—'}
          </Text>
        </View>
      ) : everyoneMode && turnPlayer && !allLocked ? (
        <View style={styles.turnBanner}>
          <Text style={styles.turnEmoji}>{turnPlayer.emoji}</Text>
          <Text style={styles.turnName}>{everyoneTurnBanner(turnPlayer.name, turnPlayer.emoji)}</Text>
          <View style={styles.turnTrack}>
            <View
              style={[
                styles.turnFill,
                {
                  width: `${timerArmed ? Math.max(0, Math.min(100, (timeLeft / turnSeconds) * 100)) : 0}%`,
                },
              ]}
            />
          </View>
          <Text style={styles.turnClock}>
            {timerArmed ? `${timeLeft}s` : hostSpeaking ? 'Host speaking' : '—'}
          </Text>
        </View>
      ) : (
        <PhaseBanner banner={banner} />
      )}
      {everyoneMode && lastLockedName ? (
        <View style={styles.alert}>
          <Text style={styles.alertTitle}>{lastLockedName} locked in ✓</Text>
          <Text style={styles.alertBody}>
            {allLocked
              ? 'Everyone is in. Tap Submit to reveal who was right.'
              : turnPlayer
                ? `Next: ${turnPlayer.emoji} ${turnPlayer.name}`
                : 'Tap Submit when you are ready.'}
          </Text>
        </View>
      ) : null}
      {resumeCountdown !== null ? (
        <View style={styles.alert}>
          <Text style={styles.alertTitle}>RESUMING IN {resumeCountdown}</Text>
          <Text style={styles.alertBody}>Host will re-read the question, then listen.</Text>
        </View>
      ) : null}
      {wrongOverlay ? <WrongAttemptCard attempt={wrongOverlay} /> : null}
      {interruptAlert ? (
        <View style={styles.alert}>
          <Text style={styles.alertTitle}>⚡ ANSWER HEARD!</Text>
          <Text style={styles.alertBody}>
            Someone answered while the host was speaking. Pick who said it.
          </Text>
        </View>
      ) : null}
      {tiebreakActive ? (
        <View style={styles.alert}>
          <Text style={styles.alertTitle}>SUDDEN DEATH</Text>
          <Text style={styles.alertBody}>Only the tied leaders can answer until one winner.</Text>
        </View>
      ) : null}
      <Scoreboard
        players={seated}
        highlightId={
          settings.answerMode === 'turn' || everyoneMode ? turnPlayerId : buzzedPlayerId
        }
        preserveOrder
      />
      <View style={{ height: 12 }} />
      <Panel gold={isBoss}>
        <View style={styles.tags}>
          <Text style={styles.tag}>{CATEGORY_LABEL[current.category]}</Text>
          {current.subcategory &&
          current.subcategory.trim().toLowerCase() !== current.category.trim().toLowerCase() &&
          current.subcategory.trim().toLowerCase() !== CATEGORY_LABEL[current.category].trim().toLowerCase() ? (
            <Text style={styles.tag}>{current.subcategory}</Text>
          ) : null}
          <Text style={styles.tag}>
            {difficultyBand(current.difficulty).toUpperCase()} · {current.difficulty}/10
          </Text>
          {current.question_type !== 'MULTIPLE_CHOICE' ? (
            <Text style={styles.tag}>{current.question_type.replace('_', ' ')}</Text>
          ) : null}
          {isBoss ? (
            <Text style={styles.boss}>
              {everyoneMode ? 'BOSS ROUND' : `BOSS ROUND · ${multiplier}×`}
            </Text>
          ) : null}
        </View>
        <Text style={styles.prompt}>{current.question}</Text>
      </Panel>

      {settings.answerMode === 'turn' ? (
        <Text style={styles.hint}>Turn: {turnPlayer ? `${turnPlayer.emoji} ${turnPlayer.name}` : '—'}</Text>
      ) : null}
      {qrMode ? (
        <View style={styles.order}>
          <Text style={styles.orderTitle}>LIVE ANSWERS</Text>
          {qrLockStrip.map((entry) => (
            <Text key={entry.playerId} style={styles.orderRow}>
              {entry.emoji} {entry.name} · {playerStatusLabel(entry)}
            </Text>
          ))}
        </View>
      ) : everyoneMode ? (
        <View style={styles.order}>
          <Text style={styles.orderTitle}>ANSWER ORDER</Text>
          {answerOrder.map((playerId, index) => {
            const player = seated.find((entry) => entry.id === playerId);
            const lockedIn = answeredIds.has(playerId);
            const answering = playerId === turnPlayerId && !lockedIn;
            return (
              <Text
                key={playerId}
                style={[styles.orderRow, answering && styles.orderActive]}
              >
                {placeLabel(index)} {player ? `${player.emoji} ${player.name}` : 'Player'}
                {lockedIn ? ' · Locked in ✓' : answering ? ' · Answering' : ''}
              </Text>
            );
          })}
        </View>
      ) : null}
      {lockoutPlayerIds.length ? (
        <Text style={styles.hint}>
          Locked this question:{' '}
          {players
            .filter((p) => lockoutPlayerIds.includes(p.id))
            .map((p) => p.name)
            .join(', ')}
        </Text>
      ) : null}
      {qrMode ? (
        <Text style={styles.hint}>
          {qrAllLocked
            ? 'Everyone has locked in. Tap Submit to reveal.'
            : hostSpeaking
              ? 'Host is reading. Phones unlock when the question is pushed.'
              : 'Players answer on their own devices. Picks stay hidden until Submit.'}
        </Text>
      ) : everyoneMode ? (
        <Text style={styles.hint}>
          {allLocked
            ? 'Everyone has answered. Tap Submit to reveal.'
            : hostSpeaking
              ? `Host is speaking. Tap a choice for ${turnPlayer?.name ?? 'this player'}.`
              : turnPlayer && !activeAlreadyAnswered
                ? `${turnPlayer.emoji} ${turnPlayer.name}'s turn. Tap a choice.`
                : 'Tap Submit to reveal. Anyone still waiting scores 0.'}
        </Text>
      ) : settings.answerMode === 'buzz' ? (
        <Text style={styles.hint}>
          {buzzed ? `${buzzed.emoji} ${buzzed.name} buzzed in` : 'Buzz after the host finishes'}
        </Text>
      ) : (
        <Text style={styles.hint}>
          {interruptAlert
            ? 'Who said that? Tap the player (Host + Clicker) or claim the shout.'
            : acceptingTaps
              ? earlyTap && hostSpeaking
                ? 'Tap an answer anytime — first tap stops the host and counts as an attempt.'
                : 'Shout a letter, or tap. Name-then-answer works too.'
              : earlyVoice
                ? 'Get ready — you can shout once the host starts reading.'
                : 'Hold answers until the host finishes the question.'}
        </Text>
      )}

      {settings.answerMode === 'buzz' && !buzzedPlayerId ? (
        <View style={styles.buzzRow}>
          {livePlayers
            .filter((p) => !p.isAi)
            .map((player) => (
              <View key={player.id} style={{ flex: 1 }}>
                <PrimaryButton
                  label={`${player.emoji} Buzz`}
                  variant="purple"
                  disabled={!acceptingTaps}
                  onPress={() => buzzIn(player.id)}
                />
              </View>
            ))}
        </View>
      ) : null}

      {qrMode && !localHostPlayerId ? null : (
      <View style={styles.grid}>
        {current.choices.map((choice, index) => (
          <ChoiceButton
            key={choice}
            index={index}
            label={choice}
            disabled={choicesLocked}
            onPress={() => (qrMode ? lockLocalHostAnswer(index) : tapChoice(index))}
          />
        ))}
      </View>
      )}
      {everyoneMode || qrMode ? (
        <View style={{ marginTop: 12 }}>
          <PrimaryButton
            label={
              (qrMode ? qrAllLocked : allLocked) ? 'Submit — reveal answers' : 'Submit'
            }
            variant="gold"
            onPress={qrMode ? submitQrRound : submitEveryoneRound}
          />
        </View>
      ) : null}

      {clickerOpen && pendingAnswer ? (
        <ClickerPanel
          pending={pendingAnswer}
          choiceLabel={current.choices[pendingAnswer.choiceIndex] ?? ''}
          players={livePlayers.filter((p) => !lockoutPlayerIds.includes(p.id))}
          who={clickerWho}
          correctOverride={clickerCorrect}
          onWho={setClickerWho}
          onCorrect={setClickerCorrect}
          onConfirm={confirmClicker}
        />
      ) : null}

      <View style={{ height: 12 }} />
      <HostBar line={listening ? `${hostLine} · listening` : hostLine} />
      {transcript ? <Text style={styles.heard}>Heard: {transcript}</Text> : null}
      <View style={styles.quickRow}>
        <View style={styles.quickCell}>
          <PrimaryButton label="Repeat" variant="ghost" onPress={repeatQuestion} />
        </View>
        <View style={styles.quickCell}>
          <PrimaryButton label="Skip" variant="ghost" onPress={skipQuestion} />
        </View>
      </View>
      {showTtsRecovery ? (
        <View style={styles.quickRow}>
          <View style={styles.quickCell}>
            <PrimaryButton label="Retry host voice" variant="ghost" onPress={retryHostSpeech} />
          </View>
          <View style={styles.quickCell}>
            <PrimaryButton label="I read it — listen" variant="purple" onPress={skipToListening} />
          </View>
        </View>
      ) : null}
      {settings.voiceEnabled && !qrMode ? (
        <>
          <View style={{ height: 10 }} />
          <PrimaryButton
            label={listening ? 'Listening…' : 'Listen now'}
            disabled={!acceptingVoice}
            onPress={listenNow}
          />
        </>
      ) : null}

      <WhoSaidThatModal
        visible={Boolean(whoSaidThat) && !clickerOpen}
        transcript={whoSaidThat?.transcript ?? ''}
        choiceIndex={whoSaidThat?.choiceIndex ?? 0}
        choiceLabel={current.choices[whoSaidThat?.choiceIndex ?? 0] ?? ''}
        players={livePlayers.filter((p) => !lockoutPlayerIds.includes(p.id) || p.isAi)}
        onClaim={claimAnswer}
        defaultPlayerId={everyoneMode ? turnPlayerId : null}
      />
      <GameMorePanel
        visible={moreOpen}
        hostSpeaking={hostSpeaking}
        events={eventLog}
        onClose={() => setMoreOpen(false)}
        onReveal={() => {
          setMoreOpen(false);
          revealAnswer();
        }}
        onIdentify={() => {
          setMoreOpen(false);
          identifyPlayer();
        }}
        onSave={() => {
          setMoreOpen(false);
          saveGameNow();
        }}
        onStopSpeaking={() => {
          setMoreOpen(false);
          stopHostSpeaking();
        }}
        onSettings={() => {
          setMoreOpen(false);
          setSettingsOpen(true);
        }}
        onHome={() => {
          setMoreOpen(false);
          setLeaveOpen(true);
        }}
      />
      <ExitGameModal
        visible={leaveOpen}
        onSaveAndExit={() => {
          setLeaveOpen(false);
          goHome();
        }}
        onExit={() => {
          setLeaveOpen(false);
          abandonActiveGame();
        }}
        onCancel={() => setLeaveOpen(false)}
      />
      <Modal visible={settingsOpen} transparent animationType="fade">
        <View style={styles.settingsBackdrop}>
          <View style={styles.settingsCard}>
            <Text style={styles.alertTitle}>IN-GAME SETTINGS</Text>
            <Text style={styles.alertBody}>
              Win: {settings.winCondition ?? 'QUESTION_LIMIT'}
              {settings.winCondition === 'POINT_TARGET'
                ? ` · first to ${settings.pointTarget ?? 500}`
                : ` · after ${questionTotal} questions`}
            </Text>
            <Text style={styles.settingsLabel}>HOST PERSONALITY</Text>
            <ChipSelect<HostPersonality>
              value={settings.hostPersonality ?? 'FUNNY'}
              onChange={(hostPersonality) => patchSettings({ hostPersonality })}
              options={[
                { value: 'CHILL', label: 'CHILL' },
                { value: 'FUNNY', label: 'FUNNY' },
                { value: 'COMPETITIVE', label: 'COMPETITIVE' },
                { value: 'SASSY', label: 'SASSY' },
                { value: 'SAVAGE', label: 'SAVAGE' },
              ]}
            />
            <View style={{ height: 12 }} />
            <PrimaryButton label="Close" variant="ghost" onPress={() => setSettingsOpen(false)} />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerBtn: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    minHeight: 40,
    justifyContent: 'center',
  },
  headerBtnText: {
    color: colors.white,
    fontWeight: '800',
    fontSize: 13,
  },
  kicker: {
    color: colors.muted,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  timer: {
    fontSize: 28,
    fontWeight: '900',
  },
  title: {
    color: colors.white,
    fontWeight: '800',
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  tag: {
    color: colors.cyan,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 1,
  },
  boss: {
    color: colors.gold,
    fontWeight: '900',
    letterSpacing: 1,
    fontSize: 11,
  },
  prompt: {
    color: colors.white,
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 34,
  },
  hint: {
    color: colors.muted,
    marginVertical: 10,
  },
  order: {
    marginTop: 8,
    marginBottom: 4,
    gap: 4,
  },
  orderTitle: {
    color: colors.gold,
    fontWeight: '800',
    letterSpacing: 1.2,
    fontSize: 12,
  },
  orderRow: {
    color: colors.muted,
    fontWeight: '700',
    fontSize: 16,
  },
  orderActive: {
    color: colors.white,
  },
  turnBanner: {
    backgroundColor: colors.panel,
    borderColor: colors.gold,
    borderWidth: 2,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
    alignItems: 'center',
  },
  turnEmoji: {
    fontSize: 36,
  },
  turnName: {
    color: colors.gold,
    fontWeight: '900',
    fontSize: 28,
    letterSpacing: 1,
    textAlign: 'center',
    marginTop: 4,
  },
  turnTrack: {
    marginTop: 10,
    height: 10,
    width: '100%',
    borderRadius: 6,
    backgroundColor: colors.panel2,
    overflow: 'hidden',
  },
  turnFill: {
    height: '100%',
    backgroundColor: colors.cyan,
  },
  turnClock: {
    color: colors.white,
    fontWeight: '800',
    marginTop: 6,
  },
  buzzRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  grid: {
    gap: 10,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  quickCell: {
    flex: 1,
  },
  heard: {
    color: colors.green,
    marginTop: 8,
  },
  alert: {
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: colors.panel,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  alertTitle: {
    color: colors.gold,
    fontWeight: '900',
    letterSpacing: 1.2,
    fontSize: 14,
  },
  alertBody: {
    color: colors.white,
    marginTop: 4,
    fontWeight: '700',
    lineHeight: 18,
  },
  settingsBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7,17,31,0.82)',
    justifyContent: 'center',
    padding: 20,
  },
  settingsCard: {
    backgroundColor: colors.panel,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
  },
  settingsLabel: {
    color: colors.muted,
    letterSpacing: 1.4,
    fontWeight: '800',
    fontSize: 12,
    marginTop: 14,
    marginBottom: 8,
  },
});
