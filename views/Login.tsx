import React, { useMemo, useState, useEffect } from 'react';
import { AppView, BilliardTable, TableStatus, UserRole } from '../types';
import { auth, db } from '../firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { collection, query, where, getDocs, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { ArrowRight, Lock, User, ShieldAlert } from 'lucide-react';

interface LoginProps {
  onNavigate: (view: AppView) => void;
  onTableActivated?: (table: BilliardTable, opts?: { advanced?: boolean; playerCount?: number; isRejoin?: boolean }) => Promise<void> | void;
}

const normalizeId = (s: string) =>
  (s || '').toLowerCase().trim().replace(/\s+/g, '').replace(/[^a-z0-9_-]/g, '');

const niceAuthError = (err: any) => {
  const code = err?.code || '';
  if (code === 'auth/invalid-email') return 'Email không hợp lệ.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') return 'Sai tài khoản hoặc mật khẩu.';
  if (code === 'auth/email-already-in-use') return 'Email này đã được sử dụng.';
  return err?.message || 'Có lỗi xảy ra.';
};

export const Login: React.FC<LoginProps> = ({ onNavigate, onTableActivated }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [showSeed, setShowSeed] = useState(false);

  // Auto-fill Table ID if saved session exists
  useEffect(() => {
    try {
      const savedSession = localStorage.getItem('table_session');
      if (savedSession) {
        const { loginId } = JSON.parse(savedSession);
        if (loginId) setUsername(loginId);
      }
    } catch (e) { }
  }, []);

  // Magic command to show seed button: type "setup" in username
  useEffect(() => {
    if (username.toLowerCase() === 'setup') setShowSeed(true);
  }, [username]);

  const handleSeedAdmin = async () => {
    if (!username.includes('@') || !password) {
      setError('Vui lòng nhập Email và Mật khẩu để tạo Admin.');
      return;
    }
    setLoading(true);
    try {
      // 1. Create Auth User
      const userCredential = await createUserWithEmailAndPassword(auth, username, password);
      const user = userCredential.user;

      // 2. Create Admin Record in Firestore
      await setDoc(doc(db, 'users', user.uid), {
        id: user.uid,
        email: user.email,
        role: UserRole.ADMIN,
        createdAt: serverTimestamp()
      });

      alert(`Đã khởi tạo Admin thành công: ${user.email}`);
      // Auto login flow continues...
      onNavigate(AppView.HOME);
    } catch (err: any) {
      console.error(err);
      setError("Lỗi tạo Admin: " + niceAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const inputUser = username.trim();
    const inputPass = password.trim();

    if (!inputUser) return setError('Vui lòng nhập Tên đăng nhập / ID Bàn.');

    setLoading(true);

    try {
      // 1. Check for Admin/Staff Login (contains @)
      if (inputUser.includes('@')) {
        if (!inputPass) throw new Error('Vui lòng nhập mật khẩu.');
        await signInWithEmailAndPassword(auth, inputUser, inputPass);
        // Navigation is handled by App.tsx onAuthStateChanged
        onNavigate(AppView.HOME);
        return;
      }

      // 2. Fallback to Table Login (Firestore)
      if (!onTableActivated) throw new Error('Lỗi cấu hình App (thiếu onTableActivated).');

      const tableIdNorm = normalizeId(inputUser);
      const q = query(collection(db, 'tables'), where('loginId', '==', tableIdNorm));
      const snap = await getDocs(q);

      if (snap.empty) {
        // [Security] Nếu không tìm thấy bàn, có thể báo sai tk/mk chung chung hoặc cụ thể
        throw new Error('Không tìm thấy tài khoản hoặc bàn với ID này.');
      }

      const d = snap.docs[0];
      const data: any = d.data();

      // Check Password (if set)
      const requiredPass = (data.tableLoginPass || '').toString();
      // Only check pass if table has one. If table has pass but user didn't enter -> fail.
      if (requiredPass && requiredPass !== inputPass) {
        throw new Error('Sai mật khẩu bàn.');
      }

      const table: BilliardTable = {
        id: d.id,
        name: data.name || tableIdNorm,
        type: data.type || 'CAROM',
        status: data.status || TableStatus.AVAILABLE,
        currentStart: data.currentStart || null,
        matchData: data.matchData || null,
        cameraUrl: data.cameraUrl || null,
        currentConfig: data.currentConfig || null,
        hourlyRate: data.hourlyRate || 0
      };

      // Save session
      localStorage.setItem('table_session', JSON.stringify({
        loginId: tableIdNorm,
        timestamp: Date.now()
      }));

      await onTableActivated(table, {
        isRejoin: table.status === TableStatus.OCCUPIED
      });

    } catch (err: any) {
      console.error(err);
      setError(niceAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full h-full flex items-center justify-center bg-gray-100 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="bg-orange-600 p-8 text-center relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-full bg-white/10 opacity-30 skew-y-6 transform origin-top-right"></div>
          <div className="relative z-10">
            <h2 className="text-3xl font-black text-white uppercase tracking-wider mb-2">Đăng Nhập</h2>
            <p className="text-orange-100 text-sm font-medium">{import.meta.env.VITE_APP_TITLE || 'Hệ thống quản lý Bida'}</p>
          </div>
        </div>

        <div className="p-8">
          {error && (
            <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium animate-pulse flex items-center gap-2">
              <span className="block w-1.5 h-1.5 bg-red-600 rounded-full"></span>
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="text-xs font-bold text-gray-400 mb-1.5 uppercase tracking-wide block ml-1">Tài khoản / ID Bàn</label>
              <div className="relative">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300">
                  <User size={20} />
                </div>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Email hoặc ID Bàn..."
                  className="w-full pl-12 pr-4 py-4 rounded-xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-lg font-bold text-gray-800 placeholder:text-gray-300 transition-all shadow-sm"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-400 mb-1.5 uppercase tracking-wide block ml-1">Mật khẩu</label>
              <div className="relative">
                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300">
                  <Lock size={20} />
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full pl-12 pr-4 py-4 rounded-xl border-2 border-gray-100 bg-gray-50 focus:bg-white focus:border-orange-500 focus:outline-none text-lg font-bold text-gray-800 placeholder:text-gray-300 transition-all shadow-sm"
                />
              </div>
            </div>

            <div className="pt-4 flex flex-col gap-3">
              <button
                type="submit"
                className="w-full py-4 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white font-black text-lg shadow-lg shadow-orange-500/30 hover:shadow-orange-500/50 hover:to-orange-500 active:scale-[0.98] transition-all disabled:opacity-70 disabled:cursor-not-allowed flex justify-center items-center gap-3"
                disabled={loading}
              >
                {loading ? (
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    VÀO HỆ THỐNG <ArrowRight size={20} className="stroke-[3px]" />
                  </>
                )}
              </button>

              {showSeed && (
                <button
                  type="button"
                  onClick={handleSeedAdmin}
                  className="w-full py-3 rounded-xl bg-gray-800 text-white font-bold text-sm hover:bg-gray-900 transition-all flex justify-center items-center gap-2"
                  disabled={loading}
                >
                  <ShieldAlert size={16} /> SETUP ADMIN (FIRST RUN)
                </button>
              )}
            </div>
          </form>

          <div className="mt-8 text-center">
            <p className="text-xs text-gray-400">
              Nhập <span className="font-bold text-gray-500">ID Bàn</span> để vào màn hình ghi điểm.<br />
              Nhập <span className="font-bold text-gray-500">Email</span> để vào trang quản trị.<br />
              (Gõ "setup" để hiện menu khởi tạo)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};