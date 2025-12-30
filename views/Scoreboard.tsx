import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MatchConfig, MatchState, MenuItem, CartItem, Order, TableStatus } from '../types'; 
import { 
  RefreshCw, Edit2, RotateCcw, CheckCircle2, Play, Utensils, ShoppingBag, Minus, Plus, X, Clock, PlusCircle, Trash2, QrCode, CreditCard, BellRing, Loader2, Settings2,
  Rewind, Gauge // <--- Đã thêm icon mới
} from 'lucide-react';
import { db } from '../firebase';
import { collection, addDoc, serverTimestamp, doc, onSnapshot, query, where, writeBatch, updateDoc, arrayUnion, deleteDoc } from 'firebase/firestore';
import { useScoreboardLogic } from '../hooks/useScoreboardLogic';

const BANK_CONFIG = {
  BANK_ID: 'MBBank',          
  ACCOUNT_NO: '0984444242',   
  ACCOUNT_NAME: 'LUONG QUANG VINH', 
  TEMPLATE: 'compact'         
};

interface ScoreboardProps {
  config: MatchConfig;
  initialState?: MatchState | null; 
  onExit: () => void;
  onReset: (config: MatchConfig) => void;
}

export const Scoreboard: React.FC<ScoreboardProps> = ({ config, initialState, onExit, onReset }) => {
  const [playerNames, setPlayerNames] = useState(config.players.map(p => p.name));

  // --- MUTE TOGGLE LOGIC ---
  const audioContextsRef = useRef<any[]>([]);
  const origMediaApiRef = useRef<{ Audio?: any; AudioContext?: any; webkitAudioContext?: any; play?: any; } | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try { return localStorage.getItem('scoreboard_muted') === '1'; } catch { return false; }
  });

  useEffect(() => {
    if (origMediaApiRef.current) return;
    const w = window as any;
    origMediaApiRef.current = { Audio: w.Audio, AudioContext: w.AudioContext, webkitAudioContext: w.webkitAudioContext, play: (HTMLMediaElement.prototype as any).play };
    (window as any).__SCOREBOARD_MUTED = isMuted;

    if (w.Audio) {
      const OrigAudio = w.Audio;
      const PatchedAudio = function(this: any, ...args: any[]) {
        const a = new OrigAudio(...args);
        try { const muted = (window as any).__SCOREBOARD_MUTED === true; a.muted = muted; if (muted) a.volume = 0; } catch {}
        return a;
      } as any;
      PatchedAudio.prototype = OrigAudio.prototype;
      w.Audio = PatchedAudio;
    }

    (HTMLMediaElement.prototype as any).play = function(...args: any[]) {
      try { const muted = (window as any).__SCOREBOARD_MUTED === true; (this as any).muted = muted; if (muted) (this as any).volume = 0; } catch {}
      return origMediaApiRef.current!.play.apply(this, args as any);
    };

    const patchCtx = (key: 'AudioContext' | 'webkitAudioContext') => {
      const Orig = w[key];
      if (!Orig) return;
      const Patched = function(this: any, ...args: any[]) {
        const ctx = new Orig(...args);
        try { audioContextsRef.current.push(ctx); if ((window as any).__SCOREBOARD_MUTED === true && typeof ctx.suspend === 'function') ctx.suspend(); } catch {}
        return ctx;
      } as any;
      Patched.prototype = Orig.prototype;
      w[key] = Patched;
    };
    patchCtx('AudioContext');
    patchCtx('webkitAudioContext');
  }, []);

  useEffect(() => {
    try { localStorage.setItem('scoreboard_muted', isMuted ? '1' : '0'); } catch {}
    (window as any).__SCOREBOARD_MUTED = isMuted;
    document.querySelectorAll<HTMLMediaElement>('audio,video').forEach((el) => { el.muted = isMuted; if (isMuted) el.volume = 0; else if (el.volume === 0) el.volume = 1; });
    audioContextsRef.current.forEach((ctx) => { try { if (isMuted && typeof ctx.suspend === 'function') ctx.suspend(); if (!isMuted && typeof ctx.resume === 'function') ctx.resume(); } catch {} });
  }, [isMuted]);

  // --- VIDEO / NVR CONTROL LOGIC ---
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  const handleRewind = (seconds: number) => {
    if (videoRef.current) {
      // Lui thời gian, đảm bảo không âm
      // Lưu ý: Việc lui được hay không phụ thuộc vào buffer của luồng stream NVR
      const newTime = Math.max(0, videoRef.current.currentTime - seconds);
      videoRef.current.currentTime = newTime;
    }
  };

  const toggleSlowMotion = () => {
    if (videoRef.current) {
      // Toggle giữa 0.5x và 1.0x
      const newSpeed = playbackSpeed === 1 ? 0.5 : 1;
      videoRef.current.playbackRate = newSpeed;
      setPlaybackSpeed(newSpeed);
    }
  };

  const [swapBalls, setSwapBalls] = useState(false);
  const [matchCount, setMatchCount] = useState(1);
  
  const game = useScoreboardLogic(config, onReset);
  const { state, setState, isMatchStarted, targetScore, setTargetScore, shotClock, setShotClock, timeFee, handleScore, startMatch, switchTurn, resetGameLocalState } = game;

  // --- SYNC ---
  useEffect(() => { if (initialState) { setState(initialState); if (config.players && config.players.length > 0) { setPlayerNames(config.players.map(p => p.name)); } } }, []);
  useEffect(() => { if (!config.tableId) return; const t = setTimeout(() => { updateDoc(doc(db, "tables", config.tableId), { matchData: state, currentStart: state.startTime ? new Date(state.startTime) : null }).catch(console.error); }, 2000); return () => clearTimeout(t); }, [state, config.tableId]);
  useEffect(() => { if (!config.tableId) return; const t = setTimeout(() => { const currentConfig = { ...config, targetScore, players: config.players.map((p, i) => ({ ...p, name: playerNames[i] })) }; updateDoc(doc(db, "tables", config.tableId), { currentConfig }).catch(console.error); }, 1000); return () => clearTimeout(t); }, [playerNames, targetScore, config.tableId]);

  // --- UI STATES ---
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [tempName, setTempName] = useState('');
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showNewGameOptions, setShowNewGameOptions] = useState(false); 
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);     
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [showOrderConfirmModal, setShowOrderConfirmModal] = useState(false); 
  const [showTargetModal, setShowTargetModal] = useState(!initialState);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [orderingPlayerIndex, setOrderingPlayerIndex] = useState<number>(0);
  const [isOrdering, setIsOrdering] = useState(false);
  const [isEditingTarget, setIsEditingTarget] = useState(false);
  const [isRequestingPayment, setIsRequestingPayment] = useState(false);
  const [isManagingOrders, setIsManagingOrders] = useState(false);
  
  const [paymentStatus, setPaymentStatus] = useState<'none' | 'waiting' | 'success'>('none');
  const [finalPaidAmount, setFinalPaidAmount] = useState(0);

  const isMatchFinished = targetScore > 0 && state.scores.some(score => score >= targetScore);

  // --- MENU & BILL LOGIC ---
  const currentMenuByPlayer = useMemo(() => {
      const groups: { [playerName: string]: { total: number; items: { name: string; quantity: number; price: number }[] } } = {};
      if (!Array.isArray(activeOrders)) return groups;
      activeOrders.forEach(order => {
          if (!order) return;
          if (order.items?.some(i => i.id && i.id.startsWith('match_'))) return;
          if (order.status === 'merged') return;
          const playerName = order.orderedBy || 'Khách';
          if (!groups[playerName]) { groups[playerName] = { total: 0, items: [] }; }
          groups[playerName].total += (Number(order.totalAmount) || 0);
          if(order.items) {
              order.items.forEach(i => {
                  const existingItem = groups[playerName].items.find(x => x.name === i.name && x.price === i.price);
                  if (existingItem) existingItem.quantity += i.quantity;
                  else groups[playerName].items.push({ name: i.name, quantity: i.quantity, price: i.price });
              });
          }
      });
      return groups;
  }, [activeOrders]);

  // --- HISTORY GROUPS ---
  const historyGroups = useMemo(() => {
      const groups: Record<string, { timeOrder?: Order, menuOrders: Order[], total: number }> = {};
      if (!Array.isArray(activeOrders)) return [];

      activeOrders.forEach(o => {
          if (o.status === 'merged') {
              const label = (o as any).matchLabel || 'Lịch sử';
              if (!groups[label]) groups[label] = { menuOrders: [], total: 0 };
              
              groups[label].total += (Number(o.totalAmount) || 0);

              if (o.items?.some(i => i.id?.startsWith('match_') || i.id?.startsWith('transfer_'))) {
                  groups[label].timeOrder = o;
              } else {
                  groups[label].menuOrders.push(o);
              }
          }
      });
      
      return Object.entries(groups)
        .map(([label, data]) => ({ label, ...data }))
        .sort((a,b) => {
            const tA = a.timeOrder?.createdAt?.seconds || 0;
            const tB = b.timeOrder?.createdAt?.seconds || 0;
            return tA - tB;
        });
  }, [activeOrders]);

  // Tự động phát hiện ván tiếp theo
  useEffect(() => {
      if (activeOrders.length > 0) {
          let max = 0;
          activeOrders.forEach(o => {
              const match = ((o as any).matchLabel || '').match(/Ván (\d+)/);
              if (match) max = Math.max(max, parseInt(match[1]));
          });
          if (max >= matchCount) setMatchCount(max + 1);
      }
  }, [activeOrders]);

  const currentMenuTotal = useMemo(() => Object.values(currentMenuByPlayer).reduce((sum, g) => sum + g.total, 0), [currentMenuByPlayer]);
  const dbSummaryOrders = useMemo(() => Array.isArray(activeOrders) ? activeOrders.filter(order => order?.items?.some(i => (i?.id || '').startsWith('match_') || (i?.id || '').startsWith('transfer_'))) : [], [activeOrders]);
  const dbTransferOrders = useMemo(() => dbSummaryOrders.filter(o => o.items?.some(i => (i?.id || '').startsWith('transfer_'))), [dbSummaryOrders]);
  
  const historyTotal = useMemo(() => {
      return activeOrders
        .filter(o => o.status === 'merged')
        .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
  }, [activeOrders]);

  const currentMatchTotal = timeFee + currentMenuTotal;
  const grandTotal = currentMatchTotal + historyTotal;

  useEffect(() => {
    if (grandTotal > 0) {
        setFinalPaidAmount(prev => {
             if (grandTotal >= prev) return grandTotal;
             const justTimeAndHistory = timeFee + historyTotal;
             const isJustTime = Math.abs(grandTotal - justTimeAndHistory) < 2000;
             const hadMenuBefore = (prev - justTimeAndHistory) > 5000;
             if (isJustTime && hadMenuBefore) {
                 return prev;
             }
             return grandTotal;
        });
    }
  }, [grandTotal, timeFee, historyTotal]);

  useEffect(() => { const q = query(collection(db, "products")); const u = onSnapshot(q, (s) => setMenuItems(s.docs.map(d => ({id:d.id, ...d.data()} as MenuItem)).filter(i => i && i.name && i.id))); return () => u(); }, []);
  useEffect(() => { if (!config.tableId) return; const q = query(collection(db, "orders"), where("tableId", "==", config.tableId)); const u = onSnapshot(q, (s) => setActiveOrders(s.docs.map(d => ({id:d.id, ...d.data()} as Order)).filter(o => o && o.status !== 'paid'))); return () => u(); }, [config.tableId]);

  useEffect(() => {
    if (!config.tableId) return;
    const unsubTable = onSnapshot(doc(db, "tables", config.tableId), (docSnap) => {
        if (docSnap.exists()) {
            const data = docSnap.data();
            
            if (paymentStatus === 'waiting' && data.status === TableStatus.AVAILABLE) {
                if (grandTotal > 0) setFinalPaidAmount(prev => Math.max(prev, grandTotal));
                setPaymentStatus('success');
                setTimeout(() => {
                    window.location.reload();
                }, 8000);
            }
            else if (data.status === TableStatus.AVAILABLE && paymentStatus === 'none' && !showInvoiceModal) {
                 if (grandTotal > 0) setFinalPaidAmount(prev => Math.max(prev, grandTotal));
                 setPaymentStatus('success'); 
                 setTimeout(() => {
                     window.location.reload();
                 }, 6000);
            }
        }
    });
    return () => unsubTable();
  }, [config.tableId, paymentStatus, showInvoiceModal, grandTotal]);

  const handleDeleteOrderItem = async (orderId: string, itemIdx: number) => {
      if(!window.confirm("Chắc chắn xóa món này?")) return;
      const order = activeOrders.find(o => o.id === orderId);
      if (!order || !order.items) return;
      const newItems = [...order.items];
      newItems.splice(itemIdx, 1);
      if (newItems.length === 0) {
          if(order.id) await deleteDoc(doc(db, 'orders', order.id));
      } else {
          const newTotal = newItems.reduce((s, i) => s + (Number(i.price)||0) * (Number(i.quantity)||0), 0);
          if(order.id) await updateDoc(doc(db, 'orders', order.id), { items: newItems, totalAmount: newTotal });
      }
  };

  const handleUpdateOrderItem = async (orderId: string, itemIdx: number, field: 'quantity'|'price', value: number) => {
      const order = activeOrders.find(o => o.id === orderId);
      if (!order || !order.items) return;
      const newItems = [...order.items];
      const item = { ...newItems[itemIdx] };
      if (field === 'quantity') item.quantity = Math.max(1, value);
      if (field === 'price') item.price = Math.max(0, value);
      newItems[itemIdx] = item;
      const newTotal = newItems.reduce((s, i) => s + (Number(i.price)||0) * (Number(i.quantity)||0), 0);
      if(order.id) await updateDoc(doc(db, 'orders', order.id), { items: newItems, totalAmount: newTotal });
  };

  const handlePlayerClick = (index: number) => { 
    if (isMatchFinished) return; 
    if (!isMatchStarted) {
        const newNames = [...playerNames];
        const cleanNames = newNames.map(n => n.replace(' - Depa', ''));
        cleanNames[index] = `${cleanNames[index]} - Depa`;
        setPlayerNames(cleanNames);
        startMatch(index, playerNames, setPlayerNames); 
        if (state.currentPlayerIndex !== index) switchTurn(index); 
        return; 
    }
    if (state.currentPlayerIndex !== index) switchTurn(index); 
    else { 
      if (state.isPaused) game.setState({...state, isPaused: false}); 
      else handleScore(1); 
    } 
  };

  const handleZoneTouch = (e: React.MouseEvent, delta: number, pIdx: number) => {
    e.stopPropagation();
    if (isMatchFinished) return;
    if (!isMatchStarted) { handlePlayerClick(pIdx); return; }
    if (state.currentPlayerIndex !== pIdx) { switchTurn(pIdx); return; }
    if (state.isPaused) { game.setState({...state, isPaused: false}); return; }
    handleScore(delta);
  };

  const handleQuickScore = (e: React.MouseEvent, delta: number, idx: number) => { e.stopPropagation(); if (isMatchFinished) return; startMatch(idx, playerNames, setPlayerNames); if (state.currentPlayerIndex === idx) handleScore(delta); else handlePlayerClick(idx); };
  const handleCenterClick = (e?: React.MouseEvent) => { e?.stopPropagation(); if(isMatchStarted && !isMatchFinished) { game.setState({...state, isPaused: true}); setShowInvoiceModal(true); } };
  const handleAddTime = (e: React.MouseEvent) => { e.stopPropagation(); if(isMatchStarted && !isMatchFinished) setShotClock(prev => prev + 40); };
  const handleOpenMenu = (e: React.MouseEvent, playerIndex: number) => { e.stopPropagation(); setOrderingPlayerIndex(playerIndex); setShowMenuModal(true); };
  const addToCart = (item: MenuItem) => { if (!item || !item.id) return; setCart(prev => { const existing = prev.find(i => i.id === item.id); if (existing) return prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i); return [...prev, { ...item, quantity: 1 }]; }); };
  const removeFromCart = (itemId: string) => setCart(prev => prev.filter(i => i.id !== itemId));
  const updateQuantity = (itemId: string, delta: number) => setCart(prev => prev.map(item => item.id === itemId ? { ...item, quantity: Math.max(1, item.quantity + delta) } : item));
  const handlePreSubmitOrder = () => { if (cart.length === 0) return; setShowOrderConfirmModal(true); };
  const handleRealSubmitOrder = async () => { setShowOrderConfirmModal(false); setIsOrdering(true); try { const orderName = (playerNames[orderingPlayerIndex] || 'Khách').replace(' - Depa', ''); const safeTotal = cart.reduce((sum, item) => sum + (Number(item.price)||0) * (Number(item.quantity)||1), 0); await addDoc(collection(db, "orders"), { tableId: config.tableId, tableName: config.tableName, items: cart.map(i => ({ id: i.id || 'unknown', name: i.name || 'Món lạ', price: (Number(i.price)||0), quantity: (Number(i.quantity)||1) })), totalAmount: safeTotal, status: 'pending', orderedBy: orderName, createdAt: serverTimestamp() }); setCart([]); setShowMenuModal(false); } catch (e) { console.error(e); } finally { setIsOrdering(false); } };
  const handleSaveName = (e?: React.FormEvent) => { e?.preventDefault(); if (editingIndex !== null && tempName.trim()) { setPlayerNames(prev => { const updated = [...prev]; updated[editingIndex] = tempName.trim(); return updated; }); setShowEditModal(false); } };
  const confirmFinishMatch = () => { setShowFinishModal(false); onExit(); };
  const handleRequestNewGame = () => setShowNewGameOptions(true);
  const handleOptionPay = () => { setShowNewGameOptions(false); setShowInvoiceModal(true); };
  
  const handleOptionAccumulate = async () => { 
      if (!Array.isArray(activeOrders)) return; 
      setShowNewGameOptions(false); 
      setIsOrdering(true); 
      try { 
          const total = currentMatchTotal; 
          await addDoc(collection(db, "orders"), { 
              tableId: config.tableId, tableName: config.tableName, 
              items: [{id: `match_${matchCount}`, name: `Ván ${matchCount}`, price: total, quantity: 1}], 
              totalAmount: total, status: 'pending', note: `Cộng dồn Ván ${matchCount}`, createdAt: serverTimestamp() 
          }); 
          
          const batch = writeBatch(db); 
          activeOrders.forEach(o => { 
              if (!o.items?.some(i => i.id && i.id.startsWith('match_')) && o.status === 'pending') { 
                  if(o.id) batch.update(doc(db, "orders", o.id), { status: 'merged', matchLabel: `Ván ${matchCount}` }); 
              } 
          }); 
          await batch.commit(); 
          
          if(config.tableId) await updateDoc(doc(db, "tables", config.tableId), { currentStart: serverTimestamp() }); 
          
          resetGameLocalState(config.players.map(p=>p.name), setPlayerNames); 
      } catch(e) { console.error(e); } finally { setIsOrdering(false); } 
  };

  const confirmPayAndNewGame = async () => { 
    if (!config.tableId) return;
    setIsOrdering(true); 
    try { 
        setFinalPaidAmount(grandTotal); 
        await updateDoc(doc(db, "tables", config.tableId), {
            paymentRequests: arrayUnion({
                playerName: 'KHÁCH XÁC NHẬN ĐÃ CK/TIỀN MẶT',
                amount: grandTotal,
                requestedAt: new Date().toISOString(),
                type: 'full_confirm'
            })
        });
        (window as any).__IS_WAITING_PAYMENT = true;
        setPaymentStatus('waiting'); 
        setShowInvoiceModal(false);  
    } catch(e) { 
        console.error(e); 
        alert('Lỗi kết nối, vui lòng thử lại hoặc gọi nhân viên!');
    } finally { 
        setIsOrdering(false); 
    } 
  };

  const handleCallPayment = async () => {
    if (!config.tableId) return;
    setIsRequestingPayment(true);
    try {
      await updateDoc(doc(db, 'tables', config.tableId), {
        paymentRequests: arrayUnion({
          playerName: 'KHÁCH GỌI', 
          requestedAt: new Date().toISOString()
        })
      });
      setTimeout(() => setIsRequestingPayment(false), 3000);
    } catch (e) {
      console.error(e);
      setIsRequestingPayment(false);
    }
  };

  const formatClock = (ts: number) => ts ? new Date(ts).toLocaleTimeString('vi-VN', {hour:'2-digit', minute:'2-digit'}) : '--:--';
  const isP1Orange = swapBalls; const isP2Orange = !swapBalls;
  const getContainerClass = (isO: boolean, isA: boolean) => isO ? (isA ? 'bg-orange-500' : 'bg-orange-600 hover:bg-orange-400') : (isA ? 'bg-white' : 'bg-gray-100 hover:bg-gray-50');
  const getHeaderClass = (isO: boolean) => isO ? 'bg-black/20 text-white border-white/20' : 'bg-gray-200 text-black border-gray-300';
  const getTextClass = (isO: boolean) => isO ? 'text-white' : 'text-black';
  const getQuickBtnClass = (isO: boolean) => isO ? 'bg-black/20 hover:bg-black/30 text-white border-white/10' : 'bg-white hover:bg-gray-50 text-black border-gray-200';
  const getActiveBorder = (isO: boolean) => isO ? 'border-yellow-400' : 'border-red-600';
  const renderBall = (isO: boolean) => ( <div className={`w-[clamp(3rem,8vw,5rem)] h-[clamp(3rem,8vw,5rem)] rounded-full bg-gradient-to-br shadow relative flex items-center justify-center border ${isO ? 'from-yellow-300 via-amber-400 to-amber-600 border-amber-300/30' : 'from-white via-gray-100 to-gray-400 border-gray-200'}`}><div className="w-2 h-2 bg-red-600 rotate-45 absolute top-3 right-3 opacity-20"></div></div> );
  const renderHistory = (idx: number, isO: boolean, align: 'left'|'right') => {
      const history = []; for(let i=1; i<=state.innings; i++) history.push({inning: i, points: 0}); state.history.forEach(h => { if(h.playerIndex===idx) history[h.inning-1].points += h.points; });
      return ( <div className={`absolute top-0 bottom-0 ${align==='left'?'left-0':'right-0'} w-[clamp(2.5rem,5vw,4rem)] z-20 py-2 flex flex-col items-center bg-transparent ${align==='left'?'border-r':'border-l'} border-black/5 pointer-events-none`}><div className="flex-1 w-full overflow-hidden flex flex-col items-center gap-1 pt-[clamp(3rem,10vh,5rem)] pb-4 opacity-70">{history.sort((a,b)=>b.inning-a.inning).map(h=>(<div key={h.inning} className="flex flex-col items-center justify-center w-full shrink-0"><span className={`text-[9px] font-bold uppercase ${h.inning===state.innings ? (isO?'text-white':'text-black') : (isO?'text-white/60':'text-gray-400')}`}>L{h.inning}</span><span className={`text-xl font-black leading-none ${h.points>0 ? (isO?'text-yellow-300':'text-blue-600') : (isO?'text-white/60':'text-gray-400')}`}>{h.points}</span></div>))}</div></div> );
  };

  return (
    <div className="w-screen h-screen bg-gray-950 flex flex-col overflow-hidden select-none relative">
      <style>{`@keyframes zoomLoop {0%{transform:scale(1)}50%{transform:scale(1.1)}100%{transform:scale(1)}} .animate-zoom-loop{animation:zoomLoop 1.5s infinite ease-in-out} @keyframes colorChange{0%{color:#dc2626}33%{color:#facc15}66%{color:#ea580c}100%{color:#dc2626}} .animate-color-change{animation:colorChange 1s infinite linear}`}</style>
      
      {/* MAIN CONTAINER */}
      <div className="flex-1 flex flex-row overflow-hidden h-full">
        {/* --- LEFT PLAYER (P1) --- */}
        <div className={`flex-1 flex flex-col border-r-4 border-gray-800 relative transition-colors duration-300 cursor-pointer min-w-0 ${getContainerClass(isP1Orange, state.currentPlayerIndex===0)}`}>
           <div className={`h-[10%] min-h-[50px] px-2 flex justify-between items-center font-bold border-b ${getHeaderClass(isP1Orange)}`}>
               <div className="flex items-center w-full pl-[clamp(2.5rem,5vw,4rem)] min-w-0">
                   <button onClick={(e)=>{e.stopPropagation(); setShowEditModal(true); setEditingIndex(0); setTempName(playerNames[0])}} className="shrink-0 p-2 rounded hover:bg-white/10 active:bg-white/20"><Edit2 size={18}/></button>
                   <div className="flex-1 min-w-0 flex justify-center px-2">
                     <span className="font-black uppercase truncate whitespace-nowrap block max-w-full text-center" style={{fontSize: 'clamp(1rem, 2.5vw, 2.5rem)'}}>
                       {playerNames[0]}
                     </span>
                   </div>
               </div>
           </div>
           <div className={`flex p-1 gap-1 border-b pl-[clamp(3rem,5vw,4.5rem)] h-[8%] min-h-[40px] ${isP1Orange?'bg-black/10':'bg-gray-100'}`}>{[-1,2,3,5].map(p=><button key={p} onClick={(e)=>handleQuickScore(e,p,0)} className={`flex-1 font-black text-lg md:text-2xl rounded shadow-sm border ${getQuickBtnClass(isP1Orange)}`}>{p>0?`+${p}`:p}</button>)}</div>
           <div className="flex-1 flex items-center justify-center relative min-h-0">
               <div className="absolute left-0 top-0 bottom-0 w-1/2 z-30 cursor-pointer active:bg-black/5" onClick={(e) => handleZoneTouch(e, -1, 0)}></div>
               <div className="absolute right-0 top-0 bottom-0 w-1/2 z-30 cursor-pointer active:bg-black/5" onClick={(e) => handleZoneTouch(e, 1, 0)}></div>
               {renderHistory(0, isP1Orange, 'left')}
               {!isMatchStarted && ( <div className="absolute inset-0 flex items-center justify-center bg-black/40 z-30 animate-pulse pointer-events-none"><span className="text-white font-black text-xl md:text-3xl uppercase border-4 border-white px-8 py-3 rounded-full shadow-lg">Chạm để bắt đầu</span></div> )}
               <div className={`font-bold leading-none select-none z-10 pl-[clamp(2.5rem,5vw,4rem)] pointer-events-none ${getTextClass(isP1Orange)}`} style={{fontSize: 'clamp(6rem, 25vw, 22rem)'}}>{state.scores[0]}</div>
               {targetScore > 0 && state.scores[0] >= targetScore && (
                 <div className="absolute top-6 left-0 right-0 flex justify-center z-50 pointer-events-none pl-[clamp(2.5rem,5vw,4rem)]">
                   <div className="animate-zoom-loop bg-white/95 px-6 py-2 rounded-2xl shadow-xl border-4 border-red-500"><span className="text-3xl md:text-6xl font-black uppercase tracking-widest animate-color-change">THẮNG!</span></div>
                 </div>
               )}
               {state.currentPlayerIndex===0 && <div className={`absolute inset-0 border-[clamp(8px,1.5vw,16px)] pointer-events-none z-10 ${getActiveBorder(isP1Orange)}`}></div>}
               <div className="absolute bottom-4 right-4 z-40 flex items-center gap-2 md:gap-4">
                  <div className={`flex items-center gap-3 px-3 py-1.5 rounded-full border shadow-sm whitespace-nowrap ${isP1Orange ? 'bg-black/55 text-white border-white/20' : 'bg-white/90 text-black border-gray-200'}`}>
                    <span className="font-mono font-black" style={{fontSize: 'clamp(0.8rem, 1.5vw, 1.5rem)'}}>AVG {state.averages[0].toFixed(1)}</span>
                    <span className="font-mono font-black border-l border-current pl-3" style={{fontSize: 'clamp(0.8rem, 1.5vw, 1.5rem)'}}>HR {state.highRuns[0]}</span>
                    <span className="font-black uppercase opacity-80 border-l border-current pl-3 hidden sm:inline" style={{fontSize: 'clamp(0.7rem, 1.2vw, 1rem)'}}>Lượt {state.innings}</span>
                  </div>
                  <button onClick={(e)=>handleOpenMenu(e,0)} className="relative group hover:scale-105 active:scale-95 transition-transform">
                    {renderBall(isP1Orange)}
                    <div className="absolute inset-0 flex items-center justify-center"><Utensils className={`w-1/2 h-1/2 drop-shadow-md ${isP1Orange?'text-orange-900 opacity-70':'text-gray-600 opacity-60'}`}/></div>
                  </button>
               </div>
            </div>
        </div>

        {/* --- CENTER CONTROL --- */}
        <div className="w-[40%] min-w-[320px] max-w-[650px] bg-gray-900 flex flex-col border-l border-r border-gray-800 z-20 h-full">
            <div className="h-[12%] min-h-[70px] relative flex items-center justify-center bg-gray-800 border-b border-gray-700 shrink-0 px-2">
                <div className="absolute left-2 flex gap-2 h-full items-center py-2">
                  <button onClick={handleRequestNewGame} className="h-full px-2 bg-gray-700 hover:bg-blue-600 text-white rounded-lg flex flex-col items-center justify-center gap-1 active:scale-95 transition-all shadow-md border border-white/5"><RotateCcw size={16}/><span className="text-[10px] font-black uppercase leading-none">Ván Mới</span></button>
                  <button onClick={handleCallPayment} disabled={isRequestingPayment} className={`h-full px-3 ${isRequestingPayment ? 'bg-red-800 cursor-not-allowed' : 'bg-red-600 hover:bg-red-500'} text-white rounded-lg flex flex-col items-center justify-center gap-1 active:scale-95 transition-all shadow-md border border-white/10`}>
                    <BellRing size={16} className={isRequestingPayment ? 'animate-bounce' : ''} fill="currentColor"/>
                    <span className="text-[10px] font-black uppercase leading-none">{isRequestingPayment ? 'Đang gọi...' : 'Gọi TT'}</span>
                  </button>
                  <button onClick={() => setIsMuted(v => !v)} className="h-full w-8 bg-gray-700 hover:bg-gray-600 text-white rounded-lg flex items-center justify-center shadow-md border border-white/5" title="Âm thanh">{isMuted ? '🔇' : '🔊'}</button>
                </div>
                <div className="px-6 py-1 bg-gray-950 rounded-xl border-2 border-gray-600 flex items-center justify-center cursor-pointer shadow-inner" onDoubleClick={()=>setIsEditingTarget(true)}>
                    {isEditingTarget ? <input autoFocus type="number" value={targetScore} onChange={e=>setTargetScore(Number(e.target.value))} onBlur={()=>setIsEditingTarget(false)} className="w-24 bg-transparent text-center text-orange-500 font-black outline-none" style={{fontSize: 'clamp(1.5rem, 3vw, 3rem)'}}/> : <span className="font-black text-white" style={{fontSize: 'clamp(2rem, 4vw, 3.5rem)'}}>{targetScore}</span>}
                </div>
                <button onClick={()=>setSwapBalls(!swapBalls)} className="absolute right-2 h-full py-2 px-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg flex flex-col items-center justify-center gap-1 active:scale-95 transition-all shadow-md border border-white/5"><RefreshCw size={16}/><span className="text-[10px] font-black uppercase leading-none">Đổi Bên</span></button>
            </div>
            
            {/* VIDEO PLAYER CHO NVR */}
            <div className="aspect-video bg-black relative shrink-1 min-h-[100px] border-b border-gray-700 overflow-hidden group">
                {config.cameraUrl ? (
                    <video 
                      ref={videoRef}
                      src={config.cameraUrl} 
                      className="w-full h-full object-contain" 
                      autoPlay 
                      muted 
                      playsInline
                      loop
                      controls={false}
                      onError={(e) => console.error("Video Error - Kiểm tra định dạng luồng camera", e)}
                    />
                ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gray-800">
                        <span className="text-gray-500">No Signal</span>
                    </div>
                )}
                
                <span className="absolute top-2 right-2 bg-red-600 text-white text-[10px] px-2 py-0.5 font-bold rounded shadow animate-pulse z-10 pointer-events-none">
                    {playbackSpeed < 1 ? 'SLOW 0.5x' : 'LIVE'}
                </span>

                {/* OVERLAY CONTROLS (Hiển thị khi hover) */}
                <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/80 to-transparent flex justify-center items-center gap-4 opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-20">
                    {/* Nút Lui 20s */}
                    <button 
                        onClick={(e) => { e.stopPropagation(); handleRewind(20); }}
                        className="flex flex-col items-center justify-center text-white hover:text-orange-400 active:scale-95 transition-all"
                        title="Lui 20 giây"
                    >
                        <div className="relative">
                            <Rewind size={20} />
                            <span className="absolute -top-1 -right-2 text-[8px] font-black bg-gray-700 px-0.5 rounded border border-gray-500 shadow">20</span>
                        </div>
                    </button>

                    {/* Nút Lui 10s */}
                    <button 
                        onClick={(e) => { e.stopPropagation(); handleRewind(10); }}
                        className="flex flex-col items-center justify-center text-white hover:text-orange-400 active:scale-95 transition-all"
                        title="Lui 10 giây"
                    >
                        <div className="relative">
                            <Rewind size={24} />
                            <span className="absolute -top-1 -right-2 text-[9px] font-black bg-gray-700 px-0.5 rounded border border-gray-500 shadow">10</span>
                        </div>
                    </button>

                    {/* Nút Tốc độ chậm */}
                    <button 
                        onClick={(e) => { e.stopPropagation(); toggleSlowMotion(); }}
                        className={`flex items-center gap-1 px-2 py-1 rounded border shadow transition-all ${playbackSpeed === 0.5 ? 'bg-orange-600 border-orange-400 text-white' : 'bg-white/10 border-white/20 text-white hover:bg-white/20'}`}
                        title="Tốc độ 0.5x"
                    >
                        <Gauge size={18} />
                        <span className="text-[10px] font-bold w-6">{playbackSpeed}x</span>
                    </button>
                </div>
            </div>
            
            {/* Bill / Orders */}
            <div onClick={handleCenterClick} className="flex-1 min-h-0 bg-gray-800/50 p-2 overflow-y-auto custom-scrollbar relative group hover:bg-gray-800 transition-colors cursor-pointer border-b border-gray-700">
                <div className="flex justify-between items-center mb-2 pb-1 border-b border-gray-700/50 text-xs uppercase font-bold text-gray-500 sticky top-0 bg-gray-900/90 p-1 z-10 backdrop-blur-sm">
                    <span className="flex items-center gap-1"><Clock size={12}/> {config.tableName}</span>
                    <span className="font-mono text-white">{formatClock(state.startTime || Date.now())}</span>
                </div>
                <div className="space-y-2 pb-2">
                    
                    {/* HIỂN THỊ LỊCH SỬ TỪ DB */}
                    {historyGroups.map(g => (
                        <div key={g.label} className="text-sm text-gray-300 bg-black/20 p-1.5 rounded border-l-2 border-blue-500">
                            <div className="flex justify-between font-bold text-blue-400 mb-1">
                                <span>{g.label}</span>
                                <span className="text-white">{g.total.toLocaleString()}</span>
                            </div>
                            {/* Hiển thị chi tiết menu của ván cũ */}
                            {g.menuOrders.map(o => (
                                o.items?.map((i: any, idx: number) => (
                                    <div key={`${o.id}_${idx}`} className="flex justify-between pl-2 text-xs text-gray-400">
                                        <span>{i.name} <span className="text-gray-500">x{i.quantity}</span></span>
                                        <span>{(i.price * i.quantity).toLocaleString()}</span>
                                    </div>
                                ))
                            ))}
                        </div>
                    ))}

                    {/* HIỂN THỊ MENU HIỆN TẠI (Đang gọi) */}
                    {Object.keys(currentMenuByPlayer).map(p => (
                        <div key={p} className="text-xs text-gray-400 bg-white/5 p-1.5 rounded">
                            <div className="font-bold text-orange-400 uppercase mb-0.5">{p}</div>
                            {currentMenuByPlayer[p].items.map(i => <div key={i.name} className="flex justify-between pl-1"><span>{i.name} <span className="text-gray-500">x{i.quantity}</span></span><span className="text-gray-200">{(i.price*i.quantity).toLocaleString()}</span></div>)}
                        </div>
                    ))}
                    <div className="flex justify-between text-sm p-1.5 text-emerald-400 font-bold border-t border-white/10 mt-1"><span>Tiền giờ ({Math.floor(timeFee/1000)}k)</span><span>{timeFee.toLocaleString()}</span></div>
                </div>
                <div className="sticky bottom-0 bg-gray-900/95 p-2 border-t border-white/10 backdrop-blur flex justify-between items-center text-lg mt-auto shadow-2xl">
                    <span className="text-gray-400 font-bold text-sm">TẠM TÍNH</span>
                    <span className="text-green-400 font-black text-xl">{grandTotal.toLocaleString()}</span>
                </div>
                {state.isPaused && !showInvoiceModal && <div className="absolute inset-0 bg-black/60 flex items-center justify-center backdrop-blur-sm z-20"><span className="text-yellow-400 font-bold text-xl border-2 border-yellow-400 px-6 py-2 rounded animate-pulse">ĐÃ DỪNG</span></div>}
            </div>
            
            <div className="h-[18%] min-h-[90px] bg-gray-800 p-2 shrink-0 flex flex-col justify-center shadow-[0_-5px_15px_rgba(0,0,0,0.3)] z-30">
                <div className="flex justify-between items-end mb-1">
                    <span className="text-[10px] text-gray-500 font-black uppercase">SHOT CLOCK</span>
                    <div className="flex items-baseline gap-1">
                        <span className={`text-4xl font-black font-mono leading-none ${shotClock === 0 ? 'text-red-500 animate-pulse' : 'text-white'}`}>{shotClock}</span>
                        <span className="text-xs text-gray-500 font-bold">s</span>
                    </div>
                    <button onClick={handleAddTime} className="bg-blue-600 hover:bg-blue-500 active:scale-95 text-white px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1"><PlusCircle size={12}/> +40s</button>
                </div>
                <div className="h-10 w-full flex bg-gray-950 rounded-sm overflow-hidden border border-gray-700">
                    <div className="h-full transition-all duration-300 ease-linear" style={{width: `${Math.min(100, (shotClock/40)*100)}%`, backgroundColor: shotClock > 20 ? '#10b981' : shotClock > 10 ? '#facc15' : '#dc2626'}}></div>
                </div>
            </div>
        </div>

        {/* --- RIGHT PLAYER (P2) --- */}
        <div className={`flex-1 flex flex-col border-l-4 border-gray-800 relative transition-colors duration-300 cursor-pointer min-w-0 ${getContainerClass(isP2Orange, state.currentPlayerIndex===1)}`}>
           <div className={`h-[10%] min-h-[50px] px-2 flex justify-between items-center font-bold border-b ${getHeaderClass(isP2Orange)}`}>
               <div className="flex items-center w-full pr-[clamp(2.5rem,5vw,4rem)] min-w-0 justify-end">
                   <div className="flex-1 min-w-0 flex justify-center px-2">
                     <span className="font-black uppercase truncate whitespace-nowrap block max-w-full text-center" style={{fontSize: 'clamp(1rem, 2.5vw, 2.5rem)'}}>
                       {playerNames[1]}
                     </span>
                   </div>
                   <button onClick={(e)=>{e.stopPropagation(); setShowEditModal(true); setEditingIndex(1); setTempName(playerNames[1])}} className="shrink-0 p-2 rounded hover:bg-black/10 active:bg-black/20"><Edit2 size={18}/></button>
               </div>
           </div>
           <div className={`flex p-1 gap-1 border-b pr-[clamp(3rem,5vw,4.5rem)] h-[8%] min-h-[40px] ${isP2Orange?'bg-black/10':'bg-gray-100'}`}>{[-1,2,3,5].map(p=><button key={p} onClick={(e)=>handleQuickScore(e,p,1)} className={`flex-1 font-black text-lg md:text-2xl rounded shadow-sm border ${getQuickBtnClass(isP2Orange)}`}>{p>0?`+${p}`:p}</button>)}</div>
           <div className="flex-1 flex items-center justify-center relative min-h-0">
                <div className="absolute left-0 top-0 bottom-0 w-1/2 z-30 cursor-pointer active:bg-black/5" onClick={(e) => handleZoneTouch(e, -1, 1)}></div>
                <div className="absolute right-0 top-0 bottom-0 w-1/2 z-30 cursor-pointer active:bg-black/5" onClick={(e) => handleZoneTouch(e, 1, 1)}></div>
                {renderHistory(1, isP2Orange, 'right')}
                 {!isMatchStarted && ( <div className="absolute inset-0 flex items-center justify-center bg-black/40 z-30 animate-pulse pointer-events-none"><span className="text-white font-black text-xl md:text-3xl uppercase border-4 border-white px-8 py-3 rounded-full shadow-lg">Chạm để bắt đầu</span></div> )}
                <div className={`font-bold leading-none select-none z-10 pr-[clamp(2.5rem,5vw,4rem)] pointer-events-none ${getTextClass(isP2Orange)}`} style={{fontSize: 'clamp(6rem, 25vw, 22rem)'}}>{state.scores[1]}</div>
                {targetScore > 0 && state.scores[1] >= targetScore && (
                  <div className="absolute top-6 left-0 right-0 flex justify-center z-50 pointer-events-none pr-[clamp(2.5rem,5vw,4rem)]">
                    <div className="animate-zoom-loop bg-white/95 px-6 py-2 rounded-2xl shadow-xl border-4 border-red-500"><span className="text-3xl md:text-6xl font-black uppercase tracking-widest animate-color-change">THẮNG!</span></div>
                  </div>
                )}
                {state.currentPlayerIndex===1 && <div className={`absolute inset-0 border-[clamp(8px,1.5vw,16px)] pointer-events-none z-10 ${getActiveBorder(isP2Orange)}`}></div>}
                <div className="absolute bottom-4 left-4 z-40 flex items-center gap-2 md:gap-4">
                  <button onClick={(e)=>handleOpenMenu(e,1)} className="relative group hover:scale-105 active:scale-95 transition-transform">
                    {renderBall(isP2Orange)}
                    <div className="absolute inset-0 flex items-center justify-center"><Utensils className={`w-1/2 h-1/2 drop-shadow-md ${isP2Orange?'text-orange-900 opacity-70':'text-gray-600 opacity-60'}`}/></div>
                  </button>
                  <div className={`flex items-center gap-3 px-3 py-1.5 rounded-full border shadow-sm whitespace-nowrap ${isP2Orange ? 'bg-black/55 text-white border-white/20' : 'bg-white/90 text-black border-gray-200'}`}>
                    <span className="font-mono font-black" style={{fontSize: 'clamp(0.8rem, 1.5vw, 1.5rem)'}}>AVG {state.averages[1].toFixed(1)}</span>
                    <span className="font-mono font-black border-l border-current pl-3" style={{fontSize: 'clamp(0.8rem, 1.5vw, 1.5rem)'}}>HR {state.highRuns[1]}</span>
                    <span className="font-black uppercase opacity-80 border-l border-current pl-3 hidden sm:inline" style={{fontSize: 'clamp(0.7rem, 1.2vw, 1rem)'}}>Lượt {state.innings}</span>
                  </div>
                </div>
            </div>
        </div>
      </div>
      
      {/* --- MODALS --- */}
      {paymentStatus === 'waiting' && (
        <div className="fixed inset-0 bg-black/95 z-[999] flex flex-col items-center justify-center animate-fade-in px-4 text-center">
            <Loader2 size={80} className="text-orange-500 animate-spin mb-6" />
            <h2 className="text-4xl font-black text-white uppercase mb-4 tracking-wider">Đang chờ xác nhận...</h2>
            <p className="text-xl text-gray-400 font-bold mb-8 max-w-lg">Vui lòng đợi giây lát, nhân viên sẽ kiểm tra và xác nhận giao dịch của bạn.</p>
            <div className="bg-white/10 px-8 py-4 rounded-xl border border-white/20">
                <p className="text-sm text-gray-400 uppercase font-bold mb-1">Số tiền đã xác nhận</p>
                <p className="text-3xl font-black text-orange-400">{finalPaidAmount.toLocaleString()}đ</p>
            </div>
        </div>
      )}

      {paymentStatus === 'success' && (
        <div className="fixed inset-0 bg-green-600 z-[999] flex flex-col items-center justify-center animate-fade-in px-4 text-center">
             <div className="bg-white p-4 rounded-full mb-6 shadow-2xl animate-bounce-in">
                 <CheckCircle2 size={80} className="text-green-600" />
             </div>
             <h2 className="text-4xl md:text-5xl font-black text-white uppercase mb-6 tracking-wide drop-shadow-lg">Thanh toán thành công!</h2>
             <p className="text-2xl md:text-3xl text-white/90 font-bold mb-8 max-w-4xl leading-relaxed">
                 Quý khách đã thanh toán số tiền <span className="text-yellow-300 bg-black/20 px-2 rounded underline decoration-yellow-300">{finalPaidAmount.toLocaleString()}đ</span>.
             </p>
             <p className="text-xl text-white/70 font-bold uppercase tracking-widest border-t border-white/30 pt-4">Cám ơn & Hẹn gặp lại!</p>
             <p className="text-sm text-white/50 mt-12 font-mono">Màn hình sẽ tự động đóng sau vài giây...</p>
        </div>
      )}

      {showEditModal && <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4"><div className="bg-white text-slate-800 p-6 rounded-2xl w-96 shadow-2xl animate-fade-in"><h3 className="font-black text-xl mb-4 text-center uppercase">Đổi tên</h3><input value={tempName} onChange={e=>setTempName(e.target.value)} autoFocus className="border-2 border-gray-300 p-3 w-full mb-6 rounded-xl text-center text-lg font-bold uppercase focus:border-blue-500 outline-none"/><div className="flex gap-3"><button onClick={()=>setShowEditModal(false)} className="flex-1 bg-gray-200 hover:bg-gray-300 py-3 rounded-xl font-bold">Hủy</button><button onClick={handleSaveName} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold shadow-lg">Lưu</button></div></div></div>}
      {showFinishModal && ( <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4"><div className="bg-white text-slate-800 p-6 rounded-2xl w-96 shadow-2xl"><h3 className="font-black text-xl mb-4 text-center uppercase">Thoát Trận?</h3><p className="text-center text-gray-600 mb-6 font-medium">Bạn có muốn kết thúc trận đấu và quay về màn hình chính?</p><div className="flex gap-3"><button onClick={() => setShowFinishModal(false)} className="flex-1 bg-gray-200 py-3 rounded-xl font-bold">Hủy</button><button onClick={confirmFinishMatch} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold shadow-lg hover:bg-red-700">Thoát</button></div></div></div> )}
      {showMenuModal && (<div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[90] p-4 backdrop-blur-sm"><div className="bg-white text-slate-800 p-4 md:p-6 rounded-2xl w-full max-w-5xl h-[85vh] flex flex-col shadow-2xl"><div className="flex justify-between items-center mb-4 pb-2 border-b"><h3 className="font-black text-2xl uppercase">Menu <span className="text-blue-600">• {playerNames[orderingPlayerIndex]}</span></h3><button onClick={() => setShowMenuModal(false)} className="bg-gray-100 p-2 rounded-full hover:bg-gray-200"><X size={24}/></button></div><div className="flex-1 flex flex-col lg:flex-row overflow-hidden gap-4"><div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">{(menuItems || []).map(item => { if (!item) return null; return ( <div key={item.id} className="flex justify-between items-center border border-gray-200 p-3 rounded-xl shadow-sm hover:border-blue-400 transition-all bg-white"><div><p className="font-bold text-gray-800 text-lg">{item.name || 'Món'}</p><p className="text-sm text-gray-500 font-bold">{(Number(item.price) || 0).toLocaleString()}đ</p></div><button onClick={() => addToCart(item)} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1 hover:bg-blue-700 active:scale-95 shadow"><Plus size={18}/> Thêm</button></div> ); })}</div><div className="w-full lg:w-96 bg-gray-50 p-4 rounded-xl flex flex-col border border-gray-200 shrink-0 h-[40vh] lg:h-auto"><h4 className="font-black text-lg mb-3 border-b pb-2 flex items-center gap-2 text-gray-700"><ShoppingBag size={20}/> Giỏ hàng ({cart.reduce((s,i)=>s+i.quantity,0)})</h4><div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar pr-1">{cart.length === 0 ? ( <div className="h-full flex flex-col items-center justify-center text-gray-400 opacity-50"><ShoppingBag size={48} className="mb-2"/>Trống</div> ) : ( cart.map(item => ( <div key={item.id} className="flex items-center justify-between p-2 bg-white rounded-lg shadow-sm border border-gray-200"><div className="flex-1 pr-2"><p className="font-bold text-sm leading-tight text-gray-800">{item.name}</p><p className="text-xs text-blue-600 font-bold">{((Number(item.price) || 0) * (Number(item.quantity) || 1)).toLocaleString()}đ</p></div><div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1"><button onClick={() => updateQuantity(item.id, -1)} className="w-7 h-7 flex items-center justify-center bg-white rounded shadow text-red-500 hover:bg-red-50 disabled:opacity-50" disabled={item.quantity <= 1}><Minus size={14}/></button><span className="font-black w-6 text-center text-sm">{item.quantity}</span><button onClick={() => updateQuantity(item.id, 1)} className="w-7 h-7 flex items-center justify-center bg-white rounded shadow text-green-600 hover:bg-green-50"><Plus size={14}/></button></div><button onClick={() => removeFromCart(item.id)} className="ml-1 text-gray-400 hover:text-red-500 p-1"><Trash2 size={16}/></button></div> )) )}</div><div className="mt-4 pt-4 border-t border-gray-300"><div className="flex justify-between items-center text-xl font-black mb-3"><span className="text-gray-600">TỔNG:</span><span className="text-orange-600">{cart.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0).toLocaleString()}đ</span></div><button onClick={handlePreSubmitOrder} disabled={cart.length === 0 || isOrdering} className="w-full bg-gradient-to-r from-green-600 to-emerald-600 text-white py-4 rounded-xl font-black flex items-center justify-center gap-2 hover:from-green-500 hover:to-emerald-500 disabled:opacity-50 shadow-lg active:scale-95 transition-all uppercase tracking-wide">{isOrdering ? 'Đang gửi...' : <><CheckCircle2 size={22}/> Gửi Bếp</>}</button></div></div></div></div></div>)}
      {showOrderConfirmModal && (<div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4"><div className="bg-white text-slate-800 p-6 rounded-2xl w-80 text-center shadow-2xl"><h4 className="font-black text-xl mb-3 uppercase">Xác nhận?</h4><p className="text-gray-600 mb-6 font-medium">Món sẽ được gửi xuống bếp.</p><div className="flex gap-3"><button onClick={() => setShowOrderConfirmModal(false)} className="flex-1 bg-gray-200 py-3 rounded-xl font-bold text-gray-600 hover:bg-gray-300">Hủy</button><button onClick={handleRealSubmitOrder} className="flex-1 bg-blue-600 text-white py-3 rounded-lg font-bold shadow-lg hover:bg-blue-700">Gửi ngay</button></div></div></div>)}
      {showNewGameOptions && <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[100] p-4"><div className="bg-white text-slate-800 p-8 rounded-2xl w-full max-w-sm shadow-2xl animate-bounce-in"><h3 className="font-black text-2xl mb-6 text-center uppercase text-slate-800">Tùy chọn Ván Mới</h3><button onClick={handleOptionPay} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-4 rounded-xl mb-3 font-bold text-lg shadow-lg flex items-center justify-center gap-2"><CreditCard size={20}/> Thanh toán ngay</button><button onClick={handleOptionAccumulate} className="w-full bg-orange-500 hover:bg-orange-400 text-white py-4 rounded-xl mb-6 font-bold text-lg shadow-lg flex items-center justify-center gap-2"><Clock size={20}/> Cộng dồn (Tính sau)</button><button onClick={()=>setShowNewGameOptions(false)} className="w-full bg-gray-200 hover:bg-gray-300 py-3 rounded-xl font-bold text-gray-600">Hủy bỏ</button></div></div>}
      
      {showInvoiceModal && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-[100] p-4 animate-fade-in backdrop-blur-md">
            <div className="bg-white text-slate-800 w-full max-w-5xl rounded-3xl overflow-hidden shadow-2xl flex flex-col md:flex-row h-[90vh]">
                <div className="flex-1 flex flex-col border-r border-gray-200 bg-gray-50/50">
                    <div className="bg-slate-900 p-4 border-b border-white/10 flex justify-between items-center text-white">
                        <div className="flex items-center gap-3">
                            <div className="bg-orange-500 p-2 rounded-lg"><ShoppingBag size={24}/></div>
                            <div><h3 className="font-black text-xl uppercase tracking-wider">Hóa Đơn Tạm Tính</h3><p className="text-xs opacity-60 font-mono">{config.tableName} • {new Date().toLocaleTimeString('vi-VN')}</p></div>
                        </div>
                        <div className="flex items-center gap-3">
                            <button 
                                onClick={() => setIsManagingOrders(!isManagingOrders)} 
                                className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-2 shadow transition-all text-sm ${isManagingOrders ? 'bg-yellow-500 text-black' : 'bg-gray-700 text-white hover:bg-gray-600'}`}
                            >
                                {isManagingOrders ? <CheckCircle2 size={16}/> : <Settings2 size={16}/>} {isManagingOrders ? 'Xong' : 'Sửa/Xóa'}
                            </button>
                            <div className="text-right">
                                <div className="text-xs opacity-60 uppercase font-bold">Tổng cộng</div>
                                <div className="text-2xl font-black text-orange-500">{grandTotal.toLocaleString()}</div>
                            </div>
                        </div>
                    </div>
                    
                    <div className="p-6 flex-1 overflow-y-auto custom-scrollbar space-y-4">
                        
                        {/* --- VIEW MODE (SUMMARY) --- */}
                        {!isManagingOrders && (
                            <>
                                {historyGroups.map(g => (
                                <div key={g.label} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm relative overflow-hidden">
                                    <div className="absolute top-0 right-0 w-20 h-20 bg-blue-500/10 rounded-bl-full -mr-10 -mt-10"></div>
                                    <div className="flex justify-between items-center border-b border-dashed border-gray-200 pb-2 mb-2 relative z-10">
                                        <span className="font-black text-blue-700 uppercase text-lg">{g.label}</span>
                                        {g.timeOrder && <span className="font-bold text-slate-800">{Number(g.timeOrder.totalAmount).toLocaleString()}</span>}
                                    </div>
                                    {g.menuOrders.map(o => (
                                        o.items?.map((item: any, idx: number) => (
                                            <div key={`${o.id}_${idx}`} className="flex justify-between text-sm pl-2 text-gray-600 mb-1 relative z-10">
                                                <span>{item.name} <span className="text-gray-400 text-xs">x{item.quantity}</span></span>
                                                <span className="font-medium">{(item.price * item.quantity).toLocaleString()}</span>
                                            </div>
                                        ))
                                    ))}
                                    {g.menuOrders.length > 0 && g.timeOrder && (
                                        <div className="flex justify-between text-base font-bold text-blue-600 mt-2 pt-2 border-t border-slate-100 relative z-10">
                                            <span>Tổng ván</span>
                                            <span>{g.total.toLocaleString()}</span>
                                        </div>
                                    )}
                                </div>
                                ))}

                                {dbTransferOrders.length > 0 && (<div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm"><div className="flex justify-between items-center border-b border-dashed border-gray-200 pb-2 mb-2"><span className="font-black text-slate-700 uppercase">Chuyển bàn</span><span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded">History</span></div>{dbTransferOrders.map((o, idx) => (<div key={idx} className="flex justify-between text-sm text-slate-700 mb-1"><span>{o.items?.[0]?.name}</span><span className="font-bold">{(Number(o.totalAmount)||0).toLocaleString()}</span></div>))}</div>)}
                                
                                <div className="bg-white border-2 border-orange-500/20 rounded-xl p-4 shadow-md relative overflow-hidden"><div className="absolute top-0 left-0 w-1 h-full bg-orange-500"></div><div className="flex justify-between items-center border-b border-dashed border-orange-100 pb-2 mb-2"><span className="font-black text-orange-600 uppercase text-lg">Hiện tại (Ván {matchCount})</span><span className="text-xs font-bold text-white bg-orange-500 px-2 py-1 rounded animate-pulse">Running</span></div>{Object.keys(currentMenuByPlayer).map(player => (<div key={player} className="mb-2"><div className="text-[11px] font-bold text-slate-700 uppercase mb-1 flex items-center gap-1"><span className="w-1 h-1 bg-slate-700 rounded-full"></span>{player}</div>{currentMenuByPlayer[player].items.map((item: any) => (<div key={item.name} className="flex justify-between text-sm pl-2 text-gray-600 mb-1"><span>{item.name} <span className="text-gray-400 text-xs">x{item.quantity}</span></span><span className="font-medium">{(item.price * item.quantity).toLocaleString()}</span></div>))}</div>))}<div className="flex justify-between text-sm pt-2 border-t border-orange-100 mt-2"><span className="text-gray-500 font-bold">Tiền giờ tạm tính</span><span className="font-bold text-slate-800">{timeFee.toLocaleString()}</span></div></div>
                            </>
                        )}

                        {/* --- EDIT MODE --- */}
                        {isManagingOrders && (
                            <div className="space-y-4">
                                {playerNames.map((pName, pIdx) => {
                                    const cleanName = (pName || 'Khách').replace(' - Depa', '');
                                    // Filter active orders for this player
                                    const playerOrders = activeOrders.filter(o => 
                                        o.status === 'pending' && // Only edit current pending orders
                                        !o.items?.some(i => i.id?.startsWith('match_')) && 
                                        (o.orderedBy === cleanName || (!o.orderedBy && pIdx === 0))
                                    );

                                    return (
                                        <div key={pIdx} className="bg-gray-100 rounded-xl p-4 border border-gray-200">
                                            <div className="font-bold text-lg text-slate-800 mb-3 border-b pb-1 uppercase">{cleanName}</div>
                                            {playerOrders.length === 0 ? (
                                                <div className="text-gray-400 text-sm italic mb-2">Chưa gọi món</div>
                                            ) : (
                                                playerOrders.map(order => (
                                                    (order.items || []).map((item, itemIdx) => (
                                                        <div key={`${order.id}_${itemIdx}`} className="bg-white p-3 rounded-lg border border-gray-200 mb-2 shadow-sm">
                                                            <div className="flex justify-between items-start mb-2">
                                                                <span className="font-bold text-slate-700">{item.name}</span>
                                                                <button onClick={() => handleDeleteOrderItem(order.id!, itemIdx)} className="text-red-500 hover:bg-red-50 p-1 rounded"><Trash2 size={16}/></button>
                                                            </div>
                                                            <div className="flex justify-between items-center">
                                                                <div className="flex items-center bg-gray-100 rounded-lg p-1 border">
                                                                    <button className="w-6 h-6 flex items-center justify-center bg-white rounded shadow-sm hover:bg-gray-50" onClick={() => handleUpdateOrderItem(order.id!, itemIdx, 'quantity', item.quantity - 1)}>-</button>
                                                                    <span className="w-8 text-center font-bold text-slate-800">{item.quantity}</span>
                                                                    <button className="w-6 h-6 flex items-center justify-center bg-white rounded shadow-sm hover:bg-gray-50" onClick={() => handleUpdateOrderItem(order.id!, itemIdx, 'quantity', item.quantity + 1)}>+</button>
                                                                </div>
                                                                <div 
                                                                    className="font-mono font-bold text-blue-600 cursor-pointer hover:underline decoration-dashed"
                                                                    onClick={() => {
                                                                        const newPrice = prompt("Nhập giá mới:", item.price.toString());
                                                                        if(newPrice !== null) handleUpdateOrderItem(order.id!, itemIdx, 'price', Number(newPrice));
                                                                    }}
                                                                >
                                                                    {(item.price * item.quantity).toLocaleString()}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))
                                                ))
                                            )}
                                            <button 
                                                onClick={() => { setShowInvoiceModal(false); setOrderingPlayerIndex(pIdx); setShowMenuModal(true); }}
                                                className="w-full py-2 mt-2 bg-white border-2 border-dashed border-gray-300 text-gray-500 rounded-lg font-bold flex items-center justify-center gap-2 hover:border-blue-400 hover:text-blue-600"
                                            >
                                                <Plus size={16}/> Thêm món
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                    </div>
                </div>
                <div className="w-full md:w-[380px] bg-white flex flex-col border-l border-gray-200 shadow-xl relative z-20">
                    <div className="p-6 flex-1 flex flex-col items-center justify-center text-center">
                        <div className="bg-white p-3 rounded-2xl shadow-xl border border-gray-100 mb-6 relative group cursor-pointer hover:scale-105 transition-transform"><img src={`https://img.vietqr.io/image/${BANK_CONFIG.BANK_ID}-${BANK_CONFIG.ACCOUNT_NO}-${BANK_CONFIG.TEMPLATE}.png?amount=${grandTotal}&addInfo=${encodeURIComponent(`${config.tableName} TT`)}&accountName=${encodeURIComponent(BANK_CONFIG.ACCOUNT_NAME)}`} alt="QR" className="w-64 h-64 object-contain mix-blend-multiply" /><div className="absolute inset-0 flex items-center justify-center bg-black/5 opacity-0 group-hover:opacity-100 rounded-2xl transition-opacity"><QrCode size={40} className="text-black opacity-50"/></div></div>
                        <h4 className="font-black text-slate-800 text-xl uppercase mb-1">{BANK_CONFIG.ACCOUNT_NAME}</h4><p className="text-slate-500 font-mono font-medium">{BANK_CONFIG.BANK_ID} • {BANK_CONFIG.ACCOUNT_NO}</p>
                    </div>
                    <div className="p-6 bg-gray-50 space-y-3 border-t border-gray-100">
                        <button onClick={confirmPayAndNewGame} className="w-full bg-slate-900 text-white py-4 rounded-xl font-black shadow-lg hover:bg-slate-800 active:scale-95 transition-all uppercase flex items-center justify-center gap-2"><CheckCircle2 size={20}/> Xác nhận đã thanh toán</button>
                        <button onClick={() => setShowInvoiceModal(false)} className="w-full bg-white border-2 border-gray-200 text-gray-600 py-3 rounded-xl font-bold hover:bg-gray-50 active:scale-95 transition-all">Quay lại</button>
                    </div>
                </div>
            </div>
        </div>
      )}
      {showTargetModal && (<div className="fixed inset-0 bg-black/95 flex items-center justify-center z-[200] p-4 backdrop-blur-xl"><div className="bg-transparent text-center animate-zoom-in"><h3 className="text-[clamp(2rem,5vw,4rem)] font-black text-white mb-2 uppercase tracking-wide drop-shadow-lg">Điểm Đích</h3><p className="text-white/50 mb-10 font-bold text-lg">Nhập số điểm để chiến thắng</p><div className="flex items-center justify-center gap-8 mb-12"><button onClick={() => setTargetScore(Math.max(1, targetScore - 1))} className="w-24 h-24 rounded-full bg-white/10 hover:bg-white/20 text-white text-6xl font-black transition-all active:scale-90 flex items-center justify-center backdrop-blur-md">-</button><div className="relative"><input type="number" value={targetScore} onChange={(e) => setTargetScore(parseInt(e.target.value) || 0)} className="w-64 text-center text-[8rem] font-black text-orange-500 outline-none bg-transparent drop-shadow-2xl" autoFocus onFocus={(e) => e.target.select()}/><div className="h-2 w-32 bg-orange-500 mx-auto rounded-full opacity-50"></div></div><button onClick={() => setTargetScore(targetScore + 1)} className="w-24 h-24 rounded-full bg-white/10 hover:bg-white/20 text-white text-6xl font-black transition-all active:scale-90 flex items-center justify-center backdrop-blur-md">+</button></div><button onClick={() => setShowTargetModal(false)} className="px-12 py-6 bg-orange-600 hover:bg-orange-500 text-white text-2xl rounded-full font-black uppercase tracking-widest shadow-[0_0_50px_rgba(234,88,12,0.5)] hover:shadow-[0_0_80px_rgba(234,88,12,0.8)] transform active:scale-95 transition-all flex items-center justify-center gap-4 mx-auto"><Play size={32} fill="currentColor" /> BẮT ĐẦU</button></div></div>)}
    </div>
  );
};