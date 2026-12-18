import assert from 'node:assert/strict';
import test from 'node:test';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

process.env.DYNAMODB_TABLE_PREFIX = 'bloom-test';
const { getActiveDangerAlerts } = await import('../services/dynamodb.js');
const { handler } = await import('../lambda/indexer.js');

test('active alerts exclude expired rows and paginate across empty filtered pages', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const cursor = { status: 'ACTIVE', alertKey: 'expired' };
  const active = { status: 'ACTIVE', alertKey: 'active', expiresAt: Math.floor(now / 1000) + 60 };
  const send = t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    assert.equal(input.FilterExpression, 'expiresAt > :now');
    assert.equal(input.ExpressionAttributeValues[':now'], Math.floor(now / 1000));
    assert.equal(input.KeyConditionExpression, '#st = :active AND alertKey >= :oldest');
    assert.equal(input.ExpressionAttributeValues[':oldest'], new Date((Math.floor(now / 1000) - 7199) * 1000).toISOString());
    assert.equal(input.ScanIndexForward, false);
    if (!input.ExclusiveStartKey) return { Items: [], LastEvaluatedKey: cursor };
    assert.deepEqual(input.ExclusiveStartKey, cursor);
    return { Items: [active] };
  });
  assert.deepEqual(await getActiveDangerAlerts(1), [active]);
  assert.equal(send.mock.callCount(), 2);
});

test('the indexer anchors alert expiry to event time and drops already-expired events', async (t) => {
  const now = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => now);
  const record = (messageId, ageMinutes) => ({
    messageId,
    body: JSON.stringify({ type: 'high_danger_alert', event: {
      lat: 28.6, lng: 77.2, h3: 'cell', timestamp: new Date(now - ageMinutes * 60_000).toISOString(),
    } }),
  });
  const send = t.mock.method(DynamoDBDocumentClient.prototype, 'send', async () => ({}));
  assert.deepEqual(await handler({ Records: [record('active', 20), record('expired', 120)] }), {
    batchItemFailures: [],
  });
  assert.equal(send.mock.callCount(), 1);
  const rows = send.mock.calls[0].arguments[0].input.RequestItems['bloom-test-danger-alerts'];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].PutRequest.Item.expiresAt, now / 1000 + 100 * 60);
});
