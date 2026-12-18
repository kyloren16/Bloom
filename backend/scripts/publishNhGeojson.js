import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

export async function publishNhGeojson(path, bucket, region = process.env.AWS_REGION || 'ap-south-1') {
  if (!bucket) throw new Error('An S3 bucket name is required');
  const body = await readFile(resolve(path));
  const collection = JSON.parse(body);
  if (collection.type !== 'FeatureCollection' || !collection.features?.length) throw new Error('Expected prepared NH GeoJSON');
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 16);
  const key = `national-highways/nh-${hash}.geojson`;
  const client = new S3Client({ region });
  try {
    await client.send(new PutObjectCommand({
      Bucket: bucket, Key: key, Body: body, ContentType: 'application/geo+json',
      CacheControl: 'public, max-age=31536000, immutable',
      Metadata: { source: 'official-import', sha256: createHash('sha256').update(body).digest('hex') },
    }));
  } finally {
    client.destroy();
  }
  return { bucket, key, region, bytes: body.length, segments: collection.features.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [path, bucket] = process.argv.slice(2);
  if (!path || !bucket) throw new Error('Usage: npm run publish:nh -- <prepared.geojson> <bucket>');
  console.log(await publishNhGeojson(path, bucket));
}
