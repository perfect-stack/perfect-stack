export interface GpxConversionResult {
  geometry?: any;
  error?: string;
  warnings: string[];
  originalVertexCount?: number;
  finalVertexCount?: number;
  simplified?: boolean;
}

export interface GeoJsonExtractionResult {
  geometry?: any;
  error?: string;
  warnings: string[];
  originalVertexCount?: number;
  finalVertexCount?: number;
  simplified?: boolean;
}

export const DOUGLAS_PEUCKER_VERTEX_THRESHOLD = 250;
export const DOUGLAS_PEUCKER_TOLERANCE_METERS = 2;

const METERS_PER_DEGREE_LAT = 111320;

export function isGpxText(text: string | null | undefined): boolean {
  if (!text || typeof text !== 'string') {
    return false;
  }
  const trimmed = text.trim();
  if (!trimmed.startsWith('<')) {
    return false;
  }
  return /<(?:\w+:)?gpx(?=[\s>])/i.test(trimmed);
}

function to2DPoint(coord: any): [number, number] | null {
  if (!Array.isArray(coord) || coord.length < 2) {
    return null;
  }
  const lng = Number(coord[0]);
  const lat = Number(coord[1]);
  if (
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    return null;
  }
  return [Number(lng.toFixed(7)), Number(lat.toFixed(7))];
}

function stripCoordsTo2D(coords: any): any {
  if (!Array.isArray(coords)) {
    return coords;
  }
  if (coords.length > 0 && typeof coords[0] === 'number') {
    const pt = to2DPoint(coords);
    return pt ?? coords.slice(0, 2);
  }
  return coords.map(stripCoordsTo2D);
}

export function stripGeometryTo2D(geom: any): any {
  if (!geom || typeof geom !== 'object') {
    return geom;
  }
  if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    return {
      ...geom,
      geometries: geom.geometries.map(stripGeometryTo2D),
    };
  }
  if ('coordinates' in geom) {
    return {
      ...geom,
      coordinates: stripCoordsTo2D(geom.coordinates),
    };
  }
  return geom;
}

function perpendicularDistanceMeters(
  pt: [number, number],
  lineStart: [number, number],
  lineEnd: [number, number],
  lngScale: number,
  latScale: number,
): number {
  const px = (pt[0] - lineStart[0]) * lngScale;
  const py = (pt[1] - lineStart[1]) * latScale;
  const dx = (lineEnd[0] - lineStart[0]) * lngScale;
  const dy = (lineEnd[1] - lineStart[1]) * latScale;

  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(px, py);
  }

  const areaTwice = Math.abs(dy * px - dx * py);
  return areaTwice / Math.sqrt(lenSq);
}

/**
 * Iterative Douglas-Peucker polyline simplification using local meter scaling.
 */
export function simplifyLineDouglasPeucker(
  coords: [number, number][],
  toleranceMeters = DOUGLAS_PEUCKER_TOLERANCE_METERS,
): [number, number][] {
  if (!Array.isArray(coords) || coords.length <= 2 || toleranceMeters <= 0) {
    return Array.isArray(coords) ? [...coords] : [];
  }

  const n = coords.length;
  let latSum = 0;
  for (let i = 0; i < n; i++) {
    latSum += coords[i][1];
  }
  const meanLatRad = ((latSum / n) * Math.PI) / 180;
  const latScale = METERS_PER_DEGREE_LAT;
  const lngScale = METERS_PER_DEGREE_LAT * Math.max(0.01, Math.cos(meanLatRad));

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [startIdx, endIdx] = stack.pop()!;
    if (endIdx - startIdx <= 1) {
      continue;
    }

    let maxDist = -1;
    let maxIdx = -1;
    const startPt = coords[startIdx];
    const endPt = coords[endIdx];

    for (let i = startIdx + 1; i < endIdx; i++) {
      const dist = perpendicularDistanceMeters(coords[i], startPt, endPt, lngScale, latScale);
      if (dist > maxDist) {
        maxDist = dist;
        maxIdx = i;
      }
    }

    if (maxDist > toleranceMeters && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([startIdx, maxIdx]);
      stack.push([maxIdx, endIdx]);
    }
  }

  const result: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) {
      result.push(coords[i]);
    }
  }
  return result;
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const all = root.getElementsByTagName('*');
  const matches: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all.item(i);
    if (el && (el.localName || el.tagName.split(':').pop() || '').toLowerCase() === target) {
      matches.push(el);
    }
  }
  return matches;
}

