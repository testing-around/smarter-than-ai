import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ChipSelect } from '../components/ChipSelect';
import { Panel } from '../components/Panel';
import { PrimaryButton } from '../components/PrimaryButton';
import { Screen } from '../components/Screen';
import { useGame } from '../context/GameContext';
import { PLAYER_EMOJIS } from '../data/players';
import {
  SETUP_GAME_MODE_OPTIONS,
  SETUP_QR_CREATE_ROOM_LABEL,
  SETUP_QR_SERVER_SECTION,
  SETUP_SECTION_ORDER,
} from '../game/setupUi';
import { colors } from '../theme/colors';
import type {
  GameDifficulty,
  HostMode,
  HostPersonality,
  HostVoiceMode,
  QuestionCount,
  WinCondition,
} from '../types';

export function SetupScreen() {
  const {
    players,
    settings,
    setPlayerName,
    setPlayerEmoji,
    addPlayer,
    removePlayer,
    loadFamily,
    patchSettings,
    continueToVoiceCheck,
    goHome,
    roomServerUrl,
    roomServerStatus,
    setRoomServerUrl,
    testRoomServerConnection,
    createQrRoom,
  } = useGame();
  const [moreOpen, setMoreOpen] = useState(false);
  const qrMode = settings.answerMode === 'qr';

  useEffect(() => {
    if (settings.winCondition === 'TIMER') {
      patchSettings({ winCondition: 'QUESTION_LIMIT' });
    }
  }, [patchSettings, settings.winCondition]);

  return (
    <Screen>
      <Text style={styles.kicker}>SETUP</Text>
      <Text style={styles.title}>Pick a mode</Text>
      <Text style={styles.sub}>Choose how everyone answers, then set players and questions.</Text>

      <Text style={styles.sectionFirst}>{SETUP_SECTION_ORDER[0]}</Text>
      <ChipSelect
        value={settings.answerMode}
        onChange={(answerMode) => patchSettings({ answerMode })}
        options={SETUP_GAME_MODE_OPTIONS}
      />
      {settings.answerMode === 'everyone' ? (
        <Text style={styles.modeHint}>
          Each player answers in a new order. The host taps Submit to reveal. Right is +1. Wrong or
          blank is 0.
        </Text>
      ) : null}
      {qrMode ? (
        <>
          <Text style={styles.modeHint}>
            Everyone answers at the same time on their own device. Right is +1. Wrong or blank is 0.
          </Text>
          <Panel>
            <Text style={styles.modeHint}>
              Players join on their own phones. You can add a host player after the room opens.
            </Text>
          </Panel>
          <Text style={styles.section}>{SETUP_QR_SERVER_SECTION}</Text>
          <View style={styles.serverRow}>
            <TextInput
              value={roomServerUrl}
              onChangeText={setRoomServerUrl}
              placeholder="http://192.168.1.20:8787"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { flex: 1 }]}
            />
            <Pressable onPress={testRoomServerConnection} style={styles.testPill}>
              <Text style={styles.testPillText}>Test</Text>
            </Pressable>
          </View>
          <Text
            style={[
              styles.modeHint,
              roomServerStatus === 'connected' && { color: colors.green },
              roomServerStatus === 'offline' && { color: colors.red },
            ]}
          >
            {roomServerStatus === 'connected'
              ? 'Connected'
              : roomServerStatus === 'offline'
                ? 'Offline'
                : 'Enter the URL printed by the room server.'}
          </Text>
          <View style={{ height: 12 }} />
          <PrimaryButton label={SETUP_QR_CREATE_ROOM_LABEL} variant="gold" onPress={createQrRoom} />
        </>
      ) : null}

      {!qrMode ? (
        <>
          <Text style={styles.section}>{SETUP_SECTION_ORDER[1]}</Text>
          {players
            .filter((p) => !p.isAi)
            .map((player) => (
              <Panel key={player.id}>
                <View style={styles.playerHead}>
                  <Text style={styles.emoji}>{player.emoji}</Text>
                  <TextInput
                    value={player.name}
                    onChangeText={(name) => setPlayerName(player.id, name)}
                    placeholder="Player name"
                    placeholderTextColor={colors.muted}
                    style={styles.input}
                  />
                  {players.filter((p) => !p.isAi).length > 1 ? (
                    <Pressable onPress={() => removePlayer(player.id)}>
                      <Text style={styles.remove}>Remove</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.emojis}>
                  {PLAYER_EMOJIS.map((emoji) => (
                    <Pressable key={emoji} onPress={() => setPlayerEmoji(player.id, emoji)}>
                      <Text style={[styles.pick, player.emoji === emoji && styles.pickOn]}>{emoji}</Text>
                    </Pressable>
                  ))}
                </View>
              </Panel>
            ))}

          <View style={styles.rowBtns}>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Add player" variant="ghost" onPress={addPlayer} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Load family" variant="ghost" onPress={loadFamily} />
            </View>
          </View>
        </>
      ) : null}

      <Text style={styles.section}>{SETUP_SECTION_ORDER[2]}</Text>
      <ChipSelect<QuestionCount>
        value={settings.questionCount}
        onChange={(questionCount) => patchSettings({ questionCount })}
        options={[
          { value: 5, label: '5' },
          { value: 10, label: '10' },
          { value: 20, label: '20' },
        ]}
      />

      <Text style={styles.section}>{SETUP_SECTION_ORDER[3]}</Text>
      <ChipSelect<GameDifficulty>
        value={settings.difficulty}
        onChange={(difficulty) => patchSettings({ difficulty })}
        options={[
          { value: 'easy', label: 'EASY' },
          { value: 'adaptive', label: 'ADAPTIVE' },
          { value: 'hard', label: 'HARD' },
        ]}
      />

      <View style={{ height: 16 }} />
      <Pressable
        onPress={() => setMoreOpen((open) => !open)}
        style={[styles.toggle, moreOpen && styles.toggleOn]}
      >
        <Text style={styles.toggleText}>{moreOpen ? 'Hide more options' : 'More options'}</Text>
      </Pressable>

      {moreOpen ? (
        <>
          <Text style={styles.section}>WIN CONDITION</Text>
          <ChipSelect<WinCondition>
            value={settings.winCondition === 'TIMER' ? 'QUESTION_LIMIT' : (settings.winCondition ?? 'QUESTION_LIMIT')}
            onChange={(winCondition) => patchSettings({ winCondition })}
            options={[
              { value: 'QUESTION_LIMIT', label: 'AFTER N Qs' },
              { value: 'POINT_TARGET', label: 'FIRST TO N' },
            ]}
          />
          {settings.winCondition === 'POINT_TARGET' ? (
            <>
              <Text style={styles.section}>POINT TARGET</Text>
              <ChipSelect<number>
                value={settings.pointTarget ?? 500}
                onChange={(pointTarget) => patchSettings({ pointTarget })}
                options={[
                  { value: 300, label: '300' },
                  { value: 500, label: '500' },
                  { value: 800, label: '800' },
                  { value: 1000, label: '1000' },
                ]}
              />
            </>
          ) : null}

          <Text style={styles.section}>HOST PERSONALITY</Text>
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

          {settings.answerMode === 'everyone' || settings.answerMode === 'qr' ? (
            <>
              <Text style={styles.section}>TURN TIMER</Text>
              <ChipSelect<number>
                value={settings.everyoneTurnSeconds ?? 20}
                onChange={(everyoneTurnSeconds) =>
                  patchSettings({
                    everyoneTurnSeconds: everyoneTurnSeconds as 10 | 15 | 20 | 30,
                  })
                }
                options={[
                  { value: 10, label: '10s' },
                  { value: 15, label: '15s' },
                  { value: 20, label: '20s' },
                  { value: 30, label: '30s' },
                ]}
              />
            </>
          ) : (
            <>
              <Text style={styles.section}>TIMER</Text>
              <ChipSelect<number>
                value={settings.timerSeconds}
                onChange={(timerSeconds) => patchSettings({ timerSeconds })}
                options={[
                  { value: 8, label: '8s' },
                  { value: 12, label: '12s' },
                  { value: 15, label: '15s' },
                  { value: 20, label: '20s' },
                ]}
              />
            </>
          )}

          <Text style={styles.section}>HOST MODE</Text>
          <ChipSelect<HostMode>
            value={settings.hostMode ?? 'AI_HOST_PLUS_HUMAN_CLICKER'}
            onChange={(hostMode) => patchSettings({ hostMode })}
            options={[
              { value: 'AI_HOST_PLUS_HUMAN_CLICKER', label: 'HOST + CLICKER' },
              { value: 'FULL_AI_HOST', label: 'FULL AI HOST' },
              { value: 'HUMAN_HOST_PLUS_AI_ASSIST', label: 'HUMAN + AI ASSIST' },
            ]}
          />

          <Text style={styles.section}>HOST VOICE</Text>
          <ChipSelect<HostVoiceMode>
            value={settings.hostVoice ?? 'british-female'}
            onChange={(hostVoice) => patchSettings({ hostVoice })}
            options={[
              { value: 'british-female', label: 'BRITISH FEMALE' },
              { value: 'system', label: 'SYSTEM DEFAULT' },
            ]}
          />

          <Pressable
            onPress={() => patchSettings({ beatTheAi: !settings.beatTheAi })}
            style={[styles.toggle, settings.beatTheAi && styles.toggleOn]}
          >
            <Text style={styles.toggleText}>
              {settings.beatTheAi ? 'Beat the AI is ON' : 'Beat the AI is OFF'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => patchSettings({ earlyTapIn: settings.earlyTapIn === false })}
            style={[styles.toggle, settings.earlyTapIn !== false && styles.toggleOn]}
          >
            <Text style={styles.toggleText}>
              {settings.earlyTapIn !== false
                ? 'Tap while host reads is ON'
                : 'Tap while host reads is OFF'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              const next = !settings.earlyShoutOut;
              patchSettings(
                next
                  ? { earlyShoutOut: true, answerMode: 'shout' }
                  : { earlyShoutOut: false },
              );
            }}
            style={[styles.toggle, settings.earlyShoutOut && styles.toggleOn]}
          >
            <Text style={styles.toggleText}>
              {settings.earlyShoutOut ? 'Early shout-out is ON' : 'Early shout-out is OFF'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              patchSettings({ wrongAnswerLockout: settings.wrongAnswerLockout === false })
            }
            style={[styles.toggle, settings.wrongAnswerLockout !== false && styles.toggleOn]}
          >
            <Text style={styles.toggleText}>
              {settings.wrongAnswerLockout !== false
                ? 'Wrong-answer lockout is ON'
                : 'Wrong-answer lockout is OFF'}
            </Text>
          </Pressable>
        </>
      ) : null}

      <View style={{ height: 16 }} />
      {!qrMode ? (
        <PrimaryButton label="Continue" variant="gold" onPress={continueToVoiceCheck} />
      ) : null}
      {!qrMode ? <View style={{ height: 10 }} /> : null}
      <PrimaryButton label="Back" variant="ghost" onPress={goHome} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  kicker: {
    color: colors.cyan,
    letterSpacing: 3,
    fontWeight: '800',
    fontSize: 12,
  },
  title: {
    color: colors.white,
    fontSize: 32,
    fontWeight: '900',
    marginTop: 4,
  },
  sub: {
    color: colors.muted,
    marginVertical: 10,
    lineHeight: 20,
  },
  playerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  emoji: {
    fontSize: 28,
  },
  input: {
    flex: 1,
    color: colors.white,
    backgroundColor: colors.panel2,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '700',
  },
  remove: {
    color: colors.red,
    fontWeight: '700',
  },
  emojis: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pick: {
    fontSize: 22,
    opacity: 0.45,
  },
  pickOn: {
    opacity: 1,
  },
  rowBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  modeHint: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  sectionFirst: {
    color: colors.muted,
    letterSpacing: 2,
    fontWeight: '800',
    fontSize: 12,
    marginTop: 8,
    marginBottom: 8,
  },
  section: {
    color: colors.muted,
    letterSpacing: 2,
    fontWeight: '800',
    fontSize: 12,
    marginTop: 20,
    marginBottom: 8,
  },
  toggle: {
    marginTop: 16,
    marginBottom: 12,
    borderRadius: 14,
    padding: 14,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleOn: {
    borderColor: colors.cyan,
    backgroundColor: colors.panel2,
  },
  toggleText: {
    color: colors.white,
    fontWeight: '700',
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  testPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.cyan,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.panel2,
  },
  testPillText: {
    color: colors.cyan,
    fontWeight: '800',
  },
});
