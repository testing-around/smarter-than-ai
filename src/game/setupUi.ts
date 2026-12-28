import type { AnswerMode, GameSettings } from '../types';

/** Visible Setup sections, in screen order. Game Mode is first so QR is reachable without scrolling. */
export const SETUP_SECTION_ORDER = [
  'GAME MODE',
  'PLAYERS',
  'QUESTIONS',
  'DIFFICULTY',
] as const;

export const SETUP_GAME_MODE_OPTIONS: { value: AnswerMode; label: string }[] = [
  { value: 'shout', label: 'SHOUT OUT' },
  { value: 'buzz', label: 'BUZZ-IN' },
  { value: 'turn', label: 'TURN BASED' },
  { value: 'everyone', label: 'EVERYONE ANSWERS' },
  { value: 'qr', label: 'MULTI-DEVICE (QR)' },
];

export const SETUP_QR_SERVER_SECTION = 'ROOM SERVER URL';
export const SETUP_QR_CREATE_ROOM_LABEL = 'Create Room';

/** Settings applied when Home opens Setup through Host QR Game. */
export function hostQrSetupPatch(): Pick<GameSettings, 'answerMode' | 'beatTheAi' | 'voiceEnabled'> {
  return {
    answerMode: 'qr',
    beatTheAi: false,
    voiceEnabled: false,
  };
}

export function setupSectionIndex(section: (typeof SETUP_SECTION_ORDER)[number]): number {
  return SETUP_SECTION_ORDER.indexOf(section);
}