function parsePointElement(el: Element): [number, number] | null {
  const latStr = el.getAttribute('lat');
  const lonStr = el.getAttribute('lon');
  if (latStr === null || lonStr === null) {
    return null;
  }
  const lat = Number(latStr);
  const lon = Number(lonStr);
  return to2DPoint([lon, lat]);
}

function deduplicateConsecutivePoints(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      out.push(pt);
    }
  }
  return out;
}

function simplifyLinesIfNeeded(lines: [number, number][][]): {
  lines: [number, number][][];
  originalVertexCount: number;
  finalVertexCount: number;
  simplified: boolean;
} {
  const originalVertexCount = lines.reduce((sum, l) => sum + l.length, 0);
  if (originalVertexCount <= DOUGLAS_PEUCKER_VERTEX_THRESHOLD) {
    return {
      lines,
      originalVertexCount,
      finalVertexCount: originalVertexCount,
      simplified: false,
    };
  }

  const simplifiedLines = lines.map((line) =>
    simplifyLineDouglasPeucker(line, DOUGLAS_PEUCKER_TOLERANCE_METERS),
  );
  const finalVertexCount = simplifiedLines.reduce((sum, l) => sum + l.length, 0);
  return {
    lines: simplifiedLines,
    originalVertexCount,
    finalVertexCount,
    simplified: finalVertexCount < originalVertexCount,
  };
}

export function parseGpxToGeoJsonGeometry(gpxText: string): GpxConversionResult {
  if (!gpxText || !gpxText.trim()) {
    return { error: 'GPX content is empty', warnings: [] };
  }

  if (typeof DOMParser === 'undefined') {
    return { error: 'XML parsing is unavailable in this environment', warnings: [] };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(gpxText.trim(), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return { error: 'Invalid GPX XML syntax', warnings: [] };
  }

  const gpxRoots = getElementsByLocalName(doc, 'gpx');
  if (gpxRoots.length === 0) {
    return { error: 'XML does not contain a <gpx> root element', warnings: [] };
  }

  const lines: [number, number][][] = [];

  // 1. Extract Tracks (<trk> -> <trkseg> -> <trkpt>)
  const trkElements = getElementsByLocalName(doc, 'trk');
  for (const trk of trkElements) {
    const segElements = getElementsByLocalName(trk, 'trkseg');
    if (segElements.length > 0) {
      for (const seg of segElements) {
        const pts = deduplicateConsecutivePoints(
          getElementsByLocalName(seg, 'trkpt')
            .map(parsePointElement)
            .filter((p): p is [number, number] => p !== null),
        );
        if (pts.length >= 2) {
          lines.push(pts);
        }
      }
    } else {
      const pts = deduplicateConsecutivePoints(
        getElementsByLocalName(trk, 'trkpt')
          .map(parsePointElement)
          .filter((p): p is [number, number] => p !== null),
      );
      if (pts.length >= 2) {
        lines.push(pts);
      }
    }
  }

  // 2. Extract Routes (<rte> -> <rtept>)
  const rteElements = getElementsByLocalName(doc, 'rte');
  for (const rte of rteElements) {
    const pts = deduplicateConsecutivePoints(
      getElementsByLocalName(rte, 'rtept')
        .map(parsePointElement)
        .filter((p): p is [number, number] => p !== null),
    );
    if (pts.length >= 2) {
      lines.push(pts);
    }
  }

  // 3. Extract Waypoints (<wpt>)
  const waypoints = getElementsByLocalName(doc, 'wpt')
    .map(parsePointElement)
    .filter((p): p is [number, number] => p !== null);

  const warnings: string[] = [];

  // Choice 1: Prefer tracks/routes when present; fall back to waypoints
  if (lines.length > 0) {
    const {
      lines: finalLines,
      originalVertexCount,
      finalVertexCount,
      simplified,
    } = simplifyLinesIfNeeded(lines);

    if (waypoints.length > 0) {
      warnings.push(
        `${waypoints.length} waypoint${waypoints.length === 1 ? '' : 's'} omitted (track preferred).`,
      );
    }

    const geometry =
      finalLines.length === 1
        ? { type: 'LineString', coordinates: finalLines[0] }
        : { type: 'MultiLineString', coordinates: finalLines };

    return {
      geometry,
      warnings,
      originalVertexCount,
      finalVertexCount,
      simplified,
    };
  }

  if (waypoints.length > 0) {
    const geometry =
      waypoints.length === 1
        ? { type: 'Point', coordinates: waypoints[0] }
        : { type: 'MultiPoint', coordinates: waypoints };
    return {
      geometry,
      warnings,
      originalVertexCount: waypoints.length,
      finalVertexCount: waypoints.length,
      simplified: false,
    };
  }

  return {
    error: 'GPX contains no valid tracks, routes, or waypoints',
    warnings: [],
  };
}

function flattenGeometries(geom: any, out: any[]): void {
  if (!geom || typeof geom !== 'object') {
    return;
  }
  if (geom.type === 'Feature') {
    flattenGeometries(geom.geometry, out);
  } else if (geom.type === 'FeatureCollection' && Array.isArray(geom.features)) {
    for (const f of geom.features) {
      flattenGeometries(f, out);
    }
  } else if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    for (const g of geom.geometries) {
      flattenGeometries(g, out);
    }
  } else if (typeof geom.type === 'string' && Array.isArray(geom.coordinates)) {
    out.push(stripGeometryTo2D(geom));
  }
}

