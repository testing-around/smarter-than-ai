import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Panel } from '../components/Panel';
import { PrimaryButton } from '../components/PrimaryButton';
import { QrCodeView } from '../components/QrCodeView';
import { Screen } from '../components/Screen';
import { useGame } from '../context/GameContext';
import { colors } from '../theme/colors';

export function QrLobbyScreen() {
  const {
    qrRoomCode,
    qrJoinUrl,
    qrPlayers,
    kickQrPlayer,
    addLocalHostPlayer,
    startQrMatch,
    goSetup,
  } = useGame();

  return (
    <Screen>
      <Text style={styles.kicker}>MULTI-DEVICE</Text>
      <Text style={styles.title}>Scan to join</Text>
      <Text style={styles.sub}>Players open the camera, scan, type a name, and wait.</Text>
      {qrJoinUrl ? <QrCodeView value={qrJoinUrl} size={240} /> : null}
      <Text style={styles.code}>{qrRoomCode ?? '----'}</Text>
      <Text style={styles.url}>{qrJoinUrl ?? 'Creating room…'}</Text>
      <View style={{ height: 12 }} />
      <Panel>
        {qrPlayers.length === 0 ? (
          <Text style={styles.empty}>Waiting for players to scan in…</Text>
        ) : (
          qrPlayers.map((player) => (
            <View key={player.id} style={styles.row}>
              <Text style={styles.emoji}>{player.avatar}</Text>
              <Text style={styles.name}>{player.name}</Text>
              <Pressable onPress={() => kickQrPlayer(player.id)}>
                <Text style={styles.remove}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}
      </Panel>
      <View style={{ height: 12 }} />
      <PrimaryButton label="Add host player" variant="ghost" onPress={addLocalHostPlayer} />
      <View style={{ height: 10 }} />
      <PrimaryButton
        label="Start Game"
        variant="gold"
        disabled={qrPlayers.length < 1}
        onPress={startQrMatch}
      />
      <View style={{ height: 10 }} />
      <PrimaryButton label="Back" variant="ghost" onPress={goSetup} />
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
  code: {
    color: colors.gold,
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: 8,
    textAlign: 'center',
    marginTop: 16,
  },
  url: {
    color: colors.muted,
    textAlign: 'center',
    marginTop: 6,
  },
  empty: {
    color: colors.muted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  emoji: {
    fontSize: 22,
    width: 28,
  },
  name: {
    color: colors.white,
    fontWeight: '800',
    flex: 1,
    fontSize: 18,
  },
  remove: {
    color: colors.red,
    fontWeight: '700',
  },
});
