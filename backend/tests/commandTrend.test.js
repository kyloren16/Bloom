import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

process.env.NODE_ENV = 'test';
process.env.DYNAMODB_TABLE_PREFIX = 'bloom';

test('corridor trend queries the selected highway and returns only recorded hourly buckets', async (t) => {
  const send = t.mock.method(DynamoDBDocumentClient.prototype, 'send', async ({ input }) => {
    assert.equal(input.TableName, 'bloom-telemetry-history');
    assert.equal(input.ExpressionAttributeValues[':cid'], 'NH-52');
    return { Items: [
      { timestamp: '2026-12-19T03:01:00.000Z', dangerScore: 30, effectiveVisibilityM: 1000, pm2_5: 45 },
      { timestamp: '2026-12-19T03:20:00.000Z', effectiveVisibilityM: 600, pm2_5: 80 },
      { timestamp: '2026-12-19T11:45:00.000Z', dangerScore: 70 },
    ] };
  });
  const { app } = await import('../server.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/command/trend?corridorId=NH-52`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', trend: [
    { timestamp: '2026-12-19T03:00:00.000Z', count: 2, meanDangerScore: 30, minVisibilityM: 600, peakPm25: 80 },
    { timestamp: '2026-12-19T11:00:00.000Z', count: 1, meanDangerScore: 70, minVisibilityM: null, peakPm25: null },
  ] });
  assert.equal(send.mock.callCount(), 1);
});
