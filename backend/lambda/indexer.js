import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws-v3';

const endpoint = process.env.OPENSEARCH_NODE;
const region = process.env.AWS_REGION || 'ap-south-1';
const client = endpoint ? new Client({ node: endpoint, ...AwsSigv4Signer({ region }), requestTimeout: 10_000 }) : null;
const indexFor = {
  'corridor.telemetry.raw': 'corridor-telemetry-history',
  'danger.alerts.high': 'verified-danger-alerts',
  'incidents.verified.live': 'verified-danger-alerts',
};
let initialized = false;

async function ensureIndices() {
  if (initialized) return;
  for (const index of new Set(Object.values(indexFor))) {
    const exists = await client.indices.exists({ index });
    if (!exists.body) {
      try {
        await client.indices.create({ index, body: { mappings: { properties: {
          location: { type: 'geo_point' }, h3: { type: 'keyword' }, timestamp: { type: 'date' },
          type: { type: 'keyword' }, dangerScore: { type: 'integer' },
        } } } });
      } catch (error) {
        if (error.meta?.body?.error?.type !== 'resource_already_exists_exception') throw error;
      }
    }
  }
  initialized = true;
}

/** SQS partial-batch response retries only documents rejected by OpenSearch. */
export async function handler(event) {
  if (!client) throw new Error('OPENSEARCH_NODE is required');
  await ensureIndices();
  const failures = new Set();
  const accepted = [];
  for (const record of event.Records || []) {
    try {
      const { eventId, type, event: payload } = JSON.parse(record.body);
      if (!indexFor[type] || !Number.isFinite(payload?.lat) || !Number.isFinite(payload?.lng)) {
        throw new Error('Unsupported event or missing coordinates');
      }
      accepted.push({
        id: eventId || record.messageId,
        index: indexFor[type],
        document: { ...payload, type, timestamp: payload.timestamp || new Date().toISOString(),
          location: { lat: payload.lat, lon: payload.lng } },
      });
    } catch (error) {
      console.error('Invalid SQS event', { messageId: record.messageId, error: error.message });
      failures.add(record.messageId);
    }
  }
  if (accepted.length) {
    try {
      const body = accepted.flatMap(item => [{ index: { _index: item.index, _id: item.id } }, item.document]);
      const response = await client.bulk({ body, refresh: false });
      if (response.body.errors) {
        response.body.items.forEach((item, i) => {
          if (item.index.status >= 300) failures.add(accepted[i].id);
        });
      }
    } catch (error) {
      console.error('OpenSearch batch failed', { error: error.message });
      accepted.forEach(item => failures.add(item.id));
    }
  }
  return { batchItemFailures: [...failures].map(itemIdentifier => ({ itemIdentifier })) };
}
