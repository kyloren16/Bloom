import { Router } from 'express';
import { config } from '../config.js';
import { backend } from '../cache.js';
import { eventsReady, eventsStatus } from '../services/events.js';
import { osStatus, blackspotCount } from '../services/opensearch.js';
import { loadNhSegments } from '../services/nhGeometry.js';
export const router=Router();
/** GET /api/health -> process and optional infrastructure readiness. */
router.get('/',async(req,res)=>res.json({status:'ok',uptimeSec:Math.round(process.uptime()),services:{cache:backend(),sqs:eventsStatus(),opensearch:await osStatus()}}));
router.get('/ready',async(_req,res)=>{
  const [search,geometry,sqsReady,spots]=await Promise.all([
    osStatus(),
    loadNhSegments().then(value=>value.coverage).catch(()=>null),
    config.requireAwsServices?eventsReady():Promise.resolve(null),
    config.requireAwsServices?blackspotCount():Promise.resolve(null),
  ]);
  const issues=[];
  if(!geometry||config.requireNationwide&&geometry!=='imported')issues.push('nationwide NH geometry unavailable');
  if(config.requireAwsServices){
    if(backend()!=='valkey')issues.push('Valkey unavailable');
    if(search!=='ok')issues.push('OpenSearch unavailable');
    if(spots==null||spots<config.blackspotMinCount)issues.push(`MoRTH blackspot index below ${config.blackspotMinCount} records`);
    if(!sqsReady)issues.push('SQS unavailable');
    if(eventsStatus().state==='degraded')issues.push('SQS publishing degraded');
    if(!config.prewarmSecret)issues.push('prewarm secret not configured');
  }
  res.status(issues.length?503:200).json({status:issues.length?'not_ready':'ready',issues,geometryCoverage:geometry,services:{cache:backend(),sqs:eventsStatus(),opensearch:search}});
});
