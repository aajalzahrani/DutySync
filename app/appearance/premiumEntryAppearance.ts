import type { PremiumAppearancePalette, ResolvedAppearance } from './premiumAppearancePolicy';

type Styles = Record<string, any>;
function merge<T extends Styles>(base:T,changes:Styles):T {
  return Object.fromEntries(Object.entries(base).map(([key,style])=>[key,changes[key]?{...style,...changes[key]}:style])) as T;
}
// Deliberately named, screen-specific styles. Brand/Hero graphics and geometry
// are never interpreted by a global color replacement rule.
export function adaptLoginAppearance<T extends Styles>(base:T,p:PremiumAppearancePalette,mode:ResolvedAppearance):T {
  if(mode==='light')return base;
  return merge(base,{
    screen:{backgroundColor:p.background},card:{backgroundColor:p.surface,borderColor:p.border},
    appName:{color:p.text},tagline:{color:p.secondary},cardTitle:{color:p.text},cardSub:{color:p.secondary},
    input:{backgroundColor:p.elevated,borderColor:p.border,color:p.text},
    button:{backgroundColor:p.coralAction},buttonText:{color:p.onCoralAction},
    demoBtn:{backgroundColor:p.elevated},demoText:{color:p.text},
    helpBtn:{backgroundColor:p.accentSoft},helpText:{color:p.accent},
    infoCard:{backgroundColor:p.surface,borderColor:p.border},infoTitle:{color:p.text},infoSub:{color:p.secondary},footer:{color:p.secondary},
  });
}
export function adaptResourceAppearance<T extends Styles>(base:T,p:PremiumAppearancePalette,mode:ResolvedAppearance):T {
  if(mode==='light')return base;
  const changes:Styles={
    searchInput:{color:p.text},searchWrap:{backgroundColor:p.surface,borderColor:p.border},
    backBtn:{backgroundColor:p.surface},editBtn:{backgroundColor:p.surface},
    chip:{backgroundColor:p.surface,borderColor:p.border},chipOn:{backgroundColor:p.elevated,borderColor:p.accent},
    chipText:{color:p.text},chipTextOn:{color:p.text},
    contactIcon:{backgroundColor:p.accentSoft},infoPill:{backgroundColor:p.elevated},
    leaveIntro:{backgroundColor:p.surface,borderColor:p.border},aboutHeroBadge:{backgroundColor:p.accentSoft},
    aboutIcon:{backgroundColor:p.accentSoft},aboutPrimaryBlock:{borderTopColor:p.border},
    leaveIcon:{backgroundColor:'#2B2548'},actionBlock:{backgroundColor:'#153B32'},actionBlockNight:{backgroundColor:'#2B2548'},
    deleteBtn:{backgroundColor:p.surface},deleteText:{color:'#FF9C96'},editInput:{backgroundColor:p.elevated,color:p.text,borderColor:p.border},smallBtn:{backgroundColor:p.accentSoft},
    saveBtn:{backgroundColor:p.coralAction},saveText:{color:p.onCoralAction},callBtn:{backgroundColor:'#245F49'},
  };
  for(const key of ['title','contactName','infoValue','aboutHeroTitle','aboutPrimaryValue','aboutValue','leaveTitle','actionValue','editorTitle'])changes[key]={color:p.text};
  for(const key of ['sub','infoLabel','leaveIntroText','aboutHeroSub','aboutPrimaryLabel','aboutLabel','aboutHint','actionLabel','editLabel'])changes[key]={color:p.secondary};
  for(const key of ['sectionText','aboutHeroEyebrow','smallBtnText'])changes[key]={color:p.accent};
  return merge(base,changes);
}
