import {useEffect,useRef,useState} from 'react';
import {cloud,readFamily,writeFamily,canonical,syncDecision} from './cloud.mjs';

const META='pace_cloud_sync_v1';
const RECOVERY='pace_cloud_recovery_v1';
function loadRecovery(){try{const r=JSON.parse(localStorage.getItem(RECOVERY));return r&&validShape(r.payload)?r:null}catch{return null}}
function loadMeta(){try{return JSON.parse(localStorage.getItem(META))||null}catch{return null}}
function storeMeta(m){try{localStorage.setItem(META,JSON.stringify(m));return true}catch{return false}}
function download(value,label){const payload={exportedAt:new Date().toISOString(),version:2,books:value.books,readers:value.readers};const u=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='pace-'+label+'-'+payload.exportedAt.slice(0,10)+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
function validShape(p){return p&&Array.isArray(p.books)&&Array.isArray(p.readers)&&p.readers.length>0}
export function useCloudLibrary({library,applyLibrary,validate,enabled,saveError}){
  const [profileBusy,setProfileBusy]=useState(false),[profileMessage,setProfileMessage]=useState('');
  const [recovery,setRecovery]=useState(loadRecovery);
  function saveRecovery(payload,source){
    const copy={payload,source,savedAt:new Date().toISOString()};
    try{localStorage.setItem(RECOVERY,JSON.stringify(copy));}catch{throw Error('Could not save the safety backup on this device. No library was replaced. Free up local storage and try again.')}
    setRecovery(copy);
  }
  const [session,setSession]=useState(null),[status,setStatus]=useState('Local only'),[busy,setBusy]=useState(false),[review,setReview]=useState(null),[active,setActive]=useState(false),[last,setLast]=useState(null);
  const latest=useRef(library);latest.current=library;
  const sessionRef=useRef(null),activeRef=useRef(false),lock=useRef(false),reviewRef=useRef(null),meta=useRef(loadMeta()),generation=useRef(0),blocked=useRef(false),saveErrorRef=useRef(saveError);saveErrorRef.current=saveError;
  const setReviewState=v=>{reviewRef.current=v;setReview(v)};
  const markActive=v=>{activeRef.current=v;setActive(v)};
  const acceptMeta=(row,payload)=>{const m={household:row.id,base:canonical(payload),revision:row.revision,at:row.updated_at,userId:sessionRef.current?.user.id,connected:true};if(canonical(meta.current)!==canonical(m)&&!storeMeta(m)){blocked.current=true;throw Error('Could not save sync metadata. Export a backup before retrying.')}meta.current=m;setLast(m.at)};
  useEffect(()=>{
    if(!enabled||!cloud)return;
    let alive=true;
    const {data:{subscription}}=cloud.auth.onAuthStateChange((_event,s)=>{
      if(!alive)return;
      const previous=sessionRef.current?.user.id;
      sessionRef.current=s;setSession(s);
      if(previous!==s?.user.id){generation.current++;const resume=!!s&&meta.current?.connected===true&&meta.current?.userId===s.user.id;markActive(resume);setReviewState(null);setProfileMessage('');setStatus(resume?'Checking cloud library…':s?'Signed in — connect your library':'Local only');if(resume)setLast(meta.current.at);else setLast(null);}
    });
    return()=>{alive=false;generation.current++;subscription.unsubscribe()};
  },[enabled]);
  async function sync(action='auto'){
    if(!enabled||!cloud||!sessionRef.current||lock.current)return;
    if(blocked.current||saveErrorRef.current){setStatus('Local storage needs attention — export a backup');return}
    if(action==='auto'&&(!activeRef.current||reviewRef.current))return;
    if(!navigator.onLine){setStatus('Offline — changes kept on this device');return}
    lock.current=true;setBusy(true);const g=generation.current;
    const still=()=>generation.current===g&&!!sessionRef.current;
    try{
      const row=await readFamily();if(!still())return;
      const current=latest.current, remote=row.payload===null?null:validate(row.payload);
      if(row.payload!==null&&!remote)throw Error('Cloud data could not be validated. No changes made.');
      const base=meta.current?.household===row.id?meta.current.base:null;
      const decision=syncDecision(current,remote,base);
      if(action==='connect'&&decision==='same'){acceptMeta(row,current);markActive(true);setReviewState(null);setStatus('Synced');return}
      if(action==='connect'&&['initialize','review','conflict','push','pull'].includes(decision)){
        setReviewState({row,remote,local:canonical(current),decision});setStatus('Review before connecting');return;
      }
      if(!activeRef.current)return;
      if(decision==='same'){acceptMeta(row,current);setStatus('Synced');return}
      if(decision==='pull'){
        if(canonical(latest.current)!==canonical(current))return;
        if(!applyLibrary(remote))throw Error('Could not save cloud data locally.');
        acceptMeta(row,remote);setStatus('Synced');return;
      }
      if(decision==='push'){
        const result=await writeFamily(row.id,row.revision,current);if(!still())return;
        acceptMeta(result,current);setStatus(canonical(latest.current)===canonical(current)?'Synced':'Changes waiting to sync');return;
      }
      setReviewState({row,remote,local:canonical(current),decision});setStatus('Review needed — both copies are safe');
    }catch(e){if(still())setStatus(navigator.onLine?'Sync paused: '+e.message:'Offline — changes kept on this device')}
    finally{lock.current=false;setBusy(false)}
  }
  async function resolve(choice){
    const r=reviewRef.current;if(!r||lock.current||!sessionRef.current)return;
    if(blocked.current||saveErrorRef.current){setStatus('Local storage needs attention — export a backup');return}
    if(canonical(latest.current)!==r.local){setReviewState(null);setStatus('Local library changed — review again');return}
    lock.current=true;setBusy(true);setStatus('Saving your library…');const g=generation.current;
    try{
      const fresh=await readFamily();if(generation.current!==g)return;
      if(fresh.id!==r.row.id||fresh.revision!==r.row.revision||canonical(latest.current)!==r.local){setReviewState(null);setStatus('Library changed — review again');return}
      if(choice==='cloud'){
        if(!r.remote)throw Error('There is no cloud library yet.');
        saveRecovery(latest.current,'device');
        if(!applyLibrary(r.remote))throw Error('Could not save cloud data locally.');
        acceptMeta(fresh,r.remote);
      }else if(choice==='local'){
        if(r.remote!==null)saveRecovery(r.remote,'cloud');
        const snapshot=latest.current;
        const saved=await writeFamily(fresh.id,fresh.revision,snapshot);if(generation.current!==g)return;
        acceptMeta(saved,snapshot);
      }else return;
      markActive(true);setReviewState(null);setStatus('Synced');
    }catch(e){setStatus('Sync paused: '+e.message)}
    finally{lock.current=false;setBusy(false)}
  }
  useEffect(()=>{
    if(!enabled||!session||!active)return;
    const timer=setTimeout(()=>sync(),900);
    return()=>clearTimeout(timer);
  },[enabled,session,active,library]);
  useEffect(()=>{
    if(!enabled||!session||!active)return;
    const run=()=>{if(document.visibilityState==='visible')sync()};
    const timer=setInterval(run,15000);
    window.addEventListener('online',run);window.addEventListener('focus',run);document.addEventListener('visibilitychange',run);
    return()=>{clearInterval(timer);window.removeEventListener('online',run);window.removeEventListener('focus',run);document.removeEventListener('visibilitychange',run)};
  },[enabled,session,active]);
  useEffect(()=>{
    const onStorage=e=>{if(['pace_books_v1','pace_readers_v1',META].includes(e.key)){blocked.current=true;markActive(false);setReviewState(null);setStatus('Another tab changed local data — export a backup, then reload before syncing.')}};
    window.addEventListener('storage',onStorage);return()=>window.removeEventListener('storage',onStorage)
  },[]);
  async function signIn(email,password){
    if(!cloud)return;setBusy(true);
    try{const {error}=await cloud.auth.signInWithPassword({email:email.trim(),password});if(error)throw error;setStatus('Signed in — connect your library')}
    catch(e){setStatus('Sign-in failed: '+e.message)}finally{setBusy(false)}
  }
  function disconnect(){markActive(false);setReviewState(null);if(meta.current){const m={...meta.current,connected:false};if(!storeMeta(m))blocked.current=true;meta.current=m;}}
  async function linkReader(id){
    if(!cloud||!sessionRef.current||!activeRef.current||reviewRef.current||lock.current||profileBusy)return false;
    if(!latest.current.readers.some(r=>r.id===id&&!r.archived)){setProfileMessage('Choose an active reader.');return false;}
    const userId=sessionRef.current.user.id;setProfileBusy(true);setProfileMessage('');
    try{const {data,error}=await cloud.auth.updateUser({data:{pace_reader_id:id}});if(error)throw error;if(sessionRef.current?.user.id!==userId)return false;const updated={...sessionRef.current,user:data.user};sessionRef.current=updated;setSession(updated);setProfileMessage('Your reader profile is linked.');return true;}
    catch(e){setProfileMessage('Could not link profile: '+e.message);return false;}finally{setProfileBusy(false);}
  }
  async function signOut(){
    if(lock.current||profileBusy)return;disconnect();generation.current++;
    try{const {error}=await cloud.auth.signOut({scope:'local'});if(error)throw error;setStatus('Local only — library retained')}
    catch(e){setStatus('Sign-out failed: '+e.message)}
  }
  return {available:!!cloud&&enabled,session,status,busy,review,active,last,recovery,profileBusy,profileMessage,linkedReaderId:session?.user?.user_metadata?.pace_reader_id||null,linkReader,signIn,signOut,connect:()=>sync('connect'),sync:()=>sync('auto'),resolve,cancel:()=>{disconnect();setStatus('Local only — changes retained')},download,downloadRecovery:()=>{if(recovery)download(recovery.payload,'recovery-'+recovery.source)}};
}

