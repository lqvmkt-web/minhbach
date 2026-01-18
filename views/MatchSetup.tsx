import React, { useState, useEffect } from 'react';
import { AppView, GameType, GameSubType, GameMode, MatchConfig, Player, BilliardTable, TableStatus } from '../types';
import { Button } from '../components/Button';
import { ChevronLeft, Check, User, Users, Target, LayoutTemplate, Layout } from 'lucide-react';
import { db } from '../firebase';
import { collection, query, orderBy, onSnapshot, doc, updateDoc, serverTimestamp } from 'firebase/firestore';

interface MatchSetupProps {
  onNavigate: (view: AppView) => void;
  onConfigComplete: (config: MatchConfig) => void;
  currentStep: AppView;
  initialConfig?: Partial<MatchConfig> | null;
}

export const MatchSetup: React.FC<MatchSetupProps> = ({ onNavigate, onConfigComplete, currentStep, initialConfig }) => {

  const [config, setConfig] = useState<Partial<MatchConfig>>({
    tableId: initialConfig?.tableId || '',
    tableName: initialConfig?.tableName || '',
    type: initialConfig?.type || GameType.CAROM,
    subType: GameSubType.LIBRE,
    mode: GameMode.QUICK,
    players: [],
    targetScore: 40, // Mặc định 40 cho Carom
    advanced: initialConfig?.advanced ?? true,
  });

  const [playerCount, setPlayerCount] = useState(initialConfig?.players?.length || 2);
  const [playerNames, setPlayerNames] = useState<string[]>(Array(10).fill(''));

  // --- LOGIC XỬ LÝ CHỌN CHẾ ĐỘ ---
  const handleSelectMode = async (isAdvanced: boolean) => {
    // 1. ĐÁNH ĐỀN -> Sang bước nhập tên
    if (isAdvanced) {
      setConfig(prev => ({ ...prev, advanced: true, targetScore: 40 }));
      onNavigate(AppView.SETUP_PLAYERS);
      return;
    }

    // 2. CỔ ĐIỂN -> Tạo mặc định & Vào thẳng
    const defaultPlayers: Player[] = [
      { id: 'p1', name: 'Cơ thủ 1', handicap: 0 },
      { id: 'p2', name: 'Cơ thủ 2', handicap: 0 }
    ];

    if (config.tableId) {
      try {
        await updateDoc(doc(db, "tables", config.tableId), {
          status: TableStatus.OCCUPIED,
          currentStart: serverTimestamp(),
          matchData: null,
          currentConfig: {
            ...config,
            advanced: false,
            players: defaultPlayers,
            type: GameType.CAROM,
            subType: GameSubType.LIBRE
          },
          isLightOn: true
        });
      } catch (e) { console.error("Lỗi cập nhật bàn:", e); }
    }

    onConfigComplete({
      ...config as MatchConfig,
      advanced: false,
      players: defaultPlayers,
      targetScore: 40
    });
  };

  const handleSelectPool = async (subType: GameSubType = GameSubType.POOL_15) => {
    // Nếu là POOL FREE -> Sang nhập tên (như Advanced)
    if (subType === GameSubType.POOL_FREE) {
      setConfig(prev => ({ ...prev, advanced: true, type: GameType.POOL, subType: GameSubType.POOL_FREE, targetScore: 0 }));
      onNavigate(AppView.SETUP_PLAYERS);
      return;
    }
    // 3. BIDA LỖ -> Tạo mặc định 2 người & Vào thẳng layout Pool
    const defaultPlayers: Player[] = [
      { id: 'p1', name: 'Player 1', handicap: 0 },
      { id: 'p2', name: 'Player 2', handicap: 0 }
    ];

    if (config.tableId) {
      try {
        await updateDoc(doc(db, "tables", config.tableId), {
          status: TableStatus.OCCUPIED,
          currentStart: serverTimestamp(),
          matchData: null,
          currentConfig: {
            ...config,
            advanced: false,
            players: defaultPlayers,
            type: GameType.POOL,
            subType: subType // Use passed subType
          },
          isLightOn: true
        });
      } catch (e) { console.error("Lỗi cập nhật bàn:", e); }
    }

    onConfigComplete({
      ...config as MatchConfig,
      advanced: false,
      players: defaultPlayers,
      type: GameType.POOL,
      subType: subType, // Use passed subType
      targetScore: 0
    });
  };

  // --- RENDER 1: CHỌN CHẾ ĐỘ ---
  const renderModeStep = () => (
    <div className="animate-fade-in w-full max-w-4xl pt-8">
      <div className="flex justify-between items-center mb-6 px-2">
        <div className="text-xl font-bold text-slate-700">
          <span className="text-xs text-gray-400 block uppercase font-bold">Bàn đang chọn</span>
          {config.tableName}
        </div>
        <button onClick={() => window.location.reload()} className="bg-gray-100 hover:bg-gray-200 px-4 py-2 rounded-lg font-bold text-gray-500 transition-colors">Thoát</button>
      </div>

      <h2 className="text-3xl font-black text-slate-800 text-center mb-10 uppercase tracking-wide">Chọn chế độ vào bảng điểm</h2>

      <div className="flex flex-wrap justify-center gap-6 max-w-5xl mx-auto mb-12">
        {(config.type === GameType.CAROM || !config.type) && (
          <>
            <button
              onClick={() => handleSelectMode(false)}
              className="p-8 rounded-3xl border-4 border-slate-100 bg-white hover:border-blue-500 hover:bg-blue-50 hover:shadow-xl transition-all flex flex-col items-center gap-4 group relative overflow-hidden text-center"
            >
              <div className="p-5 bg-blue-100 rounded-full group-hover:bg-blue-200 transition-colors mb-2">
                <Layout size={56} className="text-blue-500 group-hover:text-blue-700 transition-colors" />
              </div>
              <div>
                <span className="block font-black text-2xl text-slate-800 uppercase group-hover:text-blue-700 mb-2">Carom</span>
                <span className="text-slate-500 font-medium block">Vào nhanh 2 người</span>
                <span className="text-slate-400 text-sm block mt-1">(Giao diện Scoreboard)</span>
              </div>
            </button>

            <button
              onClick={() => handleSelectMode(true)}
              className="p-8 rounded-3xl border-4 border-slate-100 bg-white hover:border-orange-500 hover:bg-orange-50 hover:shadow-xl transition-all flex flex-col items-center gap-4 group relative overflow-hidden text-center"
            >
              <div className="p-5 bg-orange-100 rounded-full group-hover:bg-orange-200 transition-colors mb-2">
                <LayoutTemplate size={56} className="text-orange-500 group-hover:text-orange-700 transition-colors" />
              </div>
              <div>
                <span className="block font-black text-2xl text-slate-800 uppercase group-hover:text-orange-700 mb-2">ĐÁNH ĐỀN</span>
                <span className="text-slate-500 font-medium block">Nhập tên, 2-5 người</span>
                <span className="text-slate-400 text-sm block mt-1">(Giao diện Advanced)</span>
              </div>
            </button>
          </>
        )}

        {config.type === GameType.POOL && (
          <div className="flex gap-4 w-full justify-center">
            <button
              onClick={() => handleSelectPool(GameSubType.POOL_15)}
              className="p-8 rounded-3xl border-4 border-slate-100 bg-white hover:border-orange-500 hover:bg-orange-50 hover:shadow-xl transition-all flex flex-col items-center gap-4 group relative overflow-hidden text-center w-64"
            >
              <div className="p-5 bg-orange-100 rounded-full group-hover:bg-orange-200 transition-colors mb-2">
                <Target size={56} className="text-orange-500 group-hover:text-orange-700 transition-colors" />
              </div>
              <div>
                <span className="block font-black text-2xl text-slate-800 uppercase group-hover:text-orange-700 mb-2">Bida Lỗ</span>
                <span className="text-slate-500 font-medium block">Cổ điển (15 bi)</span>
              </div>
            </button>

            <button
              onClick={() => handleSelectPool(GameSubType.POOL_FREE)}
              className="p-8 rounded-3xl border-4 border-slate-100 bg-white hover:border-purple-500 hover:bg-purple-50 hover:shadow-xl transition-all flex flex-col items-center gap-4 group relative overflow-hidden text-center w-64"
            >
              <div className="p-5 bg-purple-100 rounded-full group-hover:bg-purple-200 transition-colors mb-2">
                <Layout size={56} className="text-purple-500 group-hover:text-purple-700 transition-colors" />
              </div>
              <div>
                <span className="block font-black text-2xl text-slate-800 uppercase group-hover:text-purple-700 mb-2">Bida Lỗ</span>
                <span className="text-slate-500 font-medium block">Tự Do (Tính giờ)</span>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // --- RENDER 2: NHẬP TÊN (ĐÁNH ĐỀN) - ĐÃ BỎ ĐIỂM ĐÍCH ---
  const renderPlayerStep = () => {
    const areNamesValid = playerNames.slice(0, playerCount).every(name => name.trim().length > 0);

    const handleComplete = async () => {
      if (!areNamesValid) return;

      const finalPlayers: Player[] = Array.from({ length: playerCount }).map((_, i) => ({
        id: `p${i + 1}`,
        name: playerNames[i].trim(),
        handicap: 0
      }));

      if (config.tableId) {
        try {
          await updateDoc(doc(db, "tables", config.tableId), {
            status: TableStatus.OCCUPIED,
            currentStart: serverTimestamp(),
            matchData: null,
            currentConfig: {
              ...config,
              advanced: true,
              players: finalPlayers,
              type: GameType.CAROM,
              subType: GameSubType.LIBRE
            },
            isLightOn: true
          });
        } catch (e) { console.error("Lỗi cập nhật bàn:", e); }
      }

      onConfigComplete({
        ...config as MatchConfig,
        players: finalPlayers
      });
    };

    return (
      <div className="animate-fade-in w-full max-w-4xl">
        <h2 className="text-3xl font-black text-orange-600 text-center mb-10 uppercase tracking-wide">THIẾT LẬP NGƯỜI CHƠI</h2>

        {/* Chọn số lượng */}
        <div className="flex justify-center gap-4 mb-10">
          {[2, 3, 4, 5].map(count => (
            <button
              key={count}
              onClick={() => setPlayerCount(count)}
              className={`flex flex-col items-center px-6 py-4 rounded-2xl border-2 transition-all ${playerCount === count ? 'bg-orange-600 text-white border-orange-600 shadow-lg transform -translate-y-1' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`}
            >
              <Users size={22} className="mb-1" />
              <span className="font-bold text-sm">{count} Người</span>
            </button>
          ))}
        </div>

        {/* Ô Nhập Tên */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
          {Array.from({ length: playerCount }).map((_, idx) => (
            <div key={idx} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-100 transition-all">
              <div className="flex items-center gap-2 mb-2">
                <div className="bg-slate-100 p-1.5 rounded-full"><User size={16} className="text-slate-500" /></div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Người chơi {idx + 1} <span className="text-red-500">*</span></span>
              </div>
              <input
                type="text"
                value={playerNames[idx]}
                onChange={(e) => { const newNames = [...playerNames]; newNames[idx] = e.target.value; setPlayerNames(newNames); }}
                className="w-full bg-transparent outline-none font-bold text-xl text-slate-800 placeholder-slate-300 uppercase"
                placeholder="Nhập tên..."
                autoFocus={idx === 0}
              />
            </div>
          ))}
        </div>

        <div className="flex justify-between items-center pt-4 border-t border-slate-200">
          <button onClick={() => onNavigate(AppView.SETUP_MODE)} className="text-slate-500 font-bold hover:text-slate-800 flex items-center gap-2 transition-colors">
            &larr; Quay lại
          </button>

          <Button
            onClick={handleComplete}
            className={`px-10 py-4 rounded-xl font-black text-lg shadow-xl transition-all flex items-center gap-3 ${!areNamesValid ? 'opacity-50 cursor-not-allowed bg-slate-400 grayscale pointer-events-none' : 'bg-orange-600 hover:bg-orange-700 text-white transform hover:-translate-y-1'}`}
            disabled={!areNamesValid}
          >
            VÀO BÀN <Check size={22} strokeWidth={3} />
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full min-h-screen bg-slate-50 flex items-center justify-center p-4 md:p-8 relative">
      <div className="bg-white/50 backdrop-blur-sm absolute inset-0 z-0"></div>
      <div className="bg-white w-full max-w-5xl rounded-[2rem] shadow-2xl z-10 p-6 md:p-12 min-h-[650px] flex items-center justify-center border border-slate-100 relative">

        {/* Render STEP */}
        {currentStep === AppView.SETUP_MODE && renderModeStep()}
        {currentStep === AppView.SETUP_PLAYERS && renderPlayerStep()}

        {/* Fallback */}
        {![AppView.SETUP_MODE, AppView.SETUP_PLAYERS].includes(currentStep) && renderModeStep()}
      </div>
    </div>
  );
};