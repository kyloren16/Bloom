import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { refreshCorridors } from './corridors.js';
export const router=Router();
/** POST /internal/prewarm with x-prewarm-secret -> fresh corridor cards. */
router.post('/',async(req,res)=>{const supplied=req.get('x-prewarm-secret')||'',expected=config.prewarmSecret;if(!expected||Buffer.byteLength(supplied)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return res.status(403).json({error:'Forbidden'});res.json({corridors:await refreshCorridors()});});
