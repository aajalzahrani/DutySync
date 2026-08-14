export const eventExperienceColors = {
  mutedText: '#5F6B7C',
  coralText: '#B9443A',
  sageText: '#2B7655',
  redText: '#B9443A',
  amberText: '#8F5A00',
} as const;

export const eventShiftIdentityColors = {
  day: {
    text: '#8F5A00',
    icon: '#9A6500',
    background: '#FFF7E4',
    border: '#F1DBA5',
    surfaceBackground: '#FFFBF1',
    surfaceBorder: '#F0E0B9',
    activeText: '#754900',
    activeBackground: '#FFF0C8',
    activeBorder: '#E5BE63',
    heroIcon: '#FFE3A3',
  },
  night: {
    text: '#5B4BB0',
    icon: '#6651C7',
    background: '#F3F0FF',
    border: '#D9D2FF',
    surfaceBackground: '#F7F5FF',
    surfaceBorder: '#DDD7FF',
    activeText: '#4E3F9D',
    activeBackground: '#EAE5FF',
    activeBorder: '#9E90EA',
    heroIcon: '#D9D2FF',
  },
} as const;

export const EVENT_TOUCH_HIT_SLOP = {
  top: 6,
  bottom: 6,
  left: 6,
  right: 6,
} as const;
