import React, { useEffect, useState } from 'react';
import type { CityId, Lang } from '../types/transit';
import { CITY_BY_ID, CITY_LIST, getCityName } from '../lib/cities';
import { COPY } from '../lib/i18n';
import { CheckIcon, ChevronDownIcon, CloseIcon, GpsIcon } from './Icons';

interface CitySwitcherProps {
  cityId: CityId;
  autoCityGps: boolean;
  locatingGps: boolean;
  lang: Lang;
  onSelectCity: (cityId: CityId) => void;
  onToggleAutoGps: (enabled: boolean) => void;
  onDetectCityByGps: () => void;
}

export const CitySwitcher: React.FC<CitySwitcherProps> = ({
  cityId,
  autoCityGps,
  locatingGps,
  lang,
  onSelectCity,
  onToggleAutoGps,
  onDetectCityByGps,
}) => {
  const [open, setOpen] = useState(false);
  const c = COPY[lang];
  const activeCity = CITY_BY_ID[cityId] || CITY_BY_ID.hk;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        data-city-switcher="true"
        data-active-city={cityId}
        aria-expanded={open}
        aria-label={c.selectCity}
        onClick={() => setOpen(true)}
        className="gq-chip gq-chip--outlined"
        style={{
          height: 32,
          padding: '0 9px',
          fontSize: 12.5,
          gap: 5,
          color: 'var(--gq-ink)',
          maxWidth: 148,
        }}
      >
        <span
          className={autoCityGps ? 'gq-dot-live' : undefined}
          aria-hidden="true"
          style={
            autoCityGps
              ? undefined
              : {
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: 'var(--gq-secondary)',
                  display: 'inline-block',
                  flexShrink: 0,
                }
          }
        />
        <span
          style={{
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {getCityName(cityId, lang)}
        </span>
        <ChevronDownIcon size={12} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={c.selectCity}
          data-city-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2200,
            background: 'rgba(10, 10, 10, 0.56)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: 'calc(18px + env(safe-area-inset-top, 0px)) 16px 24px 16px',
          }}
        >
          <div
            className="gq-module gq-blur-fade"
            style={{
              width: 'min(440px, 100%)',
              maxHeight: 'calc(100dvh - 48px)',
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid var(--gq-outline)',
              padding: 18,
              gap: 12,
              overflow: 'hidden',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--gq-ink)' }}>{c.selectCity}</div>
                <div className="gq-mono" style={{ fontSize: 11.5, color: 'var(--gq-secondary)', marginTop: 2 }}>
                  {activeCity.code} · {getCityName(cityId, lang)}
                </div>
              </div>
              <button
                type="button"
                aria-label={c.close}
                onClick={() => setOpen(false)}
                className="gq-chip gq-chip--outlined"
                style={{ width: 32, height: 32, padding: 0, justifyContent: 'center' }}
              >
                <CloseIcon size={14} />
              </button>
            </div>

            {/* Auto GPS Switch + Detect Now */}
            <div
              style={{
                borderTop: '1px solid var(--gq-hairline)',
                borderBottom: '1px solid var(--gq-hairline)',
                padding: '10px 0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--gq-ink)' }}>{c.autoGpsCity}</div>
                <div style={{ fontSize: 12, color: 'var(--gq-secondary)', marginTop: 2, lineHeight: 1.35 }}>
                  {c.autoGpsDesc}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  data-auto-gps-toggle="true"
                  aria-pressed={autoCityGps}
                  onClick={() => {
                    const next = !autoCityGps;
                    onToggleAutoGps(next);
                    if (next) onDetectCityByGps();
                  }}
                  className={autoCityGps ? 'gq-chip gq-chip--selected' : 'gq-chip gq-chip--outlined'}
                  style={{ height: 30, padding: '0 10px', fontSize: 12, gap: 4 }}
                >
                  {autoCityGps && <CheckIcon size={10} />}
                  <span>{autoCityGps ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  data-detect-city-gps="true"
                  disabled={locatingGps}
                  onClick={() => {
                    onDetectCityByGps();
                    setOpen(false);
                  }}
                  className="gq-chip gq-chip--outlined"
                  style={{ height: 30, padding: '0 10px', fontSize: 12, gap: 4 }}
                >
                  <GpsIcon size={13} />
                  <span>{locatingGps ? c.gpsLocating : c.detectNow}</span>
                </button>
              </div>
            </div>

            {/* Manual City List */}
            <div className="no-scrollbar" style={{ overflowY: 'auto', minHeight: 0 }}>
              {CITY_LIST.map((city, idx) => {
                const isSel = city.id === cityId;
                const isLast = idx === CITY_LIST.length - 1;
                return (
                  <button
                    key={city.id}
                    type="button"
                    data-city-option={city.id}
                    aria-pressed={isSel}
                    onClick={() => {
                      onSelectCity(city.id);
                      setOpen(false);
                    }}
                    className="gq-interactive"
                    style={{
                      width: '100%',
                      border: 'none',
                      borderBottom: isLast ? 'none' : '1px solid var(--gq-hairline)',
                      background: isSel ? 'var(--gq-chip)' : 'transparent',
                      padding: '11px 8px',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      color: 'var(--gq-ink)',
                      borderRadius: isSel ? 'var(--gq-radius)' : 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span
                        className="gq-mono"
                        style={{
                          minWidth: 42,
                          height: 24,
                          padding: '0 6px',
                          borderRadius: 'var(--gq-radius)',
                          border: `1px solid ${isSel ? 'var(--gq-ink)' : 'var(--gq-outline)'}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 11.5,
                          fontWeight: 500,
                          color: 'var(--gq-ink)',
                          flexShrink: 0,
                        }}
                      >
                        {city.code}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: isSel ? 500 : 400, color: 'var(--gq-ink)' }}>
                          {lang === 'tc' ? city.name_tc : city.name_en}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--gq-secondary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {lang === 'tc' ? city.modesLabel_tc : city.modesLabel_en}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <span className="gq-dot-live" aria-hidden="true" />
                      {isSel && <CheckIcon size={14} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
