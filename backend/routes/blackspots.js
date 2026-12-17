import { Router } from 'express';
import { validPoint } from '../geo.js';
import { findBlackspots,nearbySpots } from '../services/opensearch.js';
export const router=Router();
/** POST /api/blackspots {waypoints:[{lat,lng}]} -> nearby approximate MoRTH centroids. */
router.post('/',async(req,res)=>{const points=req.body?.waypoints;if(!Array.isArray(points)||!points.length||points.length>500||!points.every(validPoint)){const e=new Error('Expected 1–500 valid waypoints');e.status=400;throw e;}res.json({blackspots:nearbySpots(points,await findBlackspots(points)),locationAccuracy:'approximate_centroid'});});
