import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  DescribeTableCommand,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import { gridDisk, latLngToCell } from 'h3-js';
import { config } from '../config.js';
import { DANGER_ALERT_TTL_SECONDS } from '../dangerAlerts.js';
import { distanceKm } from '../geo.js';

const prefix = config.dynamodbTablePrefix;
const rawClient = prefix ? new DynamoDBClient({ region: config.awsRegion }) : null;
const docClient = rawClient
  ? DynamoDBDocumentClient.from(rawClient, {
      marshallOptions: { removeUndefinedValues: true },
    })
  : null;

export const tables = prefix
  ? {
      blackspots: `${prefix}-blackspots`,
      telemetryHistory: `${prefix}-telemetry-history`,
      dangerAlerts: `${prefix}-danger-alerts`,
    }
  : null;

const defaultBlackspotsPath = fileURLToPath(
  new URL('../../src/data/morth_blackspots.json', import.meta.url)
);

let cachedLocalBlackspots = null;

/** Parse a GeoJSON FeatureCollection of MoRTH blackspots and stamp H3 Res-5 cells. */
export async function readBlackspots(
  filePath = defaultBlackspotsPath,
  accuracy = filePath === defaultBlackspotsPath
    ? 'approximate_centroid'
    : 'source_coordinate'
) {
  const collection = JSON.parse(await readFile(filePath, 'utf8'));
  if (
    collection.type !== 'FeatureCollection' ||
    !Array.isArray(collection.features)
  ) {
    throw new Error('Expected a GeoJSON FeatureCollection');
  }
  return collection.features.map((feature) => {
    const [lng, lat] = feature.geometry?.coordinates || [];
    const id = feature.properties?.id;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !id) {
      throw new Error('Blackspot requires id and point coordinates');
    }
    const blackspotId = String(id);
    const h3_r5 = latLngToCell(lat, lng, 5);
    return {
      ...feature.properties,
      id: blackspotId,
      blackspotId,
      h3_r5,
      lat,
      lng,
      locationAccuracy: accuracy,
    };
  });
}

export async function localBlackspots() {
  if (!cachedLocalBlackspots) {
    cachedLocalBlackspots = await readBlackspots(
      defaultBlackspotsPath,
      'approximate_centroid'
    );
  }
  return cachedLocalBlackspots;
}

/** Check connectivity to the primary DynamoDB table without mutating state. */
export async function ddbStatus() {
  if (!rawClient || !tables) return 'disabled';
  try {
    const res = await rawClient.send(
      new DescribeTableCommand({ TableName: tables.blackspots })
    );
    return res.Table?.TableStatus === 'ACTIVE' ? 'ok' : 'degraded';
  } catch {
    return 'offline';
  }
}

/** Count seeded MoRTH blackspots in `${prefix}-blackspots` up to the readiness threshold. */
export async function blackspotCount() {
  if (!docClient || !tables) return null;
  try {
    let count = 0;
    let exclusiveStartKey;
    do {
      const res = await docClient.send(
        new ScanCommand({
          TableName: tables.blackspots,
          Select: 'COUNT',
          ExclusiveStartKey: exclusiveStartKey,
        })
      );
      count += res.Count || 0;
      exclusiveStartKey = res.LastEvaluatedKey;
    } while (exclusiveStartKey && count < config.blackspotMinCount);
    return count;
  } catch {
    return null;
  }
}

async function queryBlackspotsByCell(h3Cell) {
  const items = [];
  let exclusiveStartKey;
  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: tables.blackspots,
        KeyConditionExpression: 'h3_r5 = :h3',
        ExpressionAttributeValues: { ':h3': h3Cell },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    if (res.Items?.length) items.push(...res.Items);
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return items;
}

