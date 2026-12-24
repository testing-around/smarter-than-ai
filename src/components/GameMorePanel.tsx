import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import { EventLogPanel } from './EventLogPanel';
import { PrimaryButton } from './PrimaryButton';
import type { GameEvent } from '../types';

interface Props {
  visible: boolean;
  hostSpeaking: boolean;
  events: GameEvent[];
  onClose: () => void;
  onReveal: () => void;
  onIdentify: () => void;
  onSave: () => void;
  onStopSpeaking: () => void;
  onSettings: () => void;
  onHome: () => void;
}

export function GameMorePanel({
  visible,
  hostSpeaking,
  events,
  onClose,
  onReveal,
  onIdentify,
  onSave,
  onStopSpeaking,
  onSettings,
  onHome,
}: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => undefined}>
          <ScrollView>
            <Text style={styles.title}>MORE</Text>
            <View style={styles.stack}>
              <PrimaryButton label="Reveal answer" variant="ghost" onPress={onReveal} />
              <PrimaryButton label="Identify player" variant="ghost" onPress={onIdentify} />
              <PrimaryButton label="Save game" variant="ghost" onPress={onSave} />
              {hostSpeaking ? (
                <PrimaryButton label="Stop host speaking" variant="danger" onPress={onStopSpeaking} />
              ) : null}
              <PrimaryButton label="Settings" variant="ghost" onPress={onSettings} />
              <PrimaryButton label="Home" variant="ghost" onPress={onHome} />
            </View>
            <EventLogPanel events={events} />
            <View style={{ height: 12 }} />
            <PrimaryButton label="Close" variant="gold" onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(7,17,31,0.82)',
    justifyContent: 'flex-end',
    padding: 16,
  },
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: 22,
    padding: 18,
    maxHeight: '88%',
  },
  title: {
    color: colors.gold,
    fontWeight: '900',
    letterSpacing: 1.4,
    marginBottom: 12,
  },
  stack: {
    gap: 8,
  },
});
