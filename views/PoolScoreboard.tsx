import React, { useState, useMemo, useEffect, useRef } from 'react';
import { MatchConfig, Order, MenuItem, CartItem, TableStatus } from '../types';
import {
    BellRing, X, ShoppingBag, Plus, Minus, CheckCircle2, Loader2,
    Trash2, Settings2, Clock, RefreshCw, LogOut, ArrowRightLeft
} from 'lucide-react';
import { db } from '../firebase';
import {
    doc, updateDoc, arrayUnion, onSnapshot, query, where,
    collection, addDoc, serverTimestamp, writeBatch, deleteDoc
} from 'firebase/firestore';
import { NVRPlayer } from '../components/common/NVRPlayer';

const BANK_CONFIG = {
    BANK_ID: 'MBBank',
    ACCOUNT_NO: '0984444242',
    ACCOUNT_NAME: 'LUONG QUANG VINH',
    TEMPLATE: 'compact'
};

const formatVND = (n: number) => (n || 0).toLocaleString('vi-VN') + ' đ';
const formatElapsed = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};
const formatTime = (ts: number) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const ballImgSrc = (n: number) => `/balls/ball-${n}.png`;

interface PoolScoreboardProps {
    config: MatchConfig;
    initialState?: any;
    onExit: () => void;
}

