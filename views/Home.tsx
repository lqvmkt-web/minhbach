import React, { useEffect, useState } from 'react';
import { AppView, BilliardTable, UserRole, MatchConfig } from '../types';
import { Play, Settings, LogOut, Monitor, ArrowRight, Star, LogIn } from 'lucide-react';
import { auth, db } from '../firebase';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import logoImg from '../logo.gif';
import playerImg from './spty.jpg';

interface HomeProps {
  onNavigate: (view: AppView) => void;
  onStartMatch: (config: MatchConfig) => void;
  onAutoStart: () => void;
  onQuickStart: () => void;
  onAdvancedSetup: () => void;
  linkedTable: BilliardTable | null;
}

export const Home: React.FC<HomeProps> = ({ onNavigate, onStartMatch, onAutoStart, linkedTable, onQuickStart, onAdvancedSetup }) => {
  const [isAdmin, setIsAdmin] = useState(false);
  const [detectedTable, setDetectedTable] = useState<BilliardTable | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState(auth.currentUser);

  useEffect(() => {
    const checkUser = async () => {
      setIsLoading(true);
      if (auth.currentUser) {
        setUser(auth.currentUser);
        try {
          const userDoc = await getDoc(doc(db, "users", auth.currentUser.uid));
          if (userDoc.exists()) {
            const userData = userDoc.data();
            if (userData.role === UserRole.ADMIN) setIsAdmin(true);
          }

          const q = query(collection(db, "tables"), where("assignedUserId", "==", auth.currentUser.uid));
          const querySnapshot = await getDocs(q);
          if (!querySnapshot.empty) {
            const tableData = { id: querySnapshot.docs[0].id, ...querySnapshot.docs[0].data() } as BilliardTable;
            setDetectedTable(tableData);
          }
        } catch (error) { console.error(error); }
      } else {
        setUser(null);
      }
      setIsLoading(false);
    };
    checkUser();
  }, []);

  const activeTable = linkedTable || detectedTable;

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center bg-gray-900 overflow-hidden">
      <div className="absolute inset-0 z-0 opacity-30 bg-cover bg-center animate-pulse-slow" style={{ backgroundImage: 'url("https://images.unsplash.com/photo-1579619176868-b3d999052735?q=80&w=2070&auto=format&fit=crop")' }}></div>
      <div className="absolute inset-0 z-0 bg-gradient-to-t from-black via-gray-900/90 to-black opacity-90"></div>

      {/* --- NÚT ĐĂNG XUẤT / QUẢN TRỊ --- */}
      {user && (
        <div className="absolute top-4 right-4 z-20 flex gap-2">
          {!activeTable && isAdmin && (
            <button onClick={() => onNavigate(AppView.ADMIN)} className="flex items-center gap-2 bg-gray-800/80 hover:bg-orange-500 text-white px-4 py-2 rounded-full transition-all border border-white/10 backdrop-blur-sm shadow-lg">
              <Settings size={18} /> <span className="text-sm font-bold">Quản trị</span>
            </button>
          )}
          <button onClick={() => auth.signOut().then(() => window.location.reload())} className="flex items-center gap-2 bg-red-600/80 hover:bg-red-700 text-white px-4 py-2 rounded-full transition-all border border-white/10 backdrop-blur-sm shadow-lg">
            <LogOut size={18} />
          </button>
        </div>
      )}

      <div className="z-10 flex flex-col md:flex-row items-stretch justify-center w-full max-w-6xl px-4 py-2 gap-2 md:gap-16 flex-1 min-h-0 overflow-hidden">

        {/* --- LEFT COLUMN: IMAGE --- */}
        <div className="w-full md:w-1/2 flex justify-center items-center animate-fade-in-right relative">
          <div className="relative group w-full h-full flex items-center justify-center">
            <div className="absolute inset-4 bg-gradient-to-r from-blue-600 to-cyan-600 rounded-3xl blur opacity-20 group-hover:opacity-40 transition duration-500"></div>
            <img
              src={playerImg}
              alt="Professional Player"
              className="relative w-full h-full object-contain rounded-3xl drop-shadow-2xl group-hover:scale-[1.01] transition-transform duration-500"
            />
          </div>
        </div>

        {/* --- RIGHT COLUMN: CONTENT --- */}
        <div className="w-full md:w-1/2 flex flex-col items-center justify-center animate-fade-in-left gap-2 md:gap-8">

          {/* 1. LOGO */}
          <div className="relative group">
            <div className="absolute inset-x-8 inset-y-4 bg-orange-500/30 blur-xl rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
            <img src={logoImg} alt="IDO" className="relative h-14 md:h-20 w-auto object-contain drop-shadow-2xl hover:scale-110 transition-transform duration-300" />
          </div>

          {/* 2. SLOGAN */}
          <div className="flex flex-col items-center gap-1 group cursor-default">
            <h3 className="text-gray-400 font-bold uppercase tracking-wider text-sm md:text-lg drop-shadow-sm group-hover:text-gray-300 transition-colors">BẢNG ĐIỂM THÔNG MINH</h3>
            <h1 className="text-5xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-amber-500 uppercase tracking-tight drop-shadow-lg group-hover:scale-105 transition-transform duration-300">MINH BẠCH</h1>
          </div>

          {/* 3. CLUB NAME */}
          <div className="w-full max-w-sm bg-[#0f172a] rounded-2xl border border-white/10 p-4 md:p-8 flex flex-col items-center justify-center gap-2 md:gap-4 shadow-2xl relative overflow-hidden group hover:border-white/20 transition-colors">
            <div className="absolute top-0 right-0 w-40 h-40 bg-blue-500/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none group-hover:bg-blue-500/10 transition-colors"></div>
            <div className="absolute bottom-0 left-0 w-40 h-40 bg-orange-500/5 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2 pointer-events-none group-hover:bg-orange-500/10 transition-colors"></div>
            <span className="text-gray-500 font-bold uppercase tracking-[0.4em] text-xs relative z-10 group-hover:text-gray-400 transition-colors">CLB BIDA</span>
            <span className="text-6xl md:text-4xl font-black text-white uppercase tracking-widest drop-shadow-2xl relative z-10 scale-y-90 group-hover:scale-100 transition-transform duration-300">
              {(import.meta.env.VITE_APP_TITLE || 'TYDO').replace('CLB Bida ', '')}
            </span>
          </div>

          {/* 4. ACTIONS / LOGIN */}
          <div className="w-full max-w-sm">
            {isLoading ? (
              <p className="text-gray-400 animate-pulse font-mono text-center">Đang tải dữ liệu...</p>
            ) : !user ? (
              // --- GUEST: LOGIN ---
              <button
                onClick={() => onNavigate(AppView.LOGIN)}
                className="w-full group relative px-6 py-3 md:py-5 bg-gradient-to-r from-orange-600 to-amber-600 text-white rounded-2xl shadow-[0_4px_20px_rgba(249,115,22,0.4)] hover:shadow-[0_8px_30px_rgba(249,115,22,0.6)] transition-all transform hover:-translate-y-1 flex items-center gap-4 overflow-hidden border-t border-white/20 active:scale-95"
              >
                <div className="w-12 h-12 rounded-full border-2 border-white/20 bg-white/10 flex items-center justify-center group-hover:bg-white/20 transition-colors shrink-0">
                  <LogIn size={24} className="text-white fill-current ml-1" />
                </div>
                <div className="flex flex-col items-start leading-none flex-1">
                  <span className="text-2xl font-black uppercase tracking-wider">ĐĂNG NHẬP</span>
                  <span className="text-[10px] text-orange-100 uppercase font-bold tracking-widest mt-1 group-hover:text-white transition-colors">VÀO HỆ THỐNG</span>
                </div>
                <div className="opacity-0 group-hover:opacity-100 -translate-x-2 group-hover:translate-x-0 transition-all duration-300">
                  <ArrowRight size={24} className="text-white" />
                </div>
              </button>
            ) : activeTable ? (
              // --- ACTIVE TABLE ---
              <button onClick={onAutoStart} className="w-full group relative flex items-center justify-center gap-4 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white px-8 py-4 md:py-6 rounded-2xl shadow-[0_4px_20px_rgba(16,185,129,0.4)] hover:shadow-[0_8px_30px_rgba(16,185,129,0.6)] transition-all transform hover:-translate-y-1 active:scale-95 text-center border-t border-white/20">
                <div className="w-12 h-12 rounded-full border-2 border-white/20 bg-white/10 flex items-center justify-center group-hover:bg-white/20 transition-colors shrink-0 animate-pulse">
                  <Play size={24} className="text-white fill-current ml-1" />
                </div>
                <div className="flex flex-col items-start leading-none flex-1">
                  <span className="text-xl font-black uppercase tracking-wide">VÀO BÀN NGAY</span>
                  <span className="text-[10px] text-green-100 font-bold uppercase tracking-widest mt-1 opacity-90">{activeTable.name}</span>
                </div>
              </button>
            ) : (
              // --- LOGGED IN USER Options ---
              <div className="grid grid-cols-2 gap-4 w-full" style={{ display: 'none' }}>
                <button onClick={onQuickStart} className="group h-32 flex flex-col items-center justify-center gap-2 bg-[#0f172a] hover:bg-[#1e293b] rounded-2xl border border-orange-500/20 hover:border-orange-500 transition-all backdrop-blur-sm shadow-xl"><div className="p-3 bg-orange-500/10 rounded-full group-hover:bg-orange-500/20 transition-colors text-orange-500 group-hover:scale-110 duration-300"><Play size={28} className="fill-current ml-0.5" /></div><span className="text-sm font-black text-white uppercase tracking-wider group-hover:text-orange-400 transition-colors">CHUẨN</span></button>
                <button onClick={onAdvancedSetup} className="group h-32 flex flex-col items-center justify-center gap-2 bg-[#0f172a] hover:bg-[#1e293b] rounded-2xl border border-violet-500/20 hover:border-violet-500 transition-all backdrop-blur-sm shadow-xl"><div className="p-3 bg-violet-500/10 rounded-full group-hover:bg-violet-500/20 transition-colors text-violet-500 group-hover:scale-110 duration-300"><Star size={28} className="fill-current" /></div><span className="text-sm font-black text-white uppercase tracking-wider group-hover:text-violet-400 transition-colors">NÂNG CAO</span></button>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
};