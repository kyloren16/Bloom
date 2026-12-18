import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { DANGER_ALERT_TTL_SECONDS } from '../dangerAlerts.js';

const prefix = (process.env.DYNAMODB_TABLE_PREFIX || 'bloom').trim();
const region = process.env.AWS_REGION || 'ap-south-1';

const client = new DynamoDBClient({ region });
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

const TELEMETRY_TABLE = `${prefix}-telemetry-history`;
const ALERTS_TABLE = `${prefix}-danger-alerts`;

const TELEMETRY_TYPES = new Set([
  'corridor_telemetry',
  'corridor.telemetry.raw',
]);
const ALERT_TYPES = new Set([
  'high_danger_alert',
  'danger.alerts.high',
  'incidents.verified.live',
]);

const SEVEN_DAYS_SEC = 7 * 24 * 3600;

async function batchWriteWithRetry(tableName, entries) {
  const failedMessageIds = new Set();

  for (let i = 0; i < entries.length; i += 25) {
    const chunk = entries.slice(i, i + 25);
    const deduped = new Map();
    for (const entry of chunk) {
      deduped.set(entry.dedupeKey, entry);
    }
    const batch = [...deduped.values()];

    let requestItems = {
      [tableName]: batch.map((entry) => ({ PutRequest: { Item: entry.item } })),
    };

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await docClient.send(
          new BatchWriteCommand({ RequestItems: requestItems })
        );
        const unprocessed = res.UnprocessedItems?.[tableName];
        if (!unprocessed?.length) {
          requestItems = null;
          break;
        }
        requestItems = { [tableName]: unprocessed };
        await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
      }

      if (requestItems?.[tableName]?.length) {
        for (const entry of batch) {
          failedMessageIds.add(entry.messageId);
        }
      }
    } catch (error) {
      console.error('DynamoDB batch write failed', {
        tableName,
        error: error.message,
      });
      for (const entry of batch) {
        failedMessageIds.add(entry.messageId);
      }
    }
  }

  return failedMessageIds;
}

/**
 * Standard (non-VPC) Node 22 SQS consumer writing telemetry history (+7d TTL)
 * and active danger alerts (+2h TTL) into Amazon DynamoDB.
 */
export async function handler(event) {
  const failures = new Set();
  const telemetryEntries = [];
  const alertEntries = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const record of event.Records || []) {
    try {
      const parsed = JSON.parse(record.body);
      const type = parsed.type;
      const payload = parsed.event ?? parsed;

      if (
        (!TELEMETRY_TYPES.has(type) && !ALERT_TYPES.has(type)) ||
        !Number.isFinite(payload?.lat) ||
        !Number.isFinite(payload?.lng)
      ) {
        throw new Error('Unsupported event type or missing coordinates');
      }

      const timestamp = payload.timestamp || new Date().toISOString();
      const h3 = String(payload.h3 || payload.h3Res4 || 'unknown');

      if (TELEMETRY_TYPES.has(type)) {
        const corridorId = String(
          payload.corridorId || payload.nh || h3 || 'national'
        );
        telemetryEntries.push({
          messageId: record.messageId,
          dedupeKey: `${corridorId}#${timestamp}`,
          item: {
            ...payload,
            corridorId,
            timestamp,
            type: 'corridor_telemetry',
            expiresAt: nowSec + SEVEN_DAYS_SEC,
          },
        });
      } else {
        const eventTimeMs = payload.timestamp
          ? Date.parse(payload.timestamp)
          : Number(record.attributes?.SentTimestamp ?? nowSec * 1000);
        if (!Number.isFinite(eventTimeMs)) throw new Error('Invalid alert timestamp');
        const expiresAt = Math.floor(eventTimeMs / 1000) + DANGER_ALERT_TTL_SECONDS;
        if (expiresAt <= nowSec) continue;
        const alertTimestamp = new Date(eventTimeMs).toISOString();
        const alertKey = `${alertTimestamp}#${h3}`;
        alertEntries.push({
          messageId: record.messageId,
          dedupeKey: `ACTIVE#${alertKey}`,
          item: {
            ...payload,
            status: 'ACTIVE',
            alertKey,
            timestamp: alertTimestamp,
            h3,
            type: 'high_danger_alert',
            expiresAt,
          },
        });
      }
    } catch (error) {
      console.error('Invalid SQS event', {
        messageId: record.messageId,
        error: error.message,
      });
      failures.add(record.messageId);
    }
  }

  const [telemetryFailures, alertFailures] = await Promise.all([
    telemetryEntries.length
      ? batchWriteWithRetry(TELEMETRY_TABLE, telemetryEntries)
      : new Set(),
    alertEntries.length
      ? batchWriteWithRetry(ALERTS_TABLE, alertEntries)
      : new Set(),
  ]);

  for (const id of telemetryFailures) failures.add(id);
  for (const id of alertFailures) failures.add(id);

  return {
    batchItemFailures: [...failures].map((itemIdentifier) => ({
      itemIdentifier,
    })),
  };
}
