import { useState } from 'react';
import { Check, ExternalLink, MapPin, Search } from 'lucide-react';
import type { InspectionResult, RiskLevel } from '../types';

interface MetadataTableProps {
  inspection: InspectionResult;
  isAfterView: boolean;
}

const RISK_LABEL: Record<RiskLevel, string> = {
  high: 'Sensitive',
  medium: 'Device / App',
  low: 'Detail',
};

function extractGpsCoords(inspection: InspectionResult): { lat: string; lng: string } | null {
  const lat = inspection.entries.find(
    (e) => e.key.toLowerCase() === 'latitude' || e.key === 'GPSLatitude',
  );
  const lng = inspection.entries.find(
    (e) => e.key.toLowerCase() === 'longitude' || e.key === 'GPSLongitude',
  );
  if (lat && lng) return { lat: lat.value, lng: lng.value };
  return null;
}

export function MetadataTable({ inspection, isAfterView }: MetadataTableProps) {
  const [query, setQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'high'>('all');

  const gps = extractGpsCoords(inspection);

  if (inspection.entries.length === 0) {
    return (
      <div className="clean-banner">
        <div className="clean-banner__icon">
          <Check size={15} strokeWidth={2.2} />
        </div>
        <div>
          <p className="clean-banner__title">
            {isAfterView ? 'No embedded metadata remaining' : 'No tracking metadata detected'}
          </p>
          <p className="clean-banner__sub">
            {isAfterView
              ? 'Re-scanned output binary: zero EXIF, GPS, XMP, IPTC, or document info tags remain.'
              : 'This file has no readable GPS, camera, software, or author tags. Check File & Media or Structure for full technical details.'}
          </p>
        </div>
      </div>
    );
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredEntries = inspection.entries.filter((entry) => {
    if (riskFilter === 'high' && entry.risk !== 'high') return false;
    if (!normalizedQuery) return true;
    return (
      entry.label.toLowerCase().includes(normalizedQuery) ||
      entry.key.toLowerCase().includes(normalizedQuery) ||
      entry.value.toLowerCase().includes(normalizedQuery)
    );
  });

  const showControls = inspection.entries.length > 4 || inspection.highRiskCount > 0;
  const numericGps =
    gps && !Number.isNaN(Number(gps.lat)) && !Number.isNaN(Number(gps.lng));

  return (
    <div className="meta-section">
      {gps && (
        <div className="location-banner">
          <div className="location-banner__left">
            <MapPin size={15} strokeWidth={1.8} className="location-banner__icon" />
            <div>
              <strong>Embedded GPS coordinates</strong>
              <span>
                {gps.lat}, {gps.lng}
              </span>
            </div>
          </div>

          {numericGps && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(gps.lat)}&mlon=${encodeURIComponent(gps.lng)}#map=15/${encodeURIComponent(gps.lat)}/${encodeURIComponent(gps.lng)}`}
              target="_blank"
              rel="noreferrer"
              className="location-banner__link"
            >
              View on map <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}

      {showControls && (
        <div className="controls-row">
          <div className="filter-group">
            <button
              type="button"
              className={`filter-btn ${riskFilter === 'all' ? 'filter-btn--active' : ''}`}
              onClick={() => setRiskFilter('all')}
            >
              All <span>{inspection.entries.length}</span>
            </button>

            {inspection.highRiskCount > 0 && (
              <button
                type="button"
                className={`filter-btn ${riskFilter === 'high' ? 'filter-btn--active' : ''}`}
                onClick={() => setRiskFilter('high')}
              >
                Sensitive <span>{inspection.highRiskCount}</span>
              </button>
            )}
          </div>

          {inspection.entries.length > 4 && (
            <label className="search-input">
              <Search size={13} strokeWidth={1.8} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter tags..."
              />
            </label>
          )}
        </div>
      )}

      {filteredEntries.length === 0 ? (
        <div className="muted-note">No tags match "{query}".</div>
      ) : (
        <div className="table-scroll">
          <table className="clean-table">
            <thead>
              <tr>
                <th className="col-prop">Property</th>
                <th className="col-val">Value</th>
                <th className="col-cat">Type</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => (
                <tr key={`${entry.key}-${entry.value}`}>
                  <td className="col-prop">
                    <div className="prop-label">{entry.label}</div>
                    <div className="prop-raw">{entry.key}</div>
                  </td>
                  <td className="col-val">{entry.value}</td>
                  <td className="col-cat">
                    <span className={`pill pill--${entry.risk}`}>
                      {RISK_LABEL[entry.risk]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}