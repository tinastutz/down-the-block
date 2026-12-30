// US Census Bureau geocoder: free, no key. https://geocoding.geo.census.gov/geocoder/
const CENSUS = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";
const CONTRA_COSTA_FIPS = "06013";

// Rough box around Contra Costa County, to reject matches elsewhere.
const BOX = { minLat: 37.70, maxLat: 38.11, minLon: -122.45, maxLon: -121.53 };

export interface GeoResult {
  lat: number;
  lon: number;
  matched: string;
}

/** Rough check, used only when the geocoder doesn't say which county a match is in. */
export function inCounty(lat: number, lon: number): boolean {
  if (!(lat >= BOX.minLat && lat <= BOX.maxLat && lon >= BOX.minLon && lon <= BOX.maxLon)) return false;
  // Exclude San Francisco, Oakland and Berkeley, which sit inside the box's southwest corner.
  if (lat < 37.895 && lon < -122.22) return false;
  return true;
}

export function countyOk(geoid: string | undefined, lat: number, lon: number): boolean {
  return geoid ? geoid === CONTRA_COSTA_FIPS : inCounty(lat, lon);
}

/** Add city and state when the text left them out, using the jurisdiction as the city. */
export function normalizeAddress(address: string, fallbackCity?: string): string {
  let a = address.replace(/\s+/g, " ").trim().replace(/[.;]$/, "");
  const hasState = /\b(CA|California)\b/i.test(a);
  const hasCityish = /,\s*[A-Za-z .]+(,|$)/.test(a);
  if (!hasCityish && fallbackCity) a += `, ${fallbackCity}`;
  if (!hasState) a += ", CA";
  return a;
}

export async function geocode(address: string, fallbackCity?: string): Promise<GeoResult | null> {
  const q = normalizeAddress(address, fallbackCity);
  const url = `${CENSUS}?address=${encodeURIComponent(q)}&benchmark=Public_AR_Current&vintage=Current_Current&layers=Counties&format=json`;
  const res = await fetch(url, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" } });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    result?: {
      addressMatches?: {
        matchedAddress: string;
        coordinates: { x: number; y: number };
        geographies?: { Counties?: { GEOID: string }[] };
      }[];
    };
  };
  const m = data.result?.addressMatches?.[0];
  if (!m) return null;
  const lat = m.coordinates.y, lon = m.coordinates.x;
  if (!countyOk(m.geographies?.Counties?.[0]?.GEOID, lat, lon)) return null;
  return { lat, lon, matched: m.matchedAddress };
}
