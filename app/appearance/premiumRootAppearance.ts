import type { AppearanceSlots } from './premiumScreenAppearance';

export const forceUpdateSlots:AppearanceSlots={
  canvas:['screen'],surface:['card','secondaryButton'],raised:['iconWrap'],
  text:['title','secondaryButtonText'],secondary:['message','meta'],accent:['kicker'],
};
export const onboardingSlots:AppearanceSlots={
  canvas:['screen'],surface:['backBtn','skipBtn','stageSignal','row'],
  text:['stageCopy','title','rowTitle','demoButtonText'],secondary:['skipText','body','rowText'],
  accent:['stageLabel','kicker'],infoSurface:['demoButton'],
};
export const tabBadgeSlots:AppearanceSlots={warningSurface:['offlineBanner'],warning:['offlineText']};
