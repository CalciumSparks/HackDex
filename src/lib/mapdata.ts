import { geoNaturalEarth1, geoPath, geoGraticule10 } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import type { Topology } from "topojson-specification";
import world110m from "world-atlas/countries-110m.json";
import type { EventView } from "./types";

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 520;

export interface MapGeometry {
  width: number;
  height: number;
  /** SVG path for every country (fill + hairline stroke). */
  countries: { id: string; name: string; d: string }[];
  /** Shared interior borders as one path (cheaper than stroking every country). */
  borders: string;
  graticule: string;
  landOutline: string;
}

export interface CityPoint {
  key: string;
  city: string;
  cityEn: string | null;
  country: string | null;
  countryCode: string | null;
  x: number;
  y: number;
  count: number;
  /** number of events open for registration right now */
  openCount: number;
  events: EventView[];
}

let cachedGeometry: MapGeometry | null = null;

export function getMapGeometry(): MapGeometry {
  if (cachedGeometry) return cachedGeometry;
  const topo = world110m as unknown as Topology;
  const countriesObj = topo.objects.countries;
  const fc = feature(topo, countriesObj) as unknown as FeatureCollection<Geometry>;
  const projection = geoNaturalEarth1().fitExtent(
    [
      [8, 8],
      [MAP_WIDTH - 8, MAP_HEIGHT - 8],
    ],
    { type: "Sphere" },
  );
  const path = geoPath(projection);
  const countries = fc.features.map((f) => ({
    id: String(f.id ?? ""),
    name: String((f.properties as { name?: string } | null)?.name ?? ""),
    d: path(f as unknown as Feature<Polygon | MultiPolygon>) ?? "",
  }));
  // topojson-client's bundled types disagree with @types/geojson v7 on GeoJsonProperties nullability; the runtime shape is a MultiLineString.
  const meshFn = mesh as unknown as (topology: unknown, object: unknown, filter: (a: unknown, b: unknown) => boolean) => import("geojson").MultiLineString;
  const borderMesh = meshFn(topo, countriesObj, (a, b) => a !== b);
  const landMesh = meshFn(topo, countriesObj, (a, b) => a === b);
  cachedGeometry = {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    countries,
    borders: path(borderMesh) ?? "",
    graticule: path(geoGraticule10()) ?? "",
    landOutline: path(landMesh) ?? "",
  };
  return cachedGeometry;
}

type Feature<T extends Geometry> = import("geojson").Feature<T>;

/**
 * Aggregate events into city points and project them onto the map canvas.
 * Events with coordinates but no recognised city are grouped by country centroid (country code).
 */
export function buildCityPoints(events: EventView[]): CityPoint[] {
  const projection = geoNaturalEarth1().fitExtent(
    [
      [8, 8],
      [MAP_WIDTH - 8, MAP_HEIGHT - 8],
    ],
    { type: "Sphere" },
  );
  const groups = new Map<string, { ev: EventView[]; lat: number; lng: number }>();
  for (const e of events) {
    if (e.mode === "online") continue;
    if (e.lat === null || e.lng === null) continue;
    // Clamp coordinates into valid ranges (poor geo sources can produce out-of-range values).
    if (Math.abs(e.lat) > 85 || Math.abs(e.lng) > 180) continue;
    const key = e.city ? `${e.city}|${e.lat.toFixed(1)}|${e.lng.toFixed(1)}` : `${e.country_code ?? "?"}|${e.lat.toFixed(0)}|${e.lng.toFixed(0)}`;
    const g = groups.get(key);
    if (g) g.ev.push(e);
    else groups.set(key, { ev: [e], lat: e.lat, lng: e.lng });
  }
  const points: CityPoint[] = [];
  for (const [key, g] of groups) {
    // Use the mean coordinate so multiple venues in one city collapse to a single dot.
    const lat = g.ev.reduce((a, e) => a + (e.lat ?? 0), 0) / g.ev.length;
    const lng = g.ev.reduce((a, e) => a + (e.lng ?? 0), 0) / g.ev.length;
    const p = projection([lng, lat]);
    if (!p) continue;
    const first = g.ev.find((e) => e.city) ?? g.ev[0];
    points.push({
      key,
      city: first.city ?? first.country ?? "未知",
      cityEn: first.city_en,
      country: first.country,
      countryCode: first.country_code,
      x: Math.round(p[0] * 10) / 10,
      y: Math.round(p[1] * 10) / 10,
      count: g.ev.length,
      openCount: g.ev.filter((e) => e.status === "open" || e.status === "closing_soon" || e.status === "upcoming").length,
      events: g.ev.sort((a, b) => (b.quality_score ?? 0) - (a.quality_score ?? 0)),
    });
  }
  return points.sort((a, b) => b.count - a.count);
}

export { geoGraticule10 };
