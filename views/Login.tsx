import React, { useMemo, useState, useEffect } from 'react';
import { AppView, BilliardTable, TableStatus } from '../types';
import { auth, db } from '../firebase';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { ArrowRight } from 'lucide-react';

interface LoginProps {
  onNavigate: (view: AppView) => void;
  onTableActivated?: (table: BilliardTable, opts?: { advanced?: boolean; playerCount?: number; isRejoin?: boolean }) => Promise<void> | void;
}

type Mode = 'TABLE' | 'ADMIN';

const normalizeId = (s: string) =>
  (s || '').toLowerCase().trim().replace(/\s+/g, '').replace(/[^a-z0-9_-]/g, '');

const niceAuthError = (err: any) => {
  const code = err?.code || '';
  if (code === 'auth/invalid-email') return 'Email không hợp lệ.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'Sai email hoặc mật khẩu.';
  return err?.message || 'Có lỗi xảy ra.';
};

export const Login: React.FC<LoginProps> = ({ onNavigate, onTableActivated }) => {
  const [mode, setMode] = useState<Mode>('TABLE');

  // TABLE login
  const [tableId, setTableId] = useState('');
  const [tablePass, setTablePass] = useState('');
  const tableIdNorm = useMemo(() => normalizeId(tableId), [tableId]);

  // ADMIN login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // Tự động điền ID bàn nếu đã lưu trong 24h
  useEffect(() => {
    try {
      const savedSession = localStorage.getItem('table_session');
      if (savedSession) {
        const { loginId } = JSON.parse(savedSession);
        if (loginId) setTableId(loginId);
      }
    } catch (e) {}
  }, []);

  const handleTableLogin = async () => {
    setError('');
    if (!onTableActivated) {
      setError('Lỗi cấu hình App (thiếu onTableActivated).');
      return;
    }
    const id = tableIdNorm;
    if (!id) {
      setError('Vui lòng nhập ID bàn (vd: ban1).');
      return;
    }

    setLoading(true);
    try {
      const q = query(collection(db, 'tables'), where('loginId', '==', id));
      const snap = await getDocs(q);

      if (snap.empty) {
        setError('Không tìm thấy bàn này.');
        return;
      }

      const d = snap.docs[0];
      const data: any = d.data();

      const requiredPass = (data.tableLoginPass || '').toString();
      if (requiredPass && requiredPass !== (tablePass || '').toString()) {
        setError('Sai mật khẩu bàn.');
        return;
      }

      const table: BilliardTable = {
        id: d.id,
        name: data.name || id,
        type: data.type || 'CAROM',
        status: data.status || TableStatus.AVAILABLE,
        currentStart: data.currentStart || null,
        matchData: data.matchData || null,
        cameraUrl: data.cameraUrl || null,
        currentConfig: data.currentConfig || null,
        hourlyRate: data.hourlyRate || 0
      };

      // Lưu phiên đăng nhập
      localStorage.setItem('table_session', JSON.stringify({
        loginId: id,
        timestamp: Date.now()
      }));

      // QUAN TRỌNG: Truyền cờ isRejoin nếu bàn đang OCCUPIED
      // Điều này cho phép đăng nhập vào bàn vừa được chuyển đến (đang có khách)
      await onTableActivated(table, { 
          isRejoin: table.status === TableStatus.OCCUPIED 
      });
      
    } catch (e: any) {
      setError('Lỗi: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim();
    const cleanPass = password.trim();
    if (!cleanEmail) return setError('Nhập Email.');
    if (!cleanPass) return setError('Nhập Mật khẩu.');

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
      onNavigate(AppView.HOME);
    } catch (err: any) {
      setError(niceAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full h-full flex items-center justify-center bg-gray-100 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="bg-orange-500 p-6 text-center">
          <h2 className="text-3xl font-black text-white uppercase tracking-wider">Đăng nhập</h2>
          <div className="mt-3 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => { setMode('TABLE'); setError(''); }}
              className={`px-4 py-2 rounded-xl font-black text-sm tracking-wide transition ${
                mode === 'TABLE' ? 'bg-white text-orange-600' : 'bg-orange-600/40 text-white hover:bg-orange-600/60'
              }`}
            >
              BÀN (ID)
            </button>
            <button
              type="button"
              onClick={() => { setMode('ADMIN'); setError(''); }}
              className={`px-4 py-2 rounded-xl font-black text-sm tracking-wide transition ${
                mode === 'ADMIN' ? 'bg-white text-orange-600' : 'bg-orange-600/40 text-white hover:bg-orange-600/60'
              }`}
            >
              ADMIN
            </button>
          </div>
        </div>

        <div className="p-8">
          {error && (
            <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium animate-pulse">
              {error}
            </div>
          )}

          {mode === 'TABLE' && (
            <div className="space-y-5">
              <div>
                <div className="text-sm font-bold text-gray-500 mb-1 uppercase tracking-wide">ID bàn</div>
                <input
                  type="text"
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  placeholder="vd: ban1"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-xl font-bold text-gray-900 placeholder:text-gray-300 transition-all"
                  onKeyDown={(e) => e.key === 'Enter' && handleTableLogin()}
                />
              </div>

              <div>
                <div className="text-sm font-bold text-gray-500 mb-1 uppercase tracking-wide">Mật khẩu (nếu có)</div>
                <input
                  type="password"
                  value={tablePass}
                  onChange={(e) => setTablePass(e.target.value)}
                  placeholder="••••••"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-xl font-bold text-gray-900 placeholder:text-gray-300 transition-all"
                  onKeyDown={(e) => e.key === 'Enter' && handleTableLogin()}
                  autoFocus={!!tableId} 
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleTableLogin}
                  className="w-full py-4 rounded-2xl bg-orange-500 text-white font-black text-xl shadow-lg hover:bg-orange-600 active:scale-95 transition disabled:opacity-60 flex justify-center items-center gap-2"
                  disabled={loading}
                >
                  {loading ? 'ĐANG VÀO...' : <>ĐĂNG NHẬP <ArrowRight size={24}/></>}
                </button>
              </div>
            </div>
          )}

          {mode === 'ADMIN' && (
            <form onSubmit={handleAdminLogin} className="space-y-5">
              <div>
                <div className="text-sm font-bold text-gray-500 mb-1 uppercase tracking-wide">Email quản trị</div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@club.com"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-xl font-bold text-gray-900 placeholder:text-gray-300 transition-all"
                />
              </div>

              <div>
                <div className="text-sm font-bold text-gray-500 mb-1 uppercase tracking-wide">Mật khẩu</div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-xl font-bold text-gray-900 placeholder:text-gray-300 transition-all"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="w-full py-4 rounded-2xl bg-slate-800 text-white font-black text-xl shadow-lg hover:bg-slate-900 active:scale-95 transition disabled:opacity-60"
                  disabled={loading}
                >
                  {loading ? 'ĐANG XỬ LÝ...' : 'ĐĂNG NHẬP'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};