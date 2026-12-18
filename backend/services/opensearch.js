import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws-v3';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { distanceKm } from '../geo.js';
const client=config.opensearchNode?new Client({
  node:config.opensearchNode,
  requestTimeout:2500,
  ...(config.opensearchAwsSigv4?AwsSigv4Signer({region:config.awsRegion}):{}),
  ...(!config.opensearchAwsSigv4&&config.opensearchUsername?{auth:{username:config.opensearchUsername,password:config.opensearchPassword}}:{}),
}):null;
const mappings={'morth-blackspots':{properties:{location:{type:'geo_point'},id:{type:'keyword'},name:{type:'text'},state:{type:'keyword'},nh:{type:'keyword'}}},'corridor-telemetry-history':{properties:{location:{type:'geo_point'},h3:{type:'keyword'},timestamp:{type:'date'}}},'verified-danger-alerts':{properties:{location:{type:'geo_point'},h3:{type:'keyword'},timestamp:{type:'date'}}}};
export async function ensureIndices(){if(!client)return false;for(const [index,mapping] of Object.entries(mappings)){const exists=await client.indices.exists({index});if(!exists.body)await client.indices.create({index,body:{mappings:{...mapping,dynamic:true}}});}return true;}
export async function osStatus(){if(!client)return 'disabled';try{await client.ping();return 'ok';}catch{return 'offline';}}
export async function blackspotCount(){if(!client)return null;try{return (await client.count({index:'morth-blackspots'})).body.count;}catch{return null;}}
const dataPath=fileURLToPath(new URL('../../src/data/morth_blackspots.json',import.meta.url));
async function readBlackspots(path,accuracy){const j=JSON.parse(await readFile(path,'utf8'));if(j.type!=='FeatureCollection'||!Array.isArray(j.features))throw new Error('Expected a GeoJSON FeatureCollection');return j.features.map(f=>{const [lng,lat]=f.geometry?.coordinates||[];if(!Number.isFinite(lat)||!Number.isFinite(lng)||!f.properties?.id)throw new Error('Blackspot requires id and point coordinates');return {...f.properties,lat,lng,location:{lat,lon:lng},locationAccuracy:accuracy};});}
export async function localBlackspots(){return readBlackspots(dataPath,'approximate_centroid');}
export async function seedBlackspots(path=dataPath){if(!client)throw new Error('OPENSEARCH_NODE is required');await ensureIndices();const spots=await readBlackspots(path,path===dataPath?'approximate_centroid':'source_coordinate'),body=spots.flatMap(s=>[{index:{_index:'morth-blackspots',_id:s.id}},s]);const result=await client.bulk({body,refresh:true});if(result.body.errors)throw new Error('OpenSearch bulk seed contained errors');return spots.length;}
export async function findBlackspots(points){if(client)try{const body={size:1000,query:{bool:{should:points.map(p=>({geo_distance:{distance:'10km',location:{lat:p.lat,lon:p.lng}}})),minimum_should_match:1}}};const r=await client.search({index:'morth-blackspots',body});return r.body.hits.hits.map(h=>h._source);}catch(e){console.warn('OpenSearch query unavailable:',e.message);}return localBlackspots();}
export async function bulkIndex(index,events){if(!client||!events.length)return;const body=events.flatMap(e=>[{index:{_index:index}}, {...e,location:{lat:e.lat,lon:e.lng}}]);const response=await client.bulk({body});if(response.body.errors)throw new Error('OpenSearch bulk index contained errors');}
export async function nationalOverview(){
  if(!client)return null;
  const [history,alerts]=await Promise.all([
    client.search({index:'corridor-telemetry-history',body:{size:0,track_total_hits:true,query:{range:{timestamp:{gte:'now-24h'}}},aggs:{hourly:{date_histogram:{field:'timestamp',fixed_interval:'1h',min_doc_count:0,extended_bounds:{min:'now-24h/h',max:'now/h'}},aggs:{danger:{avg:{field:'dangerScore'}},minVisibility:{min:{field:'effectiveVisibilityM'}},peakPm25:{max:{field:'pm2_5'}}}}}}}),
    client.search({index:'verified-danger-alerts',body:{size:20,sort:[{timestamp:{order:'desc'}}],query:{range:{timestamp:{gte:'now-24h'}}}}}),
  ]);
  return {
    totalTelemetry:history.body.hits.total.value,
    trend:history.body.aggregations.hourly.buckets.map(bucket=>({timestamp:bucket.key_as_string,count:bucket.doc_count,meanDangerScore:bucket.danger.value,minVisibilityM:bucket.minVisibility.value,peakPm25:bucket.peakPm25.value})),
    alerts:alerts.body.hits.hits.map(hit=>hit._source),
  };
}
export function nearbySpots(points,spots){const hits=[];for(const s of spots){const d=Math.min(...points.map(p=>distanceKm(p,s)));if(d<=10)hits.push({spot:s,distanceKm:d});}return hits.sort((a,b)=>a.distanceKm-b.distanceKm);}
