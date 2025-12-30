import React, { useState } from 'react';
import { db } from '../firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';

type TableLoginProps = {
  onSuccess: (tableId: string) => void;
  onSwitchToAdmin?: () => void;
};

const normalizeLoginId = (s: string) =>
  (s || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9_-]/g, '');

export const TableLogin: React.FC<TableLoginProps> = ({ onSuccess, onSwitchToAdmin }) => {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setError('');
    const id = normalizeLoginId(loginId);
    const pass = (password || '').trim();

    if (!id) return setError('Vui lòng nhập ID bàn (vd: ban1).');

    setLoading(true);
    try {
      const q = query(collection(db, 'tables'), where('loginId', '==', id));
      const snap = await getDocs(q);

      if (snap.empty) return setError('Không tìm thấy bàn với ID này.');

      const tableDoc = snap.docs[0];
      const data = tableDoc.data() as any;

      // Nếu bàn có đặt mật khẩu thì phải nhập đúng. Nếu bàn không có mật khẩu -> cho vào.
      if (data.tableLoginPass && data.tableLoginPass !== pass) {
        return setError('Sai mật khẩu.');
      }

      onSuccess(tableDoc.id);
    } catch (e: any) {
      console.error(e);
      setError('Lỗi đăng nhập: ' + (e?.message || e));
    } finally {
      setLoading(false);
    }
  };

  
  return (
    <div className="min-h-[100dvh] w-full bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md sm:max-w-lg bg-white rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="bg-orange-500 text-white text-center px-6 py-6">
          <div className="text-3xl sm:text-4xl md:text-5xl font-black tracking-widest">ĐĂNG NHẬP</div>
          <div className="text-xs sm:text-sm mt-2 text-white/90 font-bold uppercase tracking-wider">
            ID bàn • Mật khẩu (nếu có)
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <div className="grid gap-4">
            <label className="grid gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">ID bàn</span>
              <input
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="vd: ban1"
                inputMode="text"
                autoCapitalize="none"
                autoCorrect="off"
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base sm:text-lg outline-none focus:ring-2 focus:ring-orange-300"
              />
            </label>

            <label className="grid gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Mật khẩu (nếu có)</span>
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                type="password"
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base sm:text-lg outline-none focus:ring-2 focus:ring-orange-300"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleLogin();
                }}
              />
            </label>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-bold">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                onClick={onSwitchToAdmin}
                disabled={!onSwitchToAdmin}
                className={`rounded-xl px-4 py-3 font-black text-sm sm:text-base shadow active:scale-95 transition ${
                  onSwitchToAdmin
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'bg-blue-200 text-white/80 cursor-not-allowed'
                }`}
                title="Đăng nhập Admin (Email)"
              >
                ADMIN
              </button>

              <button
                onClick={handleLogin}
                disabled={loading}
                className="rounded-xl px-4 py-3 font-black text-sm sm:text-base shadow active:scale-95 transition bg-orange-500 hover:bg-orange-600 text-white disabled:opacity-60"
              >
                {loading ? 'ĐANG XỬ LÝ...' : 'ĐĂNG NHẬP BÀN'}
              </button>
            </div>

            <div className="mt-2 text-sm sm:text-base text-slate-700 leading-relaxed">
              <div>
                <b>Cách 1:</b> Nhập <b>ID bàn</b> rồi bấm <b>ĐĂNG NHẬP BÀN</b>.
              </div>
              <div className="mt-1">
                <b>Cách 2:</b> Nếu bàn có đặt mật khẩu, nhập thêm <b>Mật khẩu</b>.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

};
