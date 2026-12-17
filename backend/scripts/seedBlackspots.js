import { resolve } from 'node:path';
import { seedBlackspots } from '../services/opensearch.js';
try{const file=process.argv[2]?resolve(process.argv[2]):undefined;console.log(`Seeded ${await seedBlackspots(file)} blackspots from ${file||'bundled North India GeoJSON'}`);}catch(e){console.error(e);process.exitCode=1;}
