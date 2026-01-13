import React from 'react';

type InvoicePrintProps = {
  invoice: any;
  onClose: () => void;
  onConfirm?: () => Promise<void> | void;
};

const BANK_CONFIG = {
  BANK_ID: 'MBBank',
  ACCOUNT_NO: '0984444242',
  ACCOUNT_NAME: 'LUONG QUANG VINH',
  TEMPLATE: 'compact'
};

export const InvoicePrint: React.FC<InvoicePrintProps> = ({ invoice, onClose, onConfirm }) => {
  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');

  // Aggregate items by name
  const itemMap: Record<string, { name: string; price: number; qty: number; total: number; isTimeFee?: boolean }> = {};

  (invoice?.orders || []).forEach((o: any) => {
    (o?.items || []).forEach((i: any) => {
      const key = String(i?.name || '');
      if (!key) return;
      if (!itemMap[key]) {
        itemMap[key] = {
          name: key,
          price: Number(i?.price || 0),
          qty: 0,
          total: 0,
          isTimeFee: !!i.metadata?.isTimeFee
        };
      }
      const q = Number(i?.quantity || 1);
      itemMap[key].qty += q;
      itemMap[key].total += q * Number(i?.price || 0);
    });
  });

  const createdAt = invoice?.createdAt ? new Date(invoice.createdAt) : new Date();
  const tableName = invoice?.tableName || '';
  const playerName = invoice?.playerName || '';
  const totalAmount = invoice?.totalAmount || 0;

  const handlePrintAndConfirm = async () => {
    window.print();
    if (onConfirm) await onConfirm();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
      <style>{`
        @media print {
          @page { size: 80mm auto; margin: 0; }
          body { width: 80mm; margin: 0; padding: 0; -webkit-print-color-adjust: exact; }
          body * { visibility: hidden !important; }
          #printArea, #printArea * { visibility: visible !important; }
          #printArea { position: absolute; left: 0; top: 0; width: 80mm; padding: 2mm 4mm; background: white; color: black; font-family: 'Courier New', Courier, monospace; }
          #printActions { display: none !important; }
        }
      `}</style>

      <div className="bg-white w-full max-w-[350px] rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col h-[90vh]">
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <div id="printArea" className="p-4 text-slate-900 bg-white">
            {/* HEADER */}
            <div className="text-center mb-4">
              <div className="text-2xl font-black uppercase mb-1">Smido Billiards</div>
              <div className="text-xs font-bold uppercase mb-1">Club & Coffee</div>
              <div className="text-xs font-bold mb-2">SĐT: 0984.444.242</div>
              <div className="text-[10px] text-slate-500 font-mono">
                {createdAt.toLocaleString('vi-VN')}
              </div>
            </div>

            <div className="border-t-2 border-dashed border-black my-2" />

            <div className="text-center font-black uppercase text-lg mb-2">HÓA ĐƠN THANH TOÁN</div>

            {/* INFO */}
            <div className="text-xs font-bold mb-3 space-y-1">
              {tableName && <div className="flex justify-between"><span>Bàn:</span> <span>{tableName}</span></div>}
              {playerName && <div className="flex justify-between"><span>Khách:</span> <span>{playerName}</span></div>}
            </div>

            <div className="border-t border-black my-2" />

            {/* ITEMS */}
            <div className="space-y-2 text-xs font-bold font-mono">
              {Object.values(itemMap).length === 0 ? (
                <div className="text-center italic">Không có món.</div>
              ) : (
                Object.values(itemMap).map((i, idx) => (
                  <div key={idx}>
                    <div className="flex justify-between">
                      <span>{i.name}</span>
                      <span>{fmt(i.total)}</span>
                    </div>
                    {(!(i as any).isTimeFee) && <div className="text-[10px] text-slate-600 ml-2">{i.qty} x {fmt(i.price)}</div>}
                  </div>
                ))
              )}
            </div>

            <div className="border-t-2 border-dashed border-black my-3" />

            {/* TOTAL */}
            <div className="flex justify-between items-end mb-4">
              <span className="font-black uppercase text-sm">Tổng tiền:</span>
              <span className="font-black text-2xl">{fmt(totalAmount)}</span>
            </div>

            {/* QR CODE */}
            <div className="flex flex-col items-center justify-center mb-4">
              <div className="text-[10px] font-bold uppercase mb-1">Quét mã thanh toán</div>
              <img
                src={`https://img.vietqr.io/image/${BANK_CONFIG.BANK_ID}-${BANK_CONFIG.ACCOUNT_NO}-${BANK_CONFIG.TEMPLATE}.png?amount=${totalAmount}&addInfo=${encodeURIComponent(`${tableName} ${playerName} TT`)}&accountName=${encodeURIComponent(BANK_CONFIG.ACCOUNT_NAME)}`}
                className="w-32 h-32 object-contain border border-black p-1 rounded"
                alt="QR Code"
              />
            </div>

            <div className="border-t border-black my-2" />

            {/* FOOTER */}
            <div className="text-center text-xs font-bold space-y-1">
              <div>Wifi: <span className="font-black">Smido Billiards</span></div>
              <div>Pass: <span className="font-black">88888888</span></div>
              <div className="mt-4 italic font-normal">Cảm ơn quý khách & Hẹn gặp lại!</div>
            </div>
          </div>
        </div>

        <div id="printActions" className="p-4 border-t bg-gray-50 flex justify-end gap-2 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-3 rounded-xl border font-black hover:bg-slate-100 active:scale-95 transition"
          >
            Đóng
          </button>

          <button
            onClick={handlePrintAndConfirm}
            className="px-6 py-3 rounded-xl bg-blue-600 text-white font-black shadow-lg hover:bg-blue-700 active:scale-95 transition flex items-center gap-2"
          >
            In Hóa Đơn
          </button>
        </div>
      </div>
    </div>
  );
};
