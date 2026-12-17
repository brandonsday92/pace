import { createClient } from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
// Preview deployments must never connect to the shared household.
export const DESIGN_LAB=false;
const productionHost=import.meta.env.VITE_PACE_CLOUD_HOST || 'reading-tracker-pearl.vercel.app';
const isProductionHost=typeof window!=='undefined' && window.location.hostname===productionHost && window.location.protocol==='https:' && !globalThis.PACE_PREVIEW && new URLSearchParams(window.location.search).get('preview')!=='1';
export const cloud=!DESIGN_LAB&&isProductionHost&&url&&key?createClient(url,key):null;
export async function readFamily(){
  if(!cloud)throw Error('Cloud is not configured.');
  const {data,error}=await cloud.from('pace_households').select('id,name,payload,revision,updated_at').single();
  if(error)throw Error(error.message);
  return data;
}
export async function writeFamily(id,revision,payload){
  const {data,error}=await cloud.from('pace_households').update({payload}).eq('id',id).eq('revision',revision).select('id,name,payload,revision,updated_at').maybeSingle();
  if(error)throw Error(error.message);
  if(!data)throw Error('Conflict: the cloud library changed. Refresh before saving.');
  return data;
}
export function canonical(value){
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(v=>canonical(v)??'null').join(',')+']';
  return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
export function syncDecision(local,remote,base){
  const l=canonical(local),r=canonical(remote);
  if(remote===null)return 'initialize';
  if(l===r)return 'same';
  if(base===null)return 'review';
  if(l===base)return 'pull';
  if(r===base)return 'push';
  return 'conflict';
}

