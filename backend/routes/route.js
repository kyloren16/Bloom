import { Router } from 'express';
import { config } from '../config.js';
import { get,set } from '../cache.js';
import { cell,sampleRoute,validPoint } from '../geo.js';
import { googleRoute } from '../services/googleRoutes.js';
import { osrmRoute } from '../services/osrm.js';
export const router=Router();
/** POST /api/route {origin:{lat,lng},destination:{lat,lng},via?:[{lat,lng}]} -> route and 5 km samples. */
export async function computeRoute({origin,destination,via=[]}){if(!validPoint(origin)||!validPoint(destination)||!Array.isArray(via)||via.length>8||!via.every(validPoint)){const e=new Error('Invalid route coordinates');e.status=400;throw e;}const key=`route:${cell(origin)}:${cell(destination)}:${via.map(cell).join(':')}`,cached=await get(key);if(cached)return cached;let route;if(config.googleKey)try{route=await googleRoute(origin,destination,via);}catch(e){console.warn('Google Routes unavailable:',e.message);}route??=await osrmRoute(origin,destination,via);const result={...route,samples:sampleRoute(route.polyline),analyzedAt:new Date().toISOString()};await set(key,result,config.ttl.route);return result;}
router.post('/',async(req,res)=>res.json(await computeRoute(req.body||{})));
