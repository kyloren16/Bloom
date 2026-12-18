import { Router } from 'express';
import { config } from '../config.js';
import { cell,validPoint } from '../geo.js';
import { getMany,setMany } from '../cache.js';
import { roadBatch,inferRoad } from '../services/overpass.js';
import { publish } from '../services/events.js';
export const router=Router();
/** POST /api/roads {waypoints:[{lat,lng,distanceKm}],stepHints:[]} -> road metadata. */
export async function analyzeRoads(waypoints,hints=[]){if(!Array.isArray(waypoints)||!waypoints.length||waypoints.length>500||!waypoints.every(validPoint)){const e=new Error('Expected 1–500 valid waypoints');e.status=400;throw e;}const cells=waypoints.map(cell),unique=[...new Set(cells)],cached=await getMany(unique.map(c=>`osm:h3:${c}`)),misses=unique.flatMap((c,i)=>cached[i]===null?[{c,p:waypoints[cells.indexOf(c)]}]:[]);if(misses.length){const roads=await roadBatch(misses.map(x=>x.p),hints);await setMany(misses.flatMap((x,i)=>roads[i].source==='osm'?[[`osm:h3:${x.c}`,roads[i]]]:[]),config.ttl.roads);misses.forEach((x,i)=>{cached[unique.indexOf(x.c)]=roads[i]});}return waypoints.map((p,i)=>{const road=cached[unique.indexOf(cells[i])]||inferRoad(p.distanceKm||0,hints);if(road.source==='osm'&&(road.hazard||road.levelCrossing||road.lit==='no'))publish('incidents.verified.live',{lat:p.lat,lng:p.lng,h3:cells[i],timestamp:new Date().toISOString(),source:'OSM',hazard:road.hazard,levelCrossing:road.levelCrossing,unlit:road.lit==='no',osmWayId:road.osmWayId});return road;});}
router.post('/',async(req,res)=>res.json({roads:await analyzeRoads(req.body?.waypoints,req.body?.stepHints)}));