export function extractGeometryFromGeoJson(parsed: any): GeoJsonExtractionResult {
  if (!parsed || typeof parsed !== 'object') {
    return { error: 'GeoJSON must be a JSON object', warnings: [] };
  }

  const warnings: string[] = [];

  if (parsed.type === 'Feature') {
    if (!parsed.geometry) {
      return { error: 'GeoJSON Feature has no geometry', warnings: [] };
    }
    return extractGeometryFromGeoJson(parsed.geometry);
  }

  if (parsed.type === 'FeatureCollection') {
    const collected: any[] = [];
    flattenGeometries(parsed, collected);
    if (collected.length === 0) {
      return { error: 'GeoJSON FeatureCollection contains no valid geometries', warnings: [] };
    }

    const lines: [number, number][][] = [];
    const polygons: any[] = [];
    const points: [number, number][] = [];

    for (const g of collected) {
      if (g.type === 'LineString' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
        lines.push(g.coordinates);
      } else if (g.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
        for (const l of g.coordinates) {
          if (Array.isArray(l) && l.length >= 2) {
            lines.push(l);
          }
        }
      } else if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
        polygons.push(g.coordinates);
      } else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
        for (const p of g.coordinates) {
          polygons.push(p);
        }
      } else if (g.type === 'Point' && Array.isArray(g.coordinates)) {
        const pt = to2DPoint(g.coordinates);
        if (pt) points.push(pt);
      } else if (g.type === 'MultiPoint' && Array.isArray(g.coordinates)) {
        for (const c of g.coordinates) {
          const pt = to2DPoint(c);
          if (pt) points.push(pt);
        }
      }
    }

    if (lines.length > 0) {
      const droppedCount = polygons.length + points.length;
      if (droppedCount > 0) {
        warnings.push(`${droppedCount} non-line feature(s) omitted (line geometry preferred).`);
      }
      const { lines: finalLines, originalVertexCount, finalVertexCount, simplified } =
        simplifyLinesIfNeeded(lines);
      const geometry =
        finalLines.length === 1
          ? { type: 'LineString', coordinates: finalLines[0] }
          : { type: 'MultiLineString', coordinates: finalLines };
      return { geometry, warnings, originalVertexCount, finalVertexCount, simplified };
    }

    if (polygons.length > 0) {
      if (points.length > 0) {
        warnings.push(`${points.length} point feature(s) omitted (polygon geometry preferred).`);
      }
      const geometry =
        polygons.length === 1
          ? { type: 'Polygon', coordinates: polygons[0] }
          : { type: 'MultiPolygon', coordinates: polygons };
      return { geometry, warnings };
    }

    if (points.length > 0) {
      const geometry =
        points.length === 1
          ? { type: 'Point', coordinates: points[0] }
          : { type: 'MultiPoint', coordinates: points };
      return { geometry, warnings };
    }

    return { error: 'GeoJSON FeatureCollection contains no supported geometry coordinates', warnings: [] };
  }

  const stripped = stripGeometryTo2D(parsed);
  if (stripped.type === 'LineString' && Array.isArray(stripped.coordinates)) {
    const { lines: finalLines, originalVertexCount, finalVertexCount, simplified } =
      simplifyLinesIfNeeded([stripped.coordinates]);
    return {
      geometry: { ...stripped, coordinates: finalLines[0] },
      warnings,
      originalVertexCount,
      finalVertexCount,
      simplified,
    };
  }

  if (stripped.type === 'MultiLineString' && Array.isArray(stripped.coordinates)) {
    const { lines: finalLines, originalVertexCount, finalVertexCount, simplified } =
      simplifyLinesIfNeeded(stripped.coordinates);
    return {
      geometry: { ...stripped, coordinates: finalLines },
      warnings,
      originalVertexCount,
      finalVertexCount,
      simplified,
    };
  }

  return { geometry: stripped, warnings };
}
