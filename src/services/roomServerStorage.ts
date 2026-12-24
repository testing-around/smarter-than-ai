import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_ROOM_SERVER_URL, ROOM_SERVER_URL_KEY, normalizeServerUrl } from '../multiDevice/roomProtocol';

export async function loadRoomServerUrl(): Promise<string> {
  try {
    const raw = await AsyncStorage.getItem(ROOM_SERVER_URL_KEY);
    return raw ? normalizeServerUrl(raw) : DEFAULT_ROOM_SERVER_URL;
  } catch {
    return DEFAULT_ROOM_SERVER_URL;
  }
}

export async function saveRoomServerUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(ROOM_SERVER_URL_KEY, normalizeServerUrl(url));
}
