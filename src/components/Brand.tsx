import { Store } from 'lucide-react';
import { useConfig } from '../store/ConfigContext';

/** The shop's own logo and name. Use it wherever "SellPilot" appeared. */
export function Brand({ light = false }: { light?: boolean }) {
  const { shopName, logo } = useConfig();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-50 text-brand-600">
        {logo ? <img src={logo} alt="" className="h-full w-full object-contain" /> : <Store size={18} />}
      </span>
      <span className={`max-w-[240px] truncate text-lg font-extrabold ${light ? 'text-white' : 'text-ink'}`}>{shopName}</span>
    </span>
  );
}
