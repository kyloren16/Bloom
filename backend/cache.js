import Redis from 'ioredis';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from './config.js';
const memory=new Map();
let redis=null, ready=false;
const stats={hits:0,misses:0};
export const cacheRequestContext=new AsyncLocalStorage();
if(config.redisUrl){redis=new Redis(config.redisUrl,{lazyConnect:true,maxRetriesPerRequest:1,connectTimeout:1500,retryStrategy:()=>null,...(config.redisUrl.startsWith('rediss:')?{tls:{}}:{})});redis.on('ready',()=>{ready=true});redis.on('error',()=>{ready=false});redis.on('close',()=>{ready=false});redis.connect().catch(()=>{ready=false});}
const prune=setInterval(()=>{const now=Date.now();for(const [k,v] of memory)if(v.expiresAt<=now)memory.delete(k)},60000);prune.unref();
export const backend=()=>ready?'valkey':'memory';
export const cacheStats=()=>({...stats,hitRate:Math.round(100*stats.hits/Math.max(1,stats.hits+stats.misses)),backend:backend()});
export const requestCacheStats=()=>cacheRequestContext.getStore()||{hits:0,misses:0};
export async function getMany(keys){let values;if(ready){try{values=(await redis.mget(...keys)).map(v=>v===null?null:JSON.parse(v));}catch{ready=false;}}if(!values)values=keys.map(k=>{const v=memory.get(k);return v&&v.expiresAt>Date.now()?v.value:null});values.forEach(v=>{const hit=v!==null;if(hit)stats.hits++;else stats.misses++;const request=cacheRequestContext.getStore();if(request){if(hit)request.hits++;else request.misses++;}});return values;}
export async function setMany(entries,ttl){for(const [key,value] of entries)memory.set(key,{value,expiresAt:Date.now()+ttl*1000});if(ready&&entries.length){try{const pipeline=redis.pipeline();for(const [key,value] of entries)pipeline.setex(key,ttl,JSON.stringify(value));await pipeline.exec();}catch{ready=false;}}}
export async function get(key){return (await getMany([key]))[0]}
export async function set(key,value,ttl){await setMany([[key,value]],ttl)}
export async function closeCache(){clearInterval(prune);if(redis)redis.disconnect();}
