import { createAppearancePreferenceCoordinator } from './appearancePreferenceCoordinator';
import { PREMIUM_APPEARANCE_STORAGE_KEY, type PremiumAppearanceMode } from './premiumAppearancePolicy';

export function appearanceAccountKey(uid:unknown):string {
  return `${PREMIUM_APPEARANCE_STORAGE_KEY}:account:${typeof uid==='string'&&uid?'uid:'+encodeURIComponent(uid):'guest'}`;
}
export function createScopedAppearancePreferences({read,write,publish}:{
  read:(key:string)=>Promise<unknown>;
  write:(key:string,mode:PremiumAppearanceMode)=>Promise<void>;
  publish:(value:{mode:PremiumAppearanceMode;hydrated:boolean})=>void;
}) {
  const accounts=new Map<string,ReturnType<typeof createAppearancePreferenceCoordinator>>();
  let active:string|null=null,generation=0;
  return {
    async selectAccount(uid:unknown){
      if(active)accounts.get(active)?.deactivate();
      const key=appearanceAccountKey(uid),request=++generation;active=key;
      publish({mode:'light',hydrated:false});
      if(!accounts.has(key))accounts.set(key,createAppearancePreferenceCoordinator({
        read:()=>read(key),write:mode=>write(key,mode),
        publish:mode=>{if(active===key)publish({mode,hydrated:true});},
      }));
      try{await accounts.get(key)!.activate();}
      catch{if(active===key&&request===generation)publish({mode:'light',hydrated:true});}
    },
    async setMode(mode:PremiumAppearanceMode){
      if(!active)throw new Error('Appearance is unavailable. Please try again.');
      await accounts.get(active)!.setMode(mode);
    },
    deactivate(){if(active)accounts.get(active)?.deactivate();active=null;generation++;},
  };
}
