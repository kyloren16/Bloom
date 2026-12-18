import { SQSClient, SendMessageBatchCommand, GetQueueAttributesCommand } from '@aws-sdk/client-sqs';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';

const client = config.sqsQueueUrl ? new SQSClient({ region: config.awsRegion }) : null;
const queue = [];
const inFlight = new Set();
let timer = null;
let lastError = null;
let lastSuccessAt = null;
let nextId = 0;
let lastProbeAt = 0;
let lastProbeOk = false;
let probePending = null;

export function eventsStatus() {
  if (!client) return { state: 'disabled', pending: 0 };
  return { state: lastError ? 'degraded' : 'configured', pending: queue.length + inFlight.size, lastSuccessAt };
}

export async function eventsReady() {
  if (!client) return false;
  if (Date.now() - lastProbeAt < 30_000) return lastProbeOk;
  if (!probePending) probePending = (async () => {
    try {
      await client.send(new GetQueueAttributesCommand({ QueueUrl: config.sqsQueueUrl, AttributeNames: ['QueueArn'] }));
      lastProbeOk = true;
    } catch (error) {
      lastProbeOk = false;
      lastError = error.message;
    } finally {
      lastProbeAt = Date.now();
      probePending = null;
    }
    return lastProbeOk;
  })();
  return probePending;
}

async function sendEntries(entries, attempt = 0) {
  let failed = entries;
  try {
    const response = await client.send(new SendMessageBatchCommand({
      QueueUrl: config.sqsQueueUrl,
      Entries: entries.map(({ id, body }) => ({ Id: id, MessageBody: body })),
    }));
    const failedIds = new Set((response.Failed || []).map(item => item.Id));
    failed = entries.filter(entry => failedIds.has(entry.id));
    if (!failed.length) {
      lastError = null;
      lastSuccessAt = new Date().toISOString();
      return;
    }
    lastError = `SQS rejected ${failed.length} events`;
  } catch (error) {
    lastError = error.message;
  }
  if (attempt < 2) {
    await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)));
    return sendEntries(failed, attempt + 1);
  }
  console.warn('SQS event batch failed:', lastError);
}

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!client) return;
  while (queue.length && inFlight.size < 4) {
    const entries = queue.splice(0, 10);
    const pending = sendEntries(entries).finally(() => {
      inFlight.delete(pending);
      if (queue.length) flush();
    });
    inFlight.add(pending);
  }
}

/** Fire-and-forget telemetry; SendMessageBatch keeps the request path independent of SQS latency. */
export function publish(type, event) {
  if (!client) return;
  if (queue.length >= 1000) {
    lastError = 'Local SQS buffer full';
    return;
  }
  queue.push({ id: String(++nextId), body: JSON.stringify({ eventId: randomUUID(), type, event }) });
  if (queue.length >= 10) flush();
  else if (!timer) {
    timer = setTimeout(flush, 200);
    timer.unref?.();
  }
}

export async function closeEvents() {
  flush();
  while (queue.length || inFlight.size) await Promise.allSettled([...inFlight]);
  client?.destroy();
}
