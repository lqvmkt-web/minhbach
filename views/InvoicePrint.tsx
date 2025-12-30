import React from 'react';

type InvoicePrintProps = {
  invoice: any;
  onClose: () => void;
  onConfirm?: () => Promise<void> | void;
};

export const InvoicePrint: React.FC<InvoicePrintProps> = ({ invoice, onClose, onConfirm }) => {
  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');

  // Aggregate items by name
  const itemMap: Record<string, { name: string; price: number; qty: number; total: number }> = {};

  (invoice?.orders || []).forEach((o: any) => {
    (o?.items || []).forEach((i: any) => {
      const key = String(i?.name || '');
      if (!key) return;
      if (!itemMap[key]) itemMap[key] = { name: key, price: Number(i?.price || 0), qty: 0, total: 0 };
      const q = Number(i?.quantity || 1);
      itemMap[key].qty += q;
      itemMap[key].total += q * Number(i?.price || 0);
    });
  });

  const createdAt = invoice?.createdAt ? new Date(invoice.createdAt) : new Date();
  const tableName = invoice?.tableName || '';
  const playerName = invoice?.playerName || '';

  const handlePrintAndConfirm = async () => {
    // Print first (as requested), then confirm (update DB), then close.
    window.print();
    if (onConfirm) await onConfirm();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #printArea, #printArea * { visibility: visible !important; }
          #printArea { position: fixed; left: 0; top: 0; width: 100%; padding: 16px; }
          #printActions { display: none !important; }
        }
      `}</style>

      <div className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        <div id="printArea" className="p-5 text-slate-900">
          <div className="text-center">
            <div className="text-lg font-black">HÓA ĐƠN</div>
            <div className="text-xs text-slate-500 font-semibold mt-1">
              {createdAt.toLocaleString('vi-VN')}
            </div>
          </div>

          <div className="mt-4 space-y-1 text-sm">
            {tableName && (
              <div className="flex justify-between">
                <span className="text-slate-600">Bàn</span>
                <span className="font-black">{tableName}</span>
              </div>
            )}
            {playerName && (
              <div className="flex justify-between">
                <span className="text-slate-600">Người chơi</span>
                <span className="font-black">{playerName}</span>
              </div>
            )}
          </div>

          <div className="my-4 border-t border-dashed border-slate-300" />

          <div className="space-y-2 text-sm">
            {Object.values(itemMap).length === 0 ? (
              <div className="text-slate-500">Không có món.</div>
            ) : (
              Object.values(itemMap).map((i, idx) => (
                <div key={idx} className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{i.name}</div>
                    <div className="text-xs text-slate-500">
                      {i.qty} x {fmt(i.price)}đ
                    </div>
                  </div>
                  <div className="font-black">{fmt(i.total)}đ</div>
                </div>
              ))
            )}
          </div>

          <div className="my-4 border-t border-dashed border-slate-300" />

          <div className="flex justify-between items-center">
            <div className="font-black text-slate-700">Tổng</div>
            <div className="font-black text-xl">{fmt(invoice?.totalAmount || 0)}đ</div>
          </div>
        </div>

        <div id="printActions" className="p-4 border-t bg-white flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border font-black hover:bg-slate-50 active:scale-95 transition"
          >
            Đóng
          </button>

          <button
            onClick={handlePrintAndConfirm}
            className="px-5 py-2 rounded-lg bg-blue-600 text-white font-black shadow hover:bg-blue-700 active:scale-95 transition"
          >
            {onConfirm ? 'In & xác nhận' : 'In'}
          </button>
        </div>
      </div>
    </div>
  );
};
