import { Router } from 'express';
import { backend } from '../cache.js';
import { kafkaStatus } from '../services/kafka.js';
import { osStatus } from '../services/opensearch.js';
export const router=Router();
/** GET /api/health -> process and optional infrastructure readiness. */
router.get('/',async(req,res)=>res.json({status:'ok',uptimeSec:Math.round(process.uptime()),services:{cache:backend(),redpanda:kafkaStatus(),opensearch:await osStatus()}}));