function filterAndSortBlackspots(candidates, waypoints, radiusKm) {
  const bestById = new Map();
  for (const spot of candidates) {
    const minDist = Math.min(...waypoints.map((p) => distanceKm(p, spot)));
    if (minDist > radiusKm) continue;
    const key = String(spot.blackspotId || spot.id);
    const existing = bestById.get(key);
    if (!existing || minDist < existing.distanceKm) {
      bestById.set(key, {
        ...spot,
        id: String(spot.id || spot.blackspotId),
        blackspotId: key,
        distanceKm: minDist,
      });
    }
  }
  return [...bestById.values()].sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Query `${prefix}-blackspots` using H3 Res-5 cells + 1-ring gridDisk expansion,
 * then filter by exact Haversine distance <= radiusKm. Falls back to local MoRTH JSON
 * whenever DYNAMODB_TABLE_PREFIX is unset or DynamoDB is unreachable locally.
 */
export async function queryBlackspotsNearWaypoints(waypoints, radiusKm = 10) {
  if (!Array.isArray(waypoints) || !waypoints.length) return [];

  if (docClient && tables) {
    try {
      const baseCells = new Set(
        waypoints.map((p) => latLngToCell(p.lat, p.lng, 5))
      );
      const searchCells = new Set();
      for (const base of baseCells) {
        for (const neighbor of gridDisk(base, 1)) {
          searchCells.add(neighbor);
        }
      }
      const pages = await Promise.all(
        [...searchCells].map((cell) => queryBlackspotsByCell(cell))
      );
      return filterAndSortBlackspots(pages.flat(), waypoints, radiusKm);
    } catch (error) {
      console.warn('DynamoDB blackspot query unavailable:', error.message);
    }
  }

  const local = await localBlackspots();
  return filterAndSortBlackspots(local, waypoints, radiusKm);
}

/** Query `${prefix}-telemetry-history` for a corridor within the last `hours` hours. */
export async function getCorridorHistory(corridorId, hours = 24) {
  if (!docClient || !tables) return [];
  const cutoffIso = new Date(Date.now() - hours * 3600_000).toISOString();
  const items = [];
  let exclusiveStartKey;
  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: tables.telemetryHistory,
        KeyConditionExpression: 'corridorId = :cid AND #ts >= :cutoff',
        ExpressionAttributeNames: { '#ts': 'timestamp' },
        ExpressionAttributeValues: {
          ':cid': corridorId,
          ':cutoff': cutoffIso,
        },
        ScanIndexForward: true,
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    if (res.Items?.length) items.push(...res.Items);
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return items;
}

/** Query `${prefix}-danger-alerts` for active alerts ordered newest-first. */
export async function getActiveDangerAlerts(limit = 30) {
  if (!docClient || !tables) return [];
  const now = Math.floor(Date.now() / 1000);
  const oldestTimestamp = new Date((now - DANGER_ALERT_TTL_SECONDS + 1) * 1000).toISOString();
  const alerts = [];
  let exclusiveStartKey;
  do {
    const res = await docClient.send(
      new QueryCommand({
        TableName: tables.dangerAlerts,
        KeyConditionExpression: '#st = :active AND alertKey >= :oldest',
        FilterExpression: 'expiresAt > :now',
        ExpressionAttributeNames: { '#st': 'status' },
        ExpressionAttributeValues: { ':active': 'ACTIVE', ':oldest': oldestTimestamp, ':now': now },
        ScanIndexForward: false,
        Limit: limit - alerts.length,
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    alerts.push(...(res.Items || []));
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey && alerts.length < limit);
  return alerts;
}

/** Seed MoRTH blackspots into `${prefix}-blackspots` in DynamoDB BatchWrite chunks of 25. */
export async function seedBlackspots(filePath = defaultBlackspotsPath) {
  if (!docClient || !tables) {
    throw new Error('DYNAMODB_TABLE_PREFIX is required to seed blackspots');
  }
  const spots = await readBlackspots(filePath);
  const tableName = tables.blackspots;

  for (let i = 0; i < spots.length; i += 25) {
    let requestItems = {
      [tableName]: spots
        .slice(i, i + 25)
        .map((item) => ({ PutRequest: { Item: item } })),
    };

    for (let attempt = 0; attempt < 4; attempt++) {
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
      throw new Error(
        `DynamoDB BatchWrite failed with ${requestItems[tableName].length} unprocessed blackspots`
      );
    }
  }

  return spots.length;
}
