export const BACKDROP_ID = 'ha-theme-backdrop';

// Used by the workspace and the independent account-switch view.
export const THEME_BACKDROP_GRADIENTS = {
  aurora: {
    light: 'linear-gradient(155deg, rgba(212, 232, 255, 0.56), rgba(226, 224, 255, 0.46) 54%, rgba(246, 224, 244, 0.38))',
    dark: 'linear-gradient(155deg, rgba(38, 72, 138, 0.32), rgba(54, 42, 118, 0.24) 55%, rgba(78, 36, 92, 0.18))',
  },
  sakura: {
    light: 'linear-gradient(155deg, rgba(255, 214, 230, 0.54), rgba(255, 224, 234, 0.44) 54%, rgba(255, 230, 218, 0.38))',
    dark: 'linear-gradient(155deg, rgba(118, 38, 76, 0.30), rgba(96, 36, 68, 0.22) 55%, rgba(108, 46, 58, 0.18))',
  },
  forest: {
    light: 'linear-gradient(155deg, rgba(206, 242, 224, 0.54), rgba(220, 245, 232, 0.44) 54%, rgba(236, 246, 214, 0.38))',
    dark: 'linear-gradient(155deg, rgba(16, 92, 68, 0.32), rgba(18, 78, 72, 0.24) 55%, rgba(34, 82, 48, 0.18))',
  },
  amber: {
    light: 'linear-gradient(155deg, rgba(255, 234, 198, 0.54), rgba(255, 238, 210, 0.44) 54%, rgba(255, 228, 206, 0.38))',
    dark: 'linear-gradient(155deg, rgba(112, 64, 18, 0.32), rgba(96, 52, 20, 0.24) 55%, rgba(104, 48, 22, 0.18))',
  },
  gemini: {
    light: 'linear-gradient(155deg, rgba(243, 238, 255, 0.30), rgba(253, 244, 255, 0.16) 50%, rgba(255, 248, 238, 0.24))',
    dark: 'linear-gradient(155deg, rgba(20, 18, 56, 0.26), rgba(32, 16, 58, 0.16) 52%, rgba(16, 20, 48, 0.22))',
  },
} as const;
