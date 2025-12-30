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
  linkedTable: BilliardTable | null;
}

export const Home: React.FC<HomeProps> = ({ onNavigate, onStartMatch, onAutoStart, linkedTable }) => {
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

      <div className="z-10 flex flex-col items-center w-full max-w-7xl px-4 overflow-y-auto py-8 scrollbar-hide">

        {/* HEADER */}
        <div className="mb-8 flex flex-col items-center justify-center animate-fade-in">
          <div className="text-center">
              <h1 className="text-3xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-gray-400 tracking-tight uppercase drop-shadow-md">BẢNG ĐIỂM THÔNG MINH</h1>
              <h2 className="text-2xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-orange-400 to-amber-300 tracking-wider uppercase mt-3">MINH BẠCH</h2>
          </div>
        </div>

        {/* --- HÌNH ẢNH CƠ THỦ --- */}
        <div className="mb-12 relative group animate-fade-in-up delay-100">
            <div className="absolute -inset-1 bg-gradient-to-r from-blue-600 to-cyan-600 rounded-2xl blur opacity-20 group-hover:opacity-40 transition duration-500"></div>
            <img
              src={playerImg}
              alt="Professional Player"
              className="relative w-full max-w-5xl h-96 md:h-[500px] object-cover object-top rounded-2xl shadow-2xl border-2 border-white/10 group-hover:scale-[1.01] transition-transform duration-500"
            />
        </div>

        {/* --- MAIN CONTENT --- */}
        {isLoading ? (
            <p className="text-gray-400 animate-pulse font-mono">Đang tải dữ liệu...</p>
        ) : !user ? (
            // --- CHƯA ĐĂNG NHẬP (GUEST) ---
            <div className="flex flex-row items-center justify-center gap-12 animate-fade-in-up pb-10 flex-wrap">
                 
                 {/* 1. NÚT ĐĂNG NHẬP (ĐÃ ĐƯA LÊN TRƯỚC) */}
                <button
                    onClick={() => onNavigate(AppView.LOGIN)}
                    className="group relative px-12 py-6 bg-gradient-to-r from-orange-600 to-amber-600 text-white rounded-2xl shadow-[0_0_40px_rgba(249,115,22,0.4)] hover:shadow-[0_0_60px_rgba(249,115,22,0.6)] transition-all transform hover:-translate-y-1 flex items-center gap-4 shrink-0"
                >
                    <div className="bg-white/20 p-3 rounded-full"><LogIn size={32} className="text-white"/></div>
                    <div className="text-left">
                        <span className="block text-3xl font-black uppercase tracking-wider">Đăng Nhập</span>
                        <span className="block text-xs text-orange-200 uppercase font-bold tracking-widest mt-1">Vào hệ thống</span>
                    </div>
                </button>

                 {/* 2. LOGO (ĐÃ ĐƯA RA SAU) */}
                <div className="relative group shrink-0">
                    <div className="absolute -inset-4 bg-orange-600/20 blur-xl rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
                    <img src={logoImg} alt="IDO Smartboard" className="w-20 md:w-28 h-auto drop-shadow-2xl hover:scale-105 transition-transform duration-500" />
                </div>

            </div>
        ) : activeTable ? (
            // --- USER BÀN ---
            <div className="flex flex-col items-center animate-fade-in-up pb-10">
               <div className="inline-flex items-center gap-4 bg-gray-800/50 px-8 py-6 rounded-2xl border border-blue-500/30 backdrop-blur-md shadow-[0_0_40px_rgba(37,99,235,0.2)]">
                   <div className="p-4 bg-blue-600 rounded-full shadow-lg shadow-blue-600/40 animate-pulse"><Monitor size={40} className="text-white"/></div>
                   <div className="text-left"><div className="text-sm text-blue-300 uppercase font-bold tracking-widest mb-1">Đang hoạt động tại</div><div className="text-4xl font-black text-white uppercase tracking-wider">{activeTable.name}</div><div className="mt-2 text-gray-400 text-sm font-mono bg-black/40 px-3 py-1 rounded w-fit">{activeTable.type} • {(activeTable as any).hourlyRate?.toLocaleString()}đ/h</div></div>
               </div>
               <button onClick={onAutoStart} className="mt-10 group relative flex items-center justify-center gap-4 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white px-10 py-5 rounded-2xl shadow-[0_0_30px_rgba(16,185,129,0.4)] hover:shadow-[0_0_50px_rgba(16,185,129,0.6)] transition-all transform hover:-translate-y-1 active:scale-95"><Play size={28} className="fill-current" /><div className="text-left"><div className="text-2xl font-black uppercase tracking-wide leading-none">VÀO BÀN NGAY</div><div className="text-xs text-green-200 font-bold uppercase tracking-widest mt-1">Tiếp tục trận đấu</div></div><ArrowRight size={24} className="opacity-50 group-hover:translate-x-2 transition-transform"/></button>
            </div>
        ) : (
            // --- USER THƯỜNG / ADMIN ---
            <div className="flex flex-col md:flex-row gap-8 md:gap-12 items-center justify-center w-full animate-fade-in-up pb-10">
              <button onClick={() => onNavigate(AppView.SETUP_TABLE)} className="group relative w-64 h-64 flex flex-col items-center justify-center gap-4 bg-gray-800/40 hover:bg-gray-800/80 rounded-3xl border-2 border-orange-500/30 hover:border-orange-500 transition-all duration-300 backdrop-blur-sm"><div className="absolute inset-0 bg-orange-500/5 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity"></div><div className="w-24 h-24 rounded-full bg-gradient-to-br from-orange-500 to-amber-600 shadow-xl flex items-center justify-center group-hover:scale-110 transition-transform duration-300"><Play size={40} className="text-white fill-current translate-x-1" /></div><div className="text-center z-10"><span className="text-3xl font-black text-white uppercase tracking-wider block group-hover:text-orange-400 transition-colors">CHUẨN</span><span className="text-xs text-gray-400 font-bold uppercase tracking-widest mt-2 block group-hover:text-gray-300">Chế độ thi đấu thường</span></div></button>
              <button onClick={() => onNavigate(AppView.SETUP_TABLE)} className="group relative w-64 h-64 flex flex-col items-center justify-center gap-4 bg-gray-800/40 hover:bg-gray-800/80 rounded-3xl border-2 border-violet-500/30 hover:border-violet-500 transition-all duration-300 backdrop-blur-sm"><div className="absolute inset-0 bg-violet-500/5 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity"></div><div className="w-24 h-24 rounded-full bg-gradient-to-br from-violet-600 to-purple-600 shadow-xl flex items-center justify-center group-hover:scale-110 transition-transform duration-300"><Star size={40} className="text-white fill-current" /></div><div className="text-center z-10"><span className="text-3xl font-black text-white uppercase tracking-wider block group-hover:text-violet-400 transition-colors">NÂNG CAO</span><span className="text-xs text-gray-400 font-bold uppercase tracking-widest mt-2 block group-hover:text-gray-300">Tính năng mở rộng</span></div></button>
            </div>
        )}
      </div>
    </div>
  );
};