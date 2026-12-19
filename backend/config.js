import { SSMClient, GetParametersByPathCommand } from '@aws-sdk/client-ssm';

const ssmPrefix = (process.env.SSM_PARAMETER_PREFIX || '').replace(/\/$/, '');
if (ssmPrefix) {
  const ssm = new SSMClient({ region: process.env.AWS_REGION || 'ap-south-1' });
  const allowed = new Set([
    'GOOGLE_SERVER_API_KEY',
    'WAQI_API_TOKEN',
    'PREWARM_SECRET',
    'REDIS_URL',
    'SQS_QUEUE_URL',
    'DYNAMODB_TABLE_PREFIX',
    'BEDROCK_MODEL_ID',
    'NH_GEOJSON_URL',
  ]);
  try {
    let nextToken;
    do {
      const page = await ssm.send(
        new GetParametersByPathCommand({
          Path: ssmPrefix,
          WithDecryption: true,
          Recursive: false,
          NextToken: nextToken,
        })
      );
      for (const parameter of page.Parameters || []) {
        const name = parameter.Name?.slice(ssmPrefix.length + 1);
        if (allowed.has(name) && !process.env[name]) {
          process.env[name] = parameter.Value;
        }
      }
      nextToken = page.NextToken;
    } while (nextToken);
  } finally {
    ssm.destroy();
  }
}

export const config = {
  port: Number(process.env.PORT || 3000),
  awsRegion: process.env.AWS_REGION || 'ap-south-1',
  allowedOrigins: (
    process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:3000'
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
  googleKey: process.env.GOOGLE_SERVER_API_KEY || '',
  waqiToken: process.env.WAQI_API_TOKEN || '',
  redisUrl: process.env.REDIS_URL || '',
  sqsQueueUrl: process.env.SQS_QUEUE_URL || '',
  dynamodbTablePrefix: (process.env.DYNAMODB_TABLE_PREFIX || '').trim(),
  bedrockModelId:
    process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModelId: (process.env.GEMINI_MODEL_ID || '').trim() || 'gemini-3.5-flash-lite',
  nhGeojsonUrl: process.env.NH_GEOJSON_URL || '',
  nhGeojsonPath: process.env.NH_GEOJSON_PATH || '',
  nhGridSnapshotPath: process.env.NH_GRID_SNAPSHOT_PATH || '',
  requireNationwide: process.env.NH_SOURCE_REQUIRED === 'true',
  nhMinSegments: Number(process.env.NH_MIN_SEGMENTS || 1000),
  nhMinCells: Number(process.env.NH_MIN_CELLS || 250),
  blackspotMinCount: Number(process.env.BLACKSPOT_MIN_COUNT || 1000),
  requireAwsServices: process.env.REQUIRE_AWS_SERVICES === 'true',
  prewarmSecret: process.env.PREWARM_SECRET || '',
  h3Resolution: 7,
  ttl: {
    atmosphere: 900,
    sensors: 900,
    route: 86400,
    corridors: 1200,
    nhGrid: 8 * 60 * 60,
  },
};

export const corridors = [
  {
    id: 'yamuna',
    name: 'Delhi to Agra',
    highway: 'Yamuna Expressway',
    origin: { lat: 28.6139, lng: 77.209 },
    destination: { lat: 27.1767, lng: 78.0081 },
  },
  {
    id: 'nh44',
    name: 'Chandigarh to Delhi',
    highway: 'NH-44',
    origin: { lat: 30.7333, lng: 76.7794 },
    destination: { lat: 28.6139, lng: 77.209 },
  },
  {
    id: 'nh48',
    name: 'Gurugram to Jaipur',
    highway: 'NH-48',
    origin: { lat: 28.4595, lng: 77.0266 },
    destination: { lat: 26.9124, lng: 75.7873 },
  },
  {
    id: 'agra-lucknow',
    name: 'Agra to Lucknow',
    highway: 'Agra–Lucknow Expressway',
    origin: { lat: 27.1767, lng: 78.0081 },
    destination: { lat: 26.8467, lng: 80.9462 },
  },
];
