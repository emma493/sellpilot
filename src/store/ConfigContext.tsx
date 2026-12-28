import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getJSON } from '../lib/api';
import { applyBrand } from '../lib/theme';
import type { BusinessId, Feature, UnitId } from '../../shared/business';

export type ShopConfig = {
  needsSetup: boolean; shopName: string; logo: string; brandColor: string;
  businessTypes: BusinessId[]; units: UnitId[]; features: Partial<Record<Feature, boolean>>;
};

type Value = ShopConfig & { has: (f: Feature) => boolean; reload: () => Promise<void> };
const ConfigContext = createContext<Value | null>(null);

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ShopConfig | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const c = (await getJSON('/api/public')) as ShopConfig;
      applyBrand(c.brandColor);
      document.title = c.shopName || 'Set up your business';
      setConfig(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server');
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  if (error) return <div className="grid h-screen place-items-center bg-canvas font-semibold text-red-500">{error}</div>;
  if (!config) return <div className="grid h-screen place-items-center bg-canvas text-sm text-muted">Loading…</div>;
  const has = (f: Feature) => config.features[f] === true;
  return <ConfigContext.Provider value={{ ...config, has, reload }}>{children}</ConfigContext.Provider>;
}

export function useConfig() {
  const v = useContext(ConfigContext);
  if (!v) throw new Error('useConfig must be used inside ConfigProvider');
  return v;
}
