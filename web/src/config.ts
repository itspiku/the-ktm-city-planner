// Mirrors ../config.json (kept separate so the web app has no build-time dependency on it).
export const AREA = {
  name: "Central Kathmandu (Swoyambhu to Putalisadak)",
  bbox: { west: 85.285, south: 27.69, east: 85.325, north: 27.72 },
  center: [85.305, 27.705] as [number, number],
};

// Free basemap, no API key needed. Our own OSM layers are drawn on top.
export const BASEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

export const DATA_URL = (name: string) => `${import.meta.env.BASE_URL}data/${name}.geojson`;
export const JSON_URL = (name: string) => `${import.meta.env.BASE_URL}data/${name}.json`;
