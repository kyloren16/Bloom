import { Router } from 'express';
import { config } from '../config.js';
import { fetchJson } from '../geo.js';

export const router = Router();

/** GET /api/places?q=... -> verified map provider place predictions. */
router.get('/', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3 || q.length > 150) {
    return res.status(400).json({ error: 'q must be 3–150 characters' });
  }

  if (config.googleKey) {
    try {
      const j = await fetchJson(
        'https://places.googleapis.com/v1/places:searchText',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': config.googleKey,
            'X-Goog-FieldMask':
              'places.displayName,places.formattedAddress,places.location',
          },
          body: JSON.stringify({
            textQuery: q,
            maxResultCount: 8,
            locationBias: {
              rectangle: {
                low: { latitude: 24, longitude: 73 },
                high: { latitude: 32, longitude: 82 },
              },
            },
          }),
        }
      );
      return res.json({
        source: 'google',
        places: (j.places || []).map((p) => ({
          label: p.displayName?.text || p.formattedAddress,
          sublabel: p.formattedAddress,
          lat: p.location.latitude,
          lng: p.location.longitude,
        })),
      });
    } catch (e) {
      console.warn('Google Places unavailable:', e.message);
    }
  }

  const j = await fetchJson(
    `https://nominatim.openstreetmap.org/search?format=json&limit=8&countrycodes=in&q=${encodeURIComponent(q)}`,
    {
      headers: { 'User-Agent': 'Bloom-Highway-Telemetry/1.0 (geocoding)' },
      timeout: 8000,
    }
  );
  res.json({
    source: 'nominatim',
    places: j.map((p) => ({
      label: p.display_name,
      sublabel: p.type,
      lat: Number(p.lat),
      lng: Number(p.lon),
    })),
  });
});
