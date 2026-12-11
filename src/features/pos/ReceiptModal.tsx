import { Printer } from 'lucide-react';
import type { LastReceipt } from '../../lib/db';
import ReceiptView from './ReceiptView';

interface ReceiptModalProps {
  receipt: LastReceipt | null;
  onClose: () => void;
}

export default function ReceiptModal({ receipt, onClose }: ReceiptModalProps) {
  if (!receipt) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell">
        <ReceiptView receipt={receipt} />
        <div className="mt-4 flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            New sale
          </button>
          <button
            onClick={() => window.print()}
            className="flex h-11 flex-[2] items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-bold text-white transition hover:brightness-125"
          >
            <Printer size={15} /> Print 80mm
          </button>
        </div>
      </div>
    </div>
  );
}
