import { resolve } from 'node:path';
import { seedBlackspots } from '../services/dynamodb.js';

try {
  const file = process.argv[2] ? resolve(process.argv[2]) : undefined;
  const count = await seedBlackspots(file);
  console.log(
    `Seeded ${count} blackspots (H3 Res-5) into DynamoDB from ${file || 'bundled MoRTH GeoJSON'}`
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
