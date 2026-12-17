export const config = {
  port: Number(process.env.PORT || 3000),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:3000').split(',').map(x => x.trim()).filter(Boolean),
  googleKey: process.env.GOOGLE_SERVER_API_KEY || '', waqiToken: process.env.WAQI_API_TOKEN || '',
  redisUrl: process.env.REDIS_URL || '', kafkaBrokers: (process.env.KAFKA_BROKERS || '').split(',').filter(Boolean),
  opensearchNode: process.env.OPENSEARCH_NODE || '', opensearchUsername: process.env.OPENSEARCH_USERNAME || '',
  opensearchPassword: process.env.OPENSEARCH_PASSWORD || '', prewarmSecret: process.env.PREWARM_SECRET || '',
  enableKafkaConsumer: process.env.ENABLE_KAFKA_CONSUMER === 'true', h3Resolution: 7,
  ttl: { roads: 2592000, atmosphere: 900, sensors: 900, route: 86400, corridors: 1200 }
};
export const corridors = [
  { id:'yamuna', name:'Delhi to Agra', highway:'Yamuna Expressway', origin:{lat:28.6139,lng:77.2090}, destination:{lat:27.1767,lng:78.0081} },
  { id:'nh44', name:'Chandigarh to Delhi', highway:'NH-44', origin:{lat:30.7333,lng:76.7794}, destination:{lat:28.6139,lng:77.2090} },
  { id:'nh48', name:'Gurugram to Jaipur', highway:'NH-48', origin:{lat:28.4595,lng:77.0266}, destination:{lat:26.9124,lng:75.7873} },
  { id:'agra-lucknow', name:'Agra to Lucknow', highway:'Agra–Lucknow Expressway', origin:{lat:27.1767,lng:78.0081}, destination:{lat:26.8467,lng:80.9462} }
];
