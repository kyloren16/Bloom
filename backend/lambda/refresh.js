import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';

const ssm = new SSMClient({ region: process.env.AWS_REGION || 'ap-south-1' });
let cachedSecret = null;
let cachedAt = 0;

async function secret() {
  if (cachedSecret && Date.now() - cachedAt < 300_000) return cachedSecret;
  const name = process.env.PREWARM_SECRET_PARAMETER;
  if (!name) throw new Error('PREWARM_SECRET_PARAMETER is required');
  const response = await ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  cachedSecret = response.Parameter?.Value;
  if (!cachedSecret) throw new Error('Prewarm secret parameter was empty');
  cachedAt = Date.now();
  return cachedSecret;
}

/** EventBridge Scheduler invokes this public-subnet-free Lambda with {action:"grid"|"corridors"}. */
export async function handler(event) {
  const action = event?.action;
  const path = action === 'grid' ? '/internal/refresh-nh-grid'
    : action === 'corridors' ? '/internal/prewarm' : null;
  if (!path) throw new Error('Expected action grid or corridors');
  const base = process.env.API_BASE_URL;
  if (!base || !base.startsWith('https://')) throw new Error('API_BASE_URL must be HTTPS');
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'x-prewarm-secret': await secret() },
    signal: AbortSignal.timeout(480_000),
  });
  if (!response.ok) throw new Error(`Refresh ${action} failed with HTTP ${response.status}`);
  return { action, status: response.status };
}
