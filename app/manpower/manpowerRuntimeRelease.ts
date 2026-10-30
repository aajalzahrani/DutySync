import {useEffect,useState} from 'react';
import {auth,cloudFunctions} from '../firebaseConfig';
import {httpsCallable} from '../viewAs/guardedFunctions';
import {useAppSession} from '../session/AppSessionContext';

export type ManpowerReleaseState = Readonly<{
  configurationAvailable:boolean;
  operational:boolean;
}>;
const HELD:ManpowerReleaseState=Object.freeze({configurationAvailable:false,operational:false});
const CACHE_TTL_MS=90_000;
let epoch=0;
let last:{uid:string;epoch:number;expires:number;result:ManpowerReleaseState}|null=null;
let pending:{uid:string;epoch:number;promise:Promise<ManpowerReleaseState>}|null=null;
/** Bounded on-demand capability check: at most once per verified session / 90 seconds.
 * A missing server, offline device, invalid identity or old client fails closed.
 * Never use this for final authorization: Callable mutations reverify on backend. */
export async function fetchManpowerRelease(uid:string):Promise<ManpowerReleaseState>{
  if(!uid || auth.currentUser?.uid!==uid) return HELD;
  const requestEpoch=epoch;
  const now=Date.now();
  if(last?.uid===uid&&last.epoch===requestEpoch&&last.expires>now) return last.result;
  if(pending?.uid===uid&&pending.epoch===requestEpoch) return pending.promise;
  const promise=(async()=>{
    try{
      // Install the in-flight handle before any guard can throw synchronously.
      await Promise.resolve();
      const callable=httpsCallable(cloudFunctions,'getManpowerFeatureAvailability');
      const response=await callable({});
      const row=response.data as any;
      const result:ManpowerReleaseState={
        configurationAvailable:row?.ok===true&&row?.configurationAvailable===true,
        operational:row?.ok===true&&row?.operational===true,
      };
      // A positive status has a short TTL; a missing server retries on next view.
      if(epoch!==requestEpoch || auth.currentUser?.uid!==uid) return HELD;
      last={uid,epoch:requestEpoch,expires:Date.now()+(result.configurationAvailable?CACHE_TTL_MS:10_000),result};
      return result;
    }catch{return HELD;}
    finally{if(pending?.uid===uid&&pending.epoch===requestEpoch) pending=null;}
  })();
  pending={uid,epoch:requestEpoch,promise};
  return promise;
}
export function invalidateManpowerReleaseCache(){epoch+=1;last=null;pending=null;}
export function useManpowerRuntimeRelease(active=true):ManpowerReleaseState{
  const session=useAppSession();
  const uid=String(session.authUid||'');
  const eligible=active && !!uid && session.verificationStatus==='verified'
    && !session.isViewAsActive && !session.isShowcaseActive;
  const [state,setState]=useState<{uid:string;result:ManpowerReleaseState}>({uid:'',result:HELD});
  useEffect(()=>{
    if(!eligible){setState({uid:'',result:HELD});return;}
    let live=true;
    void fetchManpowerRelease(uid).then((row)=>{if(live)setState({uid,result:row});});
    return ()=>{live=false;};
  },[eligible,uid]);
  return eligible&&state.uid===uid?state.result:HELD;
}