export const PoolScoreboard: React.FC<PoolScoreboardProps> = ({ config, initialState, onExit }) => {
    // --- STATE GAME ---
    const [scores, setScores] = useState<[number, number]>(() => initialState?.scores || [0, 0]);
    const [currentPlayer, setCurrentPlayer] = useState<number>(() => initialState?.currentPlayerIndex || 0);
    const [playerGroups, setPlayerGroups] = useState<('SOLIDS' | 'STRIPES' | null)[]>(() => initialState?.playerGroups || [null, null]);
    const [shotHistory, setShotHistory] = useState<any[]>(() => initialState?.history || []);
    const [winner, setWinner] = useState<number | null>(null);

    // --- STATE SYSTEM ---
    const [now, setNow] = useState(Date.now());
    const [tableStartMs, setTableStartMs] = useState(0);
    const [liveHourlyRate, setLiveHourlyRate] = useState<number>(Number(config.hourlyRate) || 0);
    const [activeOrders, setActiveOrders] = useState<Order[]>([]);
    const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
    const [cart, setCart] = useState<CartItem[]>([]);
    const [matchCount, setMatchCount] = useState(1);

    // UI Flags
    const [showMenuModal, setShowMenuModal] = useState(false);
    const [showInvoiceModal, setShowInvoiceModal] = useState(false);
    const [showOrderConfirmModal, setShowOrderConfirmModal] = useState(false);
    const [orderingPlayerIndex, setOrderingPlayerIndex] = useState(0);
    const [isOrdering, setIsOrdering] = useState(false);
    const [isRequestingPayment, setIsRequestingPayment] = useState(false);
    const [isManagingOrders, setIsManagingOrders] = useState(false);
    const [paymentStatus, setPaymentStatus] = useState<'none' | 'waiting' | 'success'>('none');
    const [finalPaidAmount, setFinalPaidAmount] = useState(0);
    const [showExitModal, setShowExitModal] = useState(false);
    const [transferMsg, setTransferMsg] = useState<string | null>(null);
    const prevStatusRef = useRef<TableStatus | string | null>(null);
    const reloadTimeoutRef = useRef<any>(null);

    // --- DATA FETCHING ---
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

    // Synchronize matchCount with existing history
    useEffect(() => {
        const labels = activeOrders.map(o => (o as any).matchLabel).filter(l => l && l.startsWith('Ván '));
        if (labels.length > 0) {
            const counts = labels.map(l => parseInt(l.replace('Ván ', ''))).filter(n => !isNaN(n));
            if (counts.length > 0) setMatchCount(Math.max(...counts) + 1);
        }
    }, [activeOrders]);

    // --- PERSISTENCE ---
    useEffect(() => {
        if (!config.tableId) return;
        const matchData = {
            scores,
            currentPlayerIndex: currentPlayer,
            playerGroups,
            history: shotHistory,
            startTime: tableStartMs
        };
        const t = setTimeout(() => {
            updateDoc(doc(db, 'tables', config.tableId), { matchData }).catch(console.error);
        }, 1000);
        return () => clearTimeout(t);
    }, [scores, currentPlayer, playerGroups, shotHistory, tableStartMs, config.tableId]);

    useEffect(() => {
        const q = query(collection(db, "products"));
        const u = onSnapshot(q, (s) => setMenuItems(s.docs.map(d => ({ id: d.id, ...d.data() } as MenuItem))));
        return () => u();
    }, []);

    useEffect(() => {
        if (!config.tableId) return;
        const q = query(collection(db, "orders"), where("tableId", "==", config.tableId));
        const u = onSnapshot(q, (s) => setActiveOrders(s.docs.map(d => ({ id: d.id, ...d.data() } as Order)).filter(o => o.status !== 'paid')));
        return () => u();
    }, [config.tableId]);

    // --- CALCULATIONS ---
    const elapsedMs = tableStartMs ? Math.max(0, now - tableStartMs) : 0;
    const timeFee = useMemo(() => {
        const seconds = Math.floor(elapsedMs / 1000);
        const rate = liveHourlyRate;
        const blocks = Math.ceil(seconds / 6);
        return Math.round(blocks * (rate / 600));
    }, [elapsedMs, config.hourlyRate]);

    const currentMenuByPlayer = useMemo(() => {
        const groups: { [playerName: string]: { total: number; items: { name: string; quantity: number; price: number }[] } } = {};
        activeOrders.forEach(order => {
            if (['merged', 'paid', 'cancelled'].includes(order.status)) return;
            if (order.items?.some(i => i.id && i.id.startsWith('match_'))) return;

            const playerName = order.orderedBy || 'Khách';
            if (!groups[playerName]) { groups[playerName] = { total: 0, items: [] }; }
            groups[playerName].total += (Number(order.totalAmount) || 0);

            if (order.items) {
                order.items.forEach(i => {
                    const existingItem = groups[playerName].items.find(x => x.name === i.name && x.price === i.price);
                    if (existingItem) existingItem.quantity += i.quantity;
                    else groups[playerName].items.push({ name: i.name, quantity: i.quantity, price: i.price });
                });
            }
        });
        return groups;
    }, [activeOrders]);

    const historyGroups = useMemo(() => {
        const groups: Record<string, { timeOrder?: Order, menuOrders: Order[], total: number }> = {};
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
        return Object.entries(groups).map(([label, data]) => ({ label, ...data }));
    }, [activeOrders]);

    const currentMenuTotal = Object.values(currentMenuByPlayer).reduce((s, g: any) => s + g.total, 0);
    const historyTotal = historyGroups.reduce((s, g) => s + g.total, 0);
    const grandTotal = timeFee + currentMenuTotal + historyTotal;

    useEffect(() => { if (grandTotal > 0) setFinalPaidAmount(prev => Math.max(prev, grandTotal)); }, [grandTotal]);

    useEffect(() => {
        if (!config.tableId) return;
        const unsub = onSnapshot(doc(db, 'tables', config.tableId), snap => {
            if (snap.exists()) {
                const d = snap.data();
                const curStatus = d.status;

                if (curStatus === TableStatus.OCCUPIED) {
                    if (prevStatusRef.current === TableStatus.AVAILABLE) {
                        setPaymentStatus('none');
                    }
                    if (reloadTimeoutRef.current) {
                        clearTimeout(reloadTimeoutRef.current);
                        reloadTimeoutRef.current = null;
                    }
                }

                if (d.transferringTo) {
                    setTransferMsg(d.transferringTo);
                    setTimeout(() => window.location.reload(), 5000);
                    return;
                }

                // CHỈ hiện thông báo thành công nếu có sự chuyển trạng thái từ Đang chơi -> Trống
                // hoặc nếu đang đợi thanh toán (waiting)
                const justFinished = (prevStatusRef.current === TableStatus.OCCUPIED && curStatus === TableStatus.AVAILABLE);
                const wasWaiting = (paymentStatus === 'waiting' && curStatus === TableStatus.AVAILABLE);

                if (justFinished || wasWaiting) {
                    if (!showInvoiceModal) {
                        setFinalPaidAmount(prev => Math.max(prev, grandTotal));
                        setPaymentStatus('success');

                        // Hẹn giờ reload
                        if (!reloadTimeoutRef.current) {
                            reloadTimeoutRef.current = setTimeout(() => {
                                window.location.reload();
                            }, 8000);
                        }
                    }
                }

                prevStatusRef.current = curStatus;
                if (d.hourlyRate) {
                    setLiveHourlyRate(Number(d.hourlyRate));
                }
                setTableStartMs(d.currentStart?.toMillis() || 0);
            }
        });
        return () => unsub();
    }, [config.tableId, paymentStatus, showInvoiceModal, grandTotal]);

    // --- ACTIONS ---
    const playErrorBeep = () => {
        try {
            const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(150, ctx.currentTime);
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
            osc.start();
            osc.stop(ctx.currentTime + 0.3);
        } catch (e) { console.error(e); }
    };

    const handleBallClick = (ballNumber: number) => {
        const allSunkBalls = shotHistory.flatMap(s => s.balls || []);
        if (allSunkBalls.includes(ballNumber)) return;

        const isSolid = ballNumber >= 1 && ballNumber <= 7;
        const isStripe = ballNumber >= 9 && ballNumber <= 15;
        const isEight = ballNumber === 8;
        const myGroup = playerGroups[currentPlayer];

        if (!myGroup) {
            if (isEight) { playErrorBeep(); return; }
            const newGroups: ('SOLIDS' | 'STRIPES' | null)[] = [...playerGroups];
            if (isSolid) { newGroups[currentPlayer] = 'SOLIDS'; newGroups[1 - currentPlayer] = 'STRIPES'; }
            else if (isStripe) { newGroups[currentPlayer] = 'STRIPES'; newGroups[1 - currentPlayer] = 'SOLIDS'; }
            setPlayerGroups(newGroups);
            setShotHistory(prev => [...prev, { playerIndex: currentPlayer, balls: [ballNumber] }]);
            return;
        }

        const isMyBall = (myGroup === 'SOLIDS' && isSolid) || (myGroup === 'STRIPES' && isStripe);
        if (isMyBall) { setShotHistory(prev => [...prev, { playerIndex: currentPlayer, balls: [ballNumber] }]); return; }
        if ((myGroup === 'SOLIDS' && isStripe) || (myGroup === 'STRIPES' && isSolid)) { playErrorBeep(); return; }

        if (isEight) {
            const myTargetBalls = myGroup === 'SOLIDS' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
            const remaining = myTargetBalls.filter(b => !allSunkBalls.includes(b));
            if (remaining.length > 0) { playErrorBeep(); return; }
            setShotHistory(prev => [...prev, { playerIndex: currentPlayer, balls: [8] }]);
            setScores(prev => { const n = [...prev]; n[currentPlayer] += 1; return n as [number, number]; });
            setWinner(currentPlayer);
        }
    };

    const switchTurn = (nextPlayer: number) => setCurrentPlayer(nextPlayer);
    const handleNewRack = () => { setShotHistory([]); setPlayerGroups([null, null]); setWinner(null); setCurrentPlayer(0); };

    const handleCallPayment = async () => {
        if (!config.tableId) return;
        setIsRequestingPayment(true);
        try { await updateDoc(doc(db, 'tables', config.tableId), { paymentRequests: arrayUnion({ playerName: 'KHÁCH GỌI (POOL)', requestedAt: new Date().toISOString() }) }); } catch (e) { console.error(e); }
        setTimeout(() => setIsRequestingPayment(false), 3000);
    };

    const addToCart = (item: MenuItem) => setCart(prev => {
        const exist = prev.find(i => i.id === item.id);
        return exist ? prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i) : [...prev, { ...item, quantity: 1 }];
    });
    const updateQuantity = (id: string, d: number) => setCart(prev => prev.map(i => i.id === id ? { ...i, quantity: Math.max(1, i.quantity + d) } : i));
    const removeFromCart = (id: string) => setCart(prev => prev.filter(i => i.id !== id));

    const handleRealSubmitOrder = async () => {
        setShowOrderConfirmModal(false); setIsOrdering(true);
        try {
            const total = cart.reduce((s, i) => s + (i.price * i.quantity), 0);
            const playerName = config.players[orderingPlayerIndex]?.name || `Player ${orderingPlayerIndex + 1}`;
            await addDoc(collection(db, 'orders'), {
                tableId: config.tableId, tableName: config.tableName, items: cart, totalAmount: total, status: 'pending', orderedBy: playerName, createdAt: serverTimestamp()
            });
            setCart([]); setShowMenuModal(false);
        } catch (e) { alert("Lỗi gửi order"); } finally { setIsOrdering(false); }
    };

    const confirmPayAndNewGame = async () => {
        if (!config.tableId) return;
        setIsOrdering(true);
        try {
            setFinalPaidAmount(grandTotal);
            await updateDoc(doc(db, "tables", config.tableId), { paymentRequests: arrayUnion({ playerName: 'KHÁCH XÁC NHẬN ĐÃ CK/TIỀN MẶT', amount: grandTotal, requestedAt: new Date().toISOString(), type: 'full_confirm' }) });
            setPaymentStatus('waiting'); setShowInvoiceModal(false);
        } catch (e) { alert('Lỗi kết nối!'); } finally { setIsOrdering(false); }
    };

    const handleOptionAccumulate = async () => {
        if (!config.tableId) return;
        const currentMatchLabel = `Ván ${matchCount}`;
        const startTime = tableStartMs || Date.now();
        const endTime = Date.now();

        try {
            const startStr = formatTime(startTime);
            const endStr = formatTime(endTime);
            // 1. Create a "Merged" order for JUST the time fee of this match
            await addDoc(collection(db, "orders"), {
                tableId: config.tableId,
                tableName: config.tableName,
                items: [{
                    id: `match_${matchCount}_${Date.now()}`,
                    name: `Tiền giờ ván ${matchCount} từ ${startStr} đến ${endStr}`,
                    price: timeFee,
                    quantity: 1,
                    metadata: { isTimeFee: true, startTime, endTime, timeFee, playerNames: config.players.map(p => p.name) }
                }],
                totalAmount: timeFee,
                status: 'merged',
                matchLabel: currentMatchLabel,
                createdAt: serverTimestamp()
            });

            // 2. Mark current session's menu orders as merged into this match
            const batch = writeBatch(db);
            activeOrders.forEach(o => {
                if (['pending', 'confirmed'].includes(o.status) && !o.items?.some(i => i.id?.startsWith('match_'))) {
                    batch.update(doc(db, "orders", o.id!), {
                        status: 'merged',
                        matchLabel: currentMatchLabel
                    });
                }
            });
            await batch.commit();

            // 3. Reset table start time for the next match (Firestore will trigger local tableStartMs update)
            await updateDoc(doc(db, "tables", config.tableId), { currentStart: serverTimestamp() });

            // 4. Reset local game state
            setShotHistory([]);
            setPlayerGroups([null, null]);
            setWinner(null);
            setCurrentPlayer(0);
            setMatchCount(prev => prev + 1);
            setShowInvoiceModal(false);
        } catch (e) { console.error("Error accumulating match:", e); }
    };

    const handleDeleteOrderItem = async (orderId: string, itemIdx: number) => {
        if (!window.confirm("Xóa món?")) return;
        const order = activeOrders.find(o => o.id === orderId);
        if (!order || !order.items) return;
        const newItems = [...order.items];
        newItems.splice(itemIdx, 1);
        if (newItems.length === 0) {
            await deleteDoc(doc(db, 'orders', orderId));
        } else {
            const newTotal = newItems.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
            await updateDoc(doc(db, 'orders', orderId), { items: newItems, totalAmount: newTotal });
        }
    };

    return (
        <div className="w-screen h-screen bg-gray-950 flex flex-col overflow-hidden text-white font-sans select-none">
            <div className="flex-1 flex">
                <div className={`flex-1 flex flex-col h-full border-r min-h-0 bg-gray-900/20 ${currentPlayer === 0 ? 'ring-2 ring-yellow-400 z-10' : 'opacity-60'}`}>
                    <div className="p-4 text-center font-black uppercase bg-gray-200 text-black" style={{ fontSize: '3vmin' }}>
                        {config.players[0]?.name || "P1"}<span className="block text-sm opacity-70">{playerGroups[0] === 'SOLIDS' ? 'BÓNG MÀU' : playerGroups[0] === 'STRIPES' ? 'BÓNG SỌC' : '(Chưa chọn)'}</span>
                    </div>
                    <div className="flex-1 relative cursor-pointer overflow-y-auto min-h-0" onClick={() => switchTurn(0)}>
                        {winner === 0 && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60"><div className="text-6xl font-black text-yellow-400 animate-pulse">WINNER!</div></div>}
                        <div className="p-4 flex flex-wrap gap-2 relative z-10 justify-center">
                            {shotHistory.filter(s => s.playerIndex === 0).flatMap(s => s.balls).map((b, i) => <img key={i} src={ballImgSrc(b)} className="w-[6vh] h-[6vh]" />)}
                        </div>

                        {/* Gọi món P1 */}
                        <div className="absolute bottom-4 right-4 z-20">
                            <button
                                onClick={(e) => { e.stopPropagation(); setOrderingPlayerIndex(0); setShowMenuModal(true); }}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-2xl font-bold shadow-lg transition-all active:scale-95"
                            >
                                <ShoppingBag size={18} />
                                <span>GỌI MÓN</span>
                            </button>
                        </div>
                    </div>
                </div>

                <div className="w-[30vw] min-w-[280px] max-w-[500px] flex flex-col border-x border-gray-800 bg-gray-900 h-full z-20">
                    <div className="h-[10vh] bg-gray-800 flex items-center justify-between px-3 relative">
                        <button
                            onClick={() => setShowInvoiceModal(true)}
                            className="bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-lg font-bold text-xs uppercase transition-colors"
                        >
                            Thanh Toán
                        </button>

                        <div className="font-black font-mono text-yellow-400" style={{ fontSize: '5vmin' }}>
                            {scores[0]} - {scores[1]}
                        </div>

                        <button
                            onClick={handleNewRack}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-lg font-bold text-xs uppercase transition-colors flex items-center gap-1"
                        >
                            <RefreshCw size={14} /> Ván Mới
                        </button>
                    </div>
                    <div className="flex-1 bg-black relative"><NVRPlayer url={config.cameraUrl} /></div>
                    <div className="flex-[1.5] min-h-0 p-4 bg-gray-800 space-y-4 flex flex-col overflow-hidden">
                        <div className="flex justify-between items-center text-sm text-gray-400 font-bold uppercase border-b border-white/5 pb-2 shrink-0">
                            <span>Thời gian</span>
                            <span className="text-green-400 text-lg font-mono">{formatElapsed(elapsedMs)}</span>
                        </div>

                        <div className="flex-1 overflow-y-auto space-y-4 pr-1 custom-scrollbar">
                            {/* Detailed Current Session Breakdown */}
                            <div className="space-y-3">
                                <div className="text-[10px] text-orange-500 uppercase font-black border-b border-orange-500/20 pb-1">Chi tiết hiện tại</div>

                                {Object.keys(currentMenuByPlayer).length > 0 ? (
                                    Object.keys(currentMenuByPlayer).map(playerName => (
                                        <div key={playerName} className="space-y-1">
                                            <div className="text-[11px] font-bold text-gray-300 flex items-center gap-1">
                                                <span className="w-1 h-1 bg-orange-500 rounded-full"></span>
                                                {playerName}
                                            </div>
                                            <div className="pl-2 space-y-0.5">
                                                {currentMenuByPlayer[playerName].items.map((item, idx) => (
                                                    <div key={idx} className="flex justify-between text-[11px] text-gray-400">
                                                        <span>{item.name} x{item.quantity}</span>
                                                        <span>{formatVND(item.price * item.quantity)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <div className="text-[10px] text-gray-600 italic pl-2">Chưa có món gọi</div>
                                )}
                            </div>

                            {/* Summary of past matches/transfers */}
                            {historyGroups.length > 0 && (
                                <div className="space-y-2">
                                    <div className="text-[10px] text-gray-500 uppercase font-black border-b border-white/5 pb-1">Lịch sử ván</div>
                                    <div className="space-y-1.5">
                                        {historyGroups.map((g: any, idx) => (
                                            <div key={idx} className="flex justify-between text-xs text-gray-400">
                                                <span>{g.label}</span>
                                                <span className="font-bold text-gray-300">{formatVND(g.total)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="space-y-2 pt-2 border-t border-white/5 shrink-0">
                            <div className="flex justify-between text-xs text-emerald-400 font-bold px-1">
                                <span>Tiền giờ tạm tính</span>
                                <span>{formatVND(timeFee)}</span>
                            </div>
                            <div onClick={() => setShowInvoiceModal(true)} className="flex flex-col gap-1 cursor-pointer p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 hover:bg-orange-500/20 transition-all">
                                <span className="text-gray-400 uppercase font-bold text-[10px]">Tạm tính hiện tại</span>
                                <span className="font-black text-2xl text-orange-500">{formatVND(grandTotal)}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className={`flex-1 flex flex-col h-full bg-orange-900/20 ${currentPlayer === 1 ? 'ring-2 ring-yellow-400 z-10' : 'opacity-60'}`}>
                    <div className="p-4 text-center font-black uppercase bg-orange-700 text-white" style={{ fontSize: '3vmin' }}>
                        {config.players[1]?.name || "P2"}<span className="block text-sm opacity-70">{playerGroups[1] === 'SOLIDS' ? 'BÓNG MÀU' : playerGroups[1] === 'STRIPES' ? 'BÓNG SỌC' : '(Chưa chọn)'}</span>
                    </div>
                    <div className="flex-1 relative cursor-pointer overflow-y-auto min-h-0" onClick={() => switchTurn(1)}>
                        {winner === 1 && <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60"><div className="text-6xl font-black text-yellow-400 animate-pulse">WINNER!</div></div>}
                        <div className="p-4 flex flex-wrap gap-2 relative z-10 justify-center">
                            {shotHistory.filter(s => s.playerIndex === 1).flatMap(s => s.balls).map((b, i) => <img key={i} src={ballImgSrc(b)} className="w-[6vh] h-[6vh]" />)}
                        </div>

                        {/* Gọi món P2 */}
                        <div className="absolute bottom-4 left-4 z-20">
                            <button
                                onClick={(e) => { e.stopPropagation(); setOrderingPlayerIndex(1); setShowMenuModal(true); }}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-2xl font-bold shadow-lg transition-all active:scale-95"
                            >
                                <ShoppingBag size={18} />
                                <span>GỌI MÓN</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="h-[12vh] bg-gray-900 border-t border-gray-800 flex items-center gap-2 px-4 overflow-x-auto justify-center">
                {Array.from({ length: 15 }, (_, i) => i + 1).map(n => {
                    const isSunk = shotHistory.some(s => s.balls.includes(n));
                    return (
                        <button key={n} disabled={isSunk} onClick={() => handleBallClick(n)} className={`w-[8vh] h-[8vh] rounded-full transition-all ${isSunk ? 'opacity-20 grayscale pointer-events-none' : 'hover:scale-110'}`}><img src={ballImgSrc(n)} className="w-full h-full" /></button>
                    );
                })}
            </div>

            {showOrderConfirmModal && (
                <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4">
                    <div className="bg-white text-slate-800 p-6 rounded-2xl w-80 text-center shadow-2xl">
                        <h4 className="font-black text-xl mb-3 uppercase">Xác nhận?</h4>
                        <div className="flex gap-3"><button onClick={() => setShowOrderConfirmModal(false)} className="flex-1 bg-gray-200 py-3 rounded-xl font-bold">Hủy</button><button onClick={handleRealSubmitOrder} className="flex-1 bg-blue-600 text-white py-3 rounded-lg font-bold">Gửi</button></div>
                    </div>
                </div>
            )}

            {showMenuModal && (
                <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[90] p-4 backdrop-blur-sm">
                    <div className="bg-white text-slate-800 p-6 rounded-2xl w-full max-w-5xl h-[85vh] flex flex-col">
                        <div className="flex justify-between items-center mb-4 border-b pb-2"><h3 className="font-black text-2xl uppercase">Menu • {config.players[orderingPlayerIndex]?.name}</h3><button onClick={() => setShowMenuModal(false)}><X size={24} /></button></div>
                        <div className="flex-1 flex overflow-hidden gap-4">
                            <div className="flex-1 overflow-y-auto space-y-3">
                                {menuItems.map(item => (
                                    <div key={item.id} className="flex justify-between items-center border p-3 rounded-xl bg-white shadow-sm">
                                        <div><p className="font-bold">{item.name}</p><p className="text-sm text-gray-400">{formatVND(item.price)}</p></div>
                                        <button onClick={() => addToCart(item)} className="bg-blue-600 text-white px-4 py-2 rounded-lg font-bold">+ Thêm</button>
                                    </div>
                                ))}
                            </div>
                            <div className="w-96 bg-gray-50 p-4 rounded-xl flex flex-col border">
                                <h4 className="font-black text-lg mb-3">Giỏ hàng</h4>
                                <div className="flex-1 overflow-y-auto space-y-2">
                                    {cart.map(item => (
                                        <div key={item.id} className="flex items-center justify-between p-2 bg-white rounded border">
                                            <div className="flex-1"><p className="font-bold text-sm">{item.name}</p><p className="text-xs text-blue-600 font-bold">{formatVND(item.price * item.quantity)}</p></div>
                                            <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
                                                <button onClick={() => updateQuantity(item.id, -1)} className="w-6 h-6 bg-white rounded shadow text-red-500">-</button>
                                                <span className="font-black w-6 text-center">{item.quantity}</span>
                                                <button onClick={() => updateQuantity(item.id, 1)} className="w-6 h-6 bg-white rounded shadow text-green-600">+</button>
                                            </div>
                                            <button onClick={() => removeFromCart(item.id)} className="ml-2 text-gray-400"><Trash2 size={16} /></button>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-4 pt-4 border-t"><div className="flex justify-between text-xl font-black mb-3"><span>TỔNG:</span><span className="text-orange-600">{formatVND(cart.reduce((s, i) => s + (i.price * i.quantity), 0))}</span></div><button onClick={() => setShowOrderConfirmModal(true)} disabled={cart.length === 0} className="w-full bg-green-600 text-white py-4 rounded-xl font-black">GỬI BẾP</button></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showInvoiceModal && (
                <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-[100] p-4 backdrop-blur-md">
                    <div className="bg-white text-slate-800 w-full max-w-5xl rounded-3xl overflow-hidden shadow-2xl flex flex-col md:flex-row h-[90vh]">
                        <div className="flex-1 flex flex-col border-r bg-gray-50/50">
                            <div className="bg-slate-900 p-4 flex justify-between items-center text-white"><div className="flex items-center gap-3"><ShoppingBag size={24} /><div><h3 className="font-black text-xl uppercase">Hóa Đơn</h3><p className="text-xs opacity-60 font-mono">{config.tableName}</p></div></div></div>
                            <div className="p-6 flex-1 overflow-y-auto space-y-4">
                                {!isManagingOrders ? (
                                    <>
                                        {historyGroups.map((g: any, idx) => {
                                            const metadata = g.timeOrder?.items?.[0]?.metadata;
                                            const timeLabel = metadata?.startTime && metadata?.endTime ? `${new Date(metadata.startTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} - ${new Date(metadata.endTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '';
                                            const menuByP: Record<string, any[]> = {};
                                            g.menuOrders.forEach((o: any) => {
                                                const p = o.orderedBy || 'Khách';
                                                if (!menuByP[p]) menuByP[p] = [];
                                                if (o.items) menuByP[p].push(...o.items);
                                            });
                                            return (
                                                <div key={idx} className="bg-white border p-4 rounded-xl shadow-sm">
                                                    <div className="flex justify-between items-center border-b pb-1 mb-2 font-black uppercase text-blue-700"><span>{g.label}</span></div>
                                                    {/* Show items for transfer orders or non-metadata time orders */}
                                                    {g.timeOrder?.items?.map((i: any, ii: number) => (
                                                        <div key={`time-it-${ii}`} className="flex justify-between text-xs py-0.5 text-gray-600">
                                                            <span>{i.name}</span>
                                                            <span>{formatVND(i.price * i.quantity)}</span>
                                                        </div>
                                                    ))}
                                                    {Object.keys(menuByP).map(p => (
                                                        <div key={p} className="mb-1"><div className="text-[10px] font-bold text-gray-400">{p}</div>{menuByP[p].map((i, ii) => <div key={ii} className="flex justify-between text-xs py-0.5"><span>{i.name} x{i.quantity}</span><span>{formatVND(i.price * i.quantity)}</span></div>)}</div>
                                                    ))}
                                                </div>
                                            );
                                        })}
                                        <div className="bg-white border-2 border-orange-500/20 p-4 rounded-xl shadow-md">
                                            <div className="font-black text-orange-600 uppercase border-b pb-1 mb-2">Hiện tại</div>
                                            {Object.keys(currentMenuByPlayer).map(p => (
                                                <div key={p} className="mb-1">
                                                    <div className="font-bold text-gray-700 text-xs bg-gray-100 px-1 rounded inline-block">{p}</div>
                                                    {currentMenuByPlayer[p].items.map((i: any, ii: number) => <div key={ii} className="flex justify-between text-xs py-0.5"><span>{i.name} x{i.quantity}</span><span>{formatVND(i.price * i.quantity)}</span></div>)}
                                                </div>
                                            ))}
                                            <div className="flex justify-between text-sm pt-2 border-t mt-2 font-bold"><span>Tiền giờ tạm tính</span><span>{formatVND(timeFee)}</span></div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="space-y-2">
                                        {activeOrders.filter(o => ['pending', 'confirmed'].includes(o.status)).map(o => o.items?.map((i, idx) => <div key={`${o.id}_${idx}`} className="bg-white p-3 rounded border flex justify-between items-center"><span className="font-bold">{i.name} x{i.quantity}</span><button onClick={() => handleDeleteOrderItem(o.id!, idx)} className="text-red-500"><Trash2 size={16} /></button></div>))}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="w-[380px] bg-white flex flex-col border-l shadow-xl items-center p-6 text-center">
                            <img src={`https://img.vietqr.io/image/${BANK_CONFIG.BANK_ID}-${BANK_CONFIG.ACCOUNT_NO}-${BANK_CONFIG.TEMPLATE}.png?amount=${grandTotal}&addInfo=${encodeURIComponent(`${config.tableName} TT`)}&accountName=${encodeURIComponent(BANK_CONFIG.ACCOUNT_NAME)}`} className="w-56 h-56 object-contain mb-4" />
                            <div className="text-2xl font-black text-orange-600">{formatVND(grandTotal)}</div>
                            <p className="text-xs text-gray-400 mt-2 font-bold">{BANK_CONFIG.ACCOUNT_NAME}</p>
                            <div className="mt-8 space-y-3 w-full">
                                <button onClick={confirmPayAndNewGame} className="w-full bg-slate-900 text-white py-4 rounded-xl font-black shadow-lg">XÁC NHẬN THANH TOÁN</button>
                                <button onClick={handleOptionAccumulate} className="w-full bg-orange-600 text-white py-4 rounded-xl font-black shadow-lg uppercase">Cộng Dồn Ván Sau</button>
                                <button onClick={() => setShowInvoiceModal(false)} className="w-full bg-white border-2 py-3 rounded-xl font-bold">Quay Lại</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {paymentStatus === 'waiting' && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-xl z-[999] flex flex-col items-center justify-center p-6 animate-in fade-in duration-500">
                    <div className="bg-white/10 border border-white/20 p-12 rounded-[3rem] flex flex-col items-center gap-8 shadow-2xl backdrop-blur-md">
                        <div className="relative">
                            <div className="absolute inset-0 bg-orange-500 blur-2xl opacity-20 animate-pulse"></div>
                            <Loader2 size={100} className="text-orange-500 animate-spin relative z-10" strokeWidth={1.5} />
                        </div>
                        <div className="text-center space-y-4">
                            <h2 className="text-5xl font-black text-white uppercase tracking-tighter">Đang chờ xác nhận</h2>
                            <p className="text-xl text-white/50 font-medium">Vui lòng đợi trong giây lát...</p>
                        </div>
                    </div>
                </div>
            )}

            {paymentStatus === 'success' && (
                <div className="fixed inset-0 bg-emerald-600/90 backdrop-blur-2xl z-[999] flex flex-col items-center justify-center p-6 animate-in zoom-in duration-500">
                    <div className="flex flex-col items-center gap-8">
                        <div className="w-32 h-32 bg-white rounded-full flex items-center justify-center shadow-2xl animate-bounce">
                            <CheckCircle2 size={80} className="text-emerald-600" />
                        </div>
                        <div className="text-center space-y-2">
                            <h2 className="text-6xl font-black text-white uppercase tracking-tight">Thành công!</h2>
                            <p className="text-3xl text-white/80 font-mono font-bold">{formatVND(finalPaidAmount)}</p>
                        </div>
                        <div className="mt-8 px-6 py-3 bg-white/10 rounded-full border border-white/20 text-white/60 font-medium flex items-center gap-2">
                            <Loader2 className="animate-spin" size={20} />
                            Hệ thống sẽ tự động quay lại sau vài giây
                        </div>
                    </div>
                </div>
            )}
            {showExitModal && (<div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4 text-center"><div className="bg-white p-8 rounded-3xl w-96 shadow-2xl"><h3 className="font-black text-2xl mb-6">THOÁT TRẬN ĐẤU?</h3><div className="flex gap-4"><button onClick={() => setShowExitModal(false)} className="flex-1 bg-gray-200 py-3 rounded-xl font-bold">KHÔNG</button><button onClick={onExit} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold uppercase">Thoát</button></div></div></div>)}
            {transferMsg && (
                <div className="fixed inset-0 bg-black/95 flex flex-col items-center justify-center z-[1000] p-4 text-center animate-fade-in">
                    <div className="w-24 h-24 bg-blue-600 rounded-full flex items-center justify-center mb-8 animate-bounce shadow-[0_0_50px_rgba(37,99,235,0.5)]">
                        <ArrowRightLeft size={48} className="text-white" />
                    </div>
                    <h2 className="text-5xl font-black text-white uppercase mb-4 tracking-tighter">Đang chuyển bàn</h2>
                    <p className="text-2xl text-blue-400 font-bold mb-8">Trận đấu đã được chuyển sang <span className="text-white bg-blue-600 px-4 py-1 rounded-lg">{transferMsg}</span></p>
                    <div className="flex items-center gap-3 bg-white/10 px-6 py-3 rounded-full border border-white/20">
                        <Loader2 className="animate-spin text-blue-400" size={20} />
                        <span className="text-white/60 font-medium">Đang quay về màn hình chính...</span>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PoolScoreboard;