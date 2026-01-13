import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MatchConfig, MatchState, Order, MenuItem } from '../types';
import { TableStatus } from '../types';
import {
    ArrowLeft,
    Camera,
    Receipt,
    Utensils,
    Pencil,
    Minus as MinusIcon,
    Plus as PlusIcon,
    CheckCircle2,
    Volume2,
    BellRing,
    X,
    ShoppingBag,
    Trash2,
    Plus,
    Minus,
    UserMinus,
    Scale,
    Loader2,
    Save,
    Video,
    Webcam,
    Settings2,
    Clock,
    QrCode,
    Check,
    ArrowRightLeft,
    Rewind,
    Maximize2,
    Gauge
} from 'lucide-react';
import { db } from '../firebase';
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, updateDoc, arrayUnion, where, writeBatch, deleteDoc } from 'firebase/firestore';

interface AdvancedScoreboardProps {
    config: MatchConfig;
    initialState?: MatchState | null;
    onExit: () => void;
    onReset: (config: MatchConfig) => void;
}

type Toast = { id: string; type: 'error' | 'ok' | 'info'; message: string };

interface CartItem extends MenuItem {
    quantity: number;
}

const BANK_CONFIG = {
    BANK_ID: 'MBBank',
    ACCOUNT_NO: '0984444242',
    ACCOUNT_NAME: 'LUONG QUANG VINH',
    TEMPLATE: 'compact'
};

const uid = () => Math.random().toString(16).slice(2) + Date.now().toString(16);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

const fmtVND = (n: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(
        Math.round(n || 0),
    );

function secondsToHMS(sec: number) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (x: number) => String(x).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(r)}`;
}

function formatTime(ms: number) {
    return new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function normalizeName(s?: string) {
    return (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function calcTotalAmount(order: Order) {
    if (typeof (order as any).totalAmount === 'number') return (order as any).totalAmount;
    return ((order as any).items || []).reduce(
        (sum: number, it: any) => sum + (Number(it.price) || 0) * (Number(it.quantity) || 0),
        0,
    );
}


function useDoubleBeepWhenNonZero(sumDelta: number) {
    const audioCtxRef = useRef<AudioContext | null>(null);
    const unlockedRef = useRef(false);
    const intervalRef = useRef<number | null>(null);

    const ensureAudio = async () => {
        try {
            const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext | undefined;
            if (!Ctx) return false;
            if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
            const ctx = audioCtxRef.current;
            if (ctx.state === 'suspended') await ctx.resume();
            unlockedRef.current = ctx.state === 'running';
            return unlockedRef.current;
        } catch { return false; }
    };

    const doubleBip = () => {
        const ctx = audioCtxRef.current;
        if (!ctx || ctx.state !== 'running') return;
        const t0 = ctx.currentTime;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = 880;
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);

        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(0.3, t0 + 0.05);
        gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.1);

        gain.gain.setValueAtTime(0.0001, t0 + 0.15);
        gain.gain.linearRampToValueAtTime(0.3, t0 + 0.2);
        gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.25);

        osc.start(t0);
        osc.stop(t0 + 0.3);
    };

    useEffect(() => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }

        if (sumDelta !== 0) {
            ensureAudio().then(() => {
                doubleBip();
                intervalRef.current = window.setInterval(doubleBip, 1500);
            });
        }

        return () => {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
            }
        };
    }, [sumDelta]);

    return { ensureAudio, isUnlocked: unlockedRef };
}

export const AdvancedScoreboard: React.FC<AdvancedScoreboardProps> = ({ config, onExit }) => {
    const [playersState, setPlayersState] = useState<any[]>(() => {
        const init = JSON.parse(JSON.stringify(config.players || [])).slice(0, 5);
        const initCount = clamp(init.length || 2, 2, 5);
        const arr = [...init];
        while (arr.length < initCount) {
            arr.push({ id: `p-${arr.length + 1}`, name: `CƠ THỦ ${arr.length + 1}` });
        }
        return arr.slice(0, initCount);
    });

    const n = playersState.length;
    const [total, setTotal] = useState<number[]>(() => Array(n).fill(0));
    const [delta, setDelta] = useState<number[]>(() => Array(n).fill(0));
    const [toast, setToast] = useState<Toast | null>(null);
    const toastTimer = useRef<number | null>(null);
    const isRemoteUpdate = useRef(false);

    // States
    const [isAddingPlayer, setIsAddingPlayer] = useState(false);
    const [newPlayerName, setNewPlayerName] = useState('');
    const [showExitModal, setShowExitModal] = useState(false);
    const [exitPlayerIdx, setExitPlayerIdx] = useState<number | null>(null);
    const [showMenuModal, setShowMenuModal] = useState(false);
    const [showOrderConfirmModal, setShowOrderConfirmModal] = useState(false);
    const [isOrdering, setIsOrdering] = useState(false);
    const [orderingPlayerIdx, setOrderingPlayerIdx] = useState<number>(0);
    const [cart, setCart] = useState<CartItem[]>([]);
    const [menuItems, setMenuItems] = useState<MenuItem[]>([]);

    // LOGIC THANH TOÁN & QUẢN LÝ
    const [paymentStatus, setPaymentStatus] = useState<'none' | 'waiting' | 'success'>('none');
    const [showInvoiceModal, setShowInvoiceModal] = useState(false);
    const [finalPaidAmount, setFinalPaidAmount] = useState(0);
    const [isManagingOrders, setIsManagingOrders] = useState(false); // Chế độ sửa/xóa
    const [transferMsg, setTransferMsg] = useState<string | null>(null);
    const prevStatusRef = useRef<TableStatus | string | null>(null);
    const reloadTimeoutRef = useRef<any>(null);

    // --- CAMERA STATES ---
    const [showCameraModal, setShowCameraModal] = useState(false);
    const [cameraUrl, setCameraUrl] = useState<string>((config as any).cameraUrl || '');
    const [tempCameraUrl, setTempCameraUrl] = useState('');
    const [showCameraFullScreen, setShowCameraFullScreen] = useState(false);

    // --- INDIVIDUAL PAYMENT NOTIFICATION ---
    const [individualPaymentSuccess, setIndividualPaymentSuccess] = useState<{ name: string; amount: number } | null>(null);

    // VIDEO REF
    const localVideoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);

    // --- BALANCE MODAL STATES ---
    const [showBalanceModal, setShowBalanceModal] = useState(false);
    const [balanceItems, setBalanceItems] = useState<{ id: string, name: string, score: number }[]>([]);
    const [balanceAction, setBalanceAction] = useState<'ADD' | 'REMOVE' | 'ADJUST' | null>(null);
    const [pendingRemoveIdx, setPendingRemoveIdx] = useState<number | null>(null);

    // --- TÍNH TOÁN GRAND TOTAL ---
    const [startedAt, setStartedAt] = useState<number>(() => Date.now());
    const [nowTick, setNowTick] = useState<number>(() => Date.now());
    const [liveHourlyRate, setLiveHourlyRate] = useState<number>(Number((config as any).hourlyRate) || 60000);

    useEffect(() => {
        const t = window.setInterval(() => setNowTick(Date.now()), 1000);
        return () => window.clearInterval(t);
    }, []);

    const hourlyRate = liveHourlyRate;
    const totalElapsedSec = Math.max(0, (nowTick - startedAt) / 1000);
    const blocks = Math.ceil(totalElapsedSec / 6);
    const currentRunningTimeCost = Math.round(blocks * (hourlyRate / 600));

    const [orders, setOrders] = useState<Order[]>([]);

    // Tính tổng tiền món ăn + Các order tiền giờ cũ
    const totalMenuCost = useMemo(() => orders.reduce((sum, o) => sum + calcTotalAmount(o), 0), [orders]);

    // Tổng cộng (Giờ đang chạy + Orders cũ)
    const currentGrandTotal = currentRunningTimeCost + totalMenuCost;

    // --- FIX 1: HEURISTIC ĐỂ GIỮ SỐ TIỀN MÓN KHI THANH TOÁN ---
    useEffect(() => {
        if (currentGrandTotal > 0) {
            setFinalPaidAmount(prev => {
                if (currentGrandTotal >= prev) return currentGrandTotal;
                const isJustTime = Math.abs(currentGrandTotal - currentRunningTimeCost) < 2000;
                const hadMenuBefore = (prev - currentRunningTimeCost) > 5000;
                if (isJustTime && hadMenuBefore) return prev;
                return currentGrandTotal;
            });
        }
    }, [currentGrandTotal, currentRunningTimeCost]);

    // --- FIX: TÁCH LOGIC HẸN GIỜ THOÁT ---
    useEffect(() => {
        if (paymentStatus === 'success') {
            const timer = setTimeout(() => {
                window.location.reload();
            }, 8000);
            return () => clearTimeout(timer);
        }
    }, [paymentStatus]);

    // --- SYNC LOGIC (DATABASE LISTENER) ---
    useEffect(() => {
        if (!config.tableId) return;
        const unsub = onSnapshot(doc(db, "tables", config.tableId), (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();

                if (data.currentStart) {
                    const ms = typeof data.currentStart.toMillis === 'function'
                        ? data.currentStart.toMillis()
                        : (data.currentStart instanceof Date ? data.currentStart.getTime() : (Number(data.currentStart) || Date.now()));
                    setStartedAt(ms);
                }

                if (data.hourlyRate) {
                    setLiveHourlyRate(Number(data.hourlyRate));
                }

                const curStatus = data.status;

                if (prevStatusRef.current === TableStatus.AVAILABLE && curStatus === TableStatus.OCCUPIED) {
                    setPaymentStatus('none');
                    if (reloadTimeoutRef.current) {
                        clearTimeout(reloadTimeoutRef.current);
                        reloadTimeoutRef.current = null;
                    }
                }

                if (data.transferringTo) {
                    setTransferMsg(data.transferringTo);
                    setTimeout(() => window.location.reload(), 5000);
                    return;
                }

                if (data.paymentRequests && Array.isArray(data.paymentRequests)) {
                    setPendingRequests(data.paymentRequests.map((r: any) => r.playerName));
                } else {
                    setPendingRequests([]);
                }

                // CHỈ hiện thông báo thành công nếu có sự chuyển trạng thái từ Đang chơi -> Trống
                // hoặc nếu đang đợi thanh toán (waiting)
                const justFinished = (prevStatusRef.current === TableStatus.OCCUPIED && curStatus === TableStatus.AVAILABLE);
                const wasWaiting = (paymentStatus === 'waiting' && curStatus === TableStatus.AVAILABLE);

                if (justFinished || wasWaiting) {
                    if (currentGrandTotal > 0 && !showInvoiceModal) {
                        setFinalPaidAmount(prev => Math.max(prev, currentGrandTotal));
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

                if (data.status === 'cleaning') {
                    onExit();
                    return;
                }

                if (data.cameraUrl || data.currentConfig?.cameraUrl) {
                    setCameraUrl(data.cameraUrl || data.currentConfig?.cameraUrl);
                }

                if (!data.currentConfig) return;

                const remotePlayers = data.currentConfig?.players;
                if (Array.isArray(remotePlayers)) {
                    setPlayersState(currentLocalPlayers => {
                        const localIds = currentLocalPlayers.map(p => (p as any).id);
                        const remoteIds = remotePlayers.map(p => (p as any).id);

                        if (JSON.stringify(localIds) !== JSON.stringify(remoteIds)) {
                            isRemoteUpdate.current = true;

                            // Detect successfully paid players (removed remotely + had pending amount)
                            const removed = currentLocalPlayers.filter(p => !remoteIds.includes((p as any).id));
                            removed.forEach(p => {
                                const pName = (p as any).name;
                                const amt = pendingAmountsRef.current[pName];
                                if (amt) {
                                    setIndividualPaymentSuccess({ name: pName, amount: amt });
                                    setTimeout(() => setIndividualPaymentSuccess(null), 2000);
                                    delete pendingAmountsRef.current[pName];
                                }
                            });

                            setTotal(prevTotal => {
                                const newTotal: number[] = [];
                                remotePlayers.forEach(rp => {
                                    const idx = currentLocalPlayers.findIndex(lp => (lp as any).id === (rp as any).id);
                                    newTotal.push(idx !== -1 ? (prevTotal[idx] || 0) : 0);
                                });
                                return newTotal;
                            });
                            setDelta(Array(remotePlayers.length).fill(0));
                            return remotePlayers;
                        }
                        return currentLocalPlayers;
                    });
                }
            } else {
                onExit();
            }
        });
        return () => {
            unsub();
        };
    }, [config.tableId, onExit, paymentStatus, currentGrandTotal]);

    // Sync Logic (WRITE)
    useEffect(() => {
        if (!config.tableId) return;
        if (isRemoteUpdate.current) { isRemoteUpdate.current = false; return; }
        if (paymentStatus === 'success') return;

        const t = setTimeout(() => {
            const cleanConfig = JSON.parse(JSON.stringify({
                ...config,
                players: playersState,
                cameraUrl: cameraUrl || null
            }));

            updateDoc(doc(db, "tables", config.tableId), { currentConfig: cleanConfig }).catch(err => {
                console.log("Sync skipped/error:", err);
            });
        }, 500);
        return () => clearTimeout(t);
    }, [playersState, config, cameraUrl, paymentStatus]);

    // --- LOGIC WEBCAM ---
    const startLocalWebcam = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            streamRef.current = stream;
            if (localVideoRef.current) localVideoRef.current.srcObject = stream;
            setTempCameraUrl('local_device');
        } catch (err) {
            showToast({ id: uid(), type: 'error', message: 'Không thể truy cập Webcam!' });
        }
    };

    const stopLocalWebcam = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
            streamRef.current = null;
        }
        if (localVideoRef.current) localVideoRef.current.srcObject = null;
    };

    useEffect(() => {
        if (showCameraModal && (cameraUrl === 'local_device' || tempCameraUrl === 'local_device')) startLocalWebcam();
        else stopLocalWebcam();
        return () => stopLocalWebcam();
    }, [showCameraModal, cameraUrl, tempCameraUrl]);

    const showToast = (t: Toast, autoCloseMs = 1000) => {
        setToast(t);
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), autoCloseMs);
    };

    const sumDelta = useMemo(() => delta.reduce((s, x) => s + (Number(x) || 0), 0), [delta]);
    const { ensureAudio, isUnlocked } = useDoubleBeepWhenNonZero(sumDelta);

    const applyDelta = async (idx: number, d: number) => {
        await ensureAudio();
        setDelta((prev) => { const next = [...prev]; next[idx] = (Number(next[idx]) || 0) + d; return next; });
    };

    const commitRound = async () => {
        await ensureAudio();
        if (sumDelta !== 0) {
            showToast({ id: uid(), type: 'error', message: `TỔNG ĐIỂM LƯỢT PHẢI = 0\n(ĐANG = ${sumDelta})` }, 1200);
            return;
        }
        setTotal((prev) => prev.map((t, i) => (Number(t) || 0) + (Number(delta[i]) || 0)));
        setDelta(Array(n).fill(0));
        showToast({ id: uid(), type: 'ok', message: 'Đã ghi điểm' }, 900);
    };

    // --- HÀM HELPER: LƯU TIỀN GIỜ CŨ THÀNH ORDER ---
    const saveTimeOrders = async () => {
        const now = Date.now();
        const prevCount = playersState.length;
        const durationSecs = Math.max(0, (now - startedAt) / 1000);

        if (durationSecs > 0 && hourlyRate > 0 && prevCount > 0) {
            const blocks = Math.ceil(durationSecs / 6);
            const segTotalCost = Math.round(blocks * (hourlyRate / 600));
            const sharePerPerson = Math.round(segTotalCost / prevCount);
            const startStr = formatTime(startedAt);
            const endStr = formatTime(now);

            if (sharePerPerson > 0) {
                const batchPromises = playersState.map(p => {
                    const orderData = {
                        tableId: config.tableId,
                        tableName: config.tableName,
                        playerId: (p as any).id,
                        items: [{
                            id: `time_${Date.now()}`,
                            name: `Tiền giờ ${prevCount} người từ ${startStr} đến ${endStr}`,
                            price: sharePerPerson,
                            quantity: 1,
                            metadata: { isTimeFee: true, startTime: startedAt, endTime: now, prevCount }
                        }],
                        totalAmount: sharePerPerson,
                        status: 'pending',
                        orderedBy: 'System',
                        createdAt: serverTimestamp(),
                        isTimeCharge: true
                    };
                    return addDoc(collection(db, "orders"), orderData);
                });
                await Promise.all(batchPromises);
            }
        }
    };

    const currentSegmentShare = n > 0 ? Math.round(currentRunningTimeCost / n) : 0;

    // --- ORDER MANAGEMENT LOGIC (NEW) ---
    const handleDeleteOrderItem = async (orderId: string, itemIdx: number) => {
        if (!window.confirm("Chắc chắn xóa món này?")) return;

        const order = orders.find(o => o.id === orderId);
        if (!order || !order.items) return;

        const newItems = [...order.items];
        newItems.splice(itemIdx, 1);

        if (newItems.length === 0) {
            await deleteDoc(doc(db, 'orders', orderId));
        } else {
            const newTotal = newItems.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
            await updateDoc(doc(db, 'orders', orderId), { items: newItems, totalAmount: newTotal });
        }
        showToast({ id: uid(), type: 'ok', message: 'Đã xóa món' });
    };

    const handleUpdateOrderItem = async (orderId: string, itemIdx: number, field: 'quantity' | 'price', value: number) => {
        const order = orders.find(o => o.id === orderId);
        if (!order || !order.items) return;

        const newItems = [...order.items];
        const item = { ...newItems[itemIdx] };

        if (field === 'quantity') item.quantity = Math.max(1, value);
        if (field === 'price') item.price = Math.max(0, value);

        newItems[itemIdx] = item;

        const newTotal = newItems.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
        await updateDoc(doc(db, 'orders', orderId), { items: newItems, totalAmount: newTotal });
    };

    // Helper: Get active orders for a player (for Edit Mode)
    const getActiveOrdersForPlayer = (playerId: string) => {
        return orders.filter(o => o.playerId === playerId || (!o.playerId && (o as any).orderedBy === 'System' && (o as any).isTimeCharge));
    };

    useEffect(() => {
        if (!(config as any).tableId) return;
        const q = query(collection(db, 'orders'), where('tableId', '==', (config as any).tableId));
        const unsub = onSnapshot(q, (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Order)).filter((o) => o && (o as any).status !== 'paid');
            setOrders(list);
        });
        return () => unsub();
    }, [config]);

    const ordersByPlayer = useMemo(() => {
        const map: Record<string, { total: number; items: { name: string; price: number; quantity: number }[] }> = {};

        // Initialize general bucket first
        map['general'] = { total: 0, items: [] };

        for (const p of playersState) {
            map[(p as any).id] = { total: 0, items: [] };
        }

        for (const o of orders) {
            let key = (o as any).playerId;
            if (!key) {
                const orderedBy = normalizeName((o as any).orderedBy || '');
                const foundPlayer = playersState.find(p => normalizeName(p.name) === orderedBy);
                if (foundPlayer) key = (foundPlayer as any).id;
            }

            // Fix: If a playerId exists but not in map (player left), DO NOT put into general.
            // Only put in general if no specific playerId was ever assigned.
            if (key && !map[key]) {
                continue; // Skip this order as it belongs to a removed player
            }

            if (!key) {
                key = 'general';
            }

            map[key].total += calcTotalAmount(o);
            for (const it of (o as any).items || []) {
                const name = it.name || 'Món';
                const price = Number(it.price) || 0;
                const qty = Number(it.quantity) || 0;
                const existing = map[key].items.find((x) => x.name === name && x.price === price);
                if (existing) existing.quantity += qty;
                else map[key].items.push({ name, price, quantity: qty });
            }
        }
        return map;
    }, [orders, playersState]);

    const [showPaymentOverview, setShowPaymentOverview] = useState(false);
    const [pendingRequests, setPendingRequests] = useState<string[]>([]);
    const [editNameIdx, setEditNameIdx] = useState<number | null>(null);
    const [tempName, setTempName] = useState('');

    const pendingAmountsRef = useRef<Record<string, number>>({});

    const handleRequestPayment = async (playerName: string) => {
        if (!config.tableId) return;

        // Snapshot estimated amount
        try {
            const player = playersState.find((p: any) => p.name === playerName);
            if (player) {
                const pId = (player as any).id;
                const pOrders = ordersByPlayer[pId] || { total: 0, items: [] };
                const currentTimeShare = n > 0 ? Math.round(currentRunningTimeCost / n) : 0;
                const pastTimeOrders = orders.filter(o => o.playerId === pId && (o as any).isTimeCharge && (o as any).status !== 'paid');
                const pastTimeTotal = pastTimeOrders.reduce((s, o) => s + calcTotalAmount(o), 0);
                const totalAmount = currentTimeShare + pastTimeTotal + pOrders.total;

                pendingAmountsRef.current[playerName] = totalAmount;
            }
        } catch (e) { console.error("Error calculating estimate", e); }

        try {
            await updateDoc(doc(db, 'tables', config.tableId), {
                paymentRequests: arrayUnion({
                    playerName,
                    requestedAt: new Date().toISOString()
                })
            });
            setPendingRequests(prev => [...prev, playerName]);
            showToast({ id: uid(), type: 'info', message: 'Đã gửi yêu cầu tới Quản Lý' });
        } catch (e) { console.error(e); showToast({ id: uid(), type: 'error', message: 'Lỗi gửi yêu cầu' }); }
    };

    const initiateAddPlayer = () => {
        const cleanName = newPlayerName.trim();
        if (!cleanName) { showToast({ id: uid(), type: 'error', message: 'Vui lòng nhập tên!' }); return; }

        const currentScores = playersState.map((p, i) => ({
            id: (p as any).id,
            name: (p as any).name,
            score: (total[i] || 0) + (delta[i] || 0)
        }));

        const newPlayerTemp = { id: `p-${Date.now()}`, name: cleanName, score: 0 };
        setBalanceItems([...currentScores, newPlayerTemp]);
        setBalanceAction('ADD');
        setShowBalanceModal(true);
        setIsAddingPlayer(false);
    };

    const initiateRemovePlayer = () => {
        if (exitPlayerIdx === null) return;
        const playerScore = (total[exitPlayerIdx] || 0) + (delta[exitPlayerIdx] || 0);
        if (playerScore === 0) {
            executeRemovePlayer(exitPlayerIdx);
            return;
        }
        const currentScores = playersState
            .map((p, i) => ({
                id: (p as any).id,
                name: (p as any).name,
                score: (total[i] || 0) + (delta[i] || 0)
            }))
            .filter((_, i) => i !== exitPlayerIdx);
        setBalanceItems(currentScores);
        setBalanceAction('REMOVE');
        setPendingRemoveIdx(exitPlayerIdx);
        setShowBalanceModal(true);
        setShowExitModal(false);
    };

    const executeAddPlayer = async (balancedScores: number[]) => {
        await saveTimeOrders();

        const batch = writeBatch(db);

        const newPlayer = { id: `p-${Date.now()}`, name: newPlayerName.trim() };
        const newRoster = [...playersState, newPlayer];

        setPlayersState(newRoster);
        setTotal(balancedScores);
        setDelta(Array(newRoster.length).fill(0));

        const cleanConfig = JSON.parse(JSON.stringify({
            ...config,
            players: newRoster,
            cameraUrl: cameraUrl || null
        }));

        batch.update(doc(db, 'tables', config.tableId), {
            currentStart: serverTimestamp(),
            currentConfig: cleanConfig
        });

        await batch.commit();

        setNewPlayerName('');
        showToast({ id: uid(), type: 'ok', message: `Đã thêm ${newPlayer.name} và cân bằng điểm` });
    };

    const executeRemovePlayer = async (idxToRemove: number, balancedScores?: number[]) => {
        await saveTimeOrders();

        const playerToRemove = playersState[idxToRemove];
        await handleRequestPayment(playerToRemove.name);

        const nextRoster = playersState.filter((_, i) => i !== idxToRemove);

        if (balancedScores) {
            setTotal(prevTotal => {
                let balanceIdx = 0;
                return prevTotal.map((score, i) => {
                    if (i === idxToRemove) return 0;
                    return balancedScores[balanceIdx++];
                });
            });
            setDelta(Array(playersState.length).fill(0));
        } else {
            setDelta(Array(playersState.length).fill(0));
        }

        const cleanConfig = JSON.parse(JSON.stringify({
            ...config,
            players: nextRoster,
            cameraUrl: cameraUrl || null
        }));

        const batch = writeBatch(db);
        batch.update(doc(db, 'tables', config.tableId), {
            currentStart: serverTimestamp(),
            currentConfig: cleanConfig
        });
        await batch.commit();

        setExitPlayerIdx(null);
        setPendingRemoveIdx(null);
        setShowExitModal(false);
        showToast({ id: uid(), type: 'info', message: `Đã gửi bill cho ${playerToRemove.name}. Chờ thu ngân...` });
    };

    const handleSaveBalance = async () => {
        const sum = balanceItems.reduce((s, i) => s + (Number(i.score) || 0), 0);
        if (sum !== 0) {
            showToast({ id: uid(), type: 'error', message: `Tổng điểm phải bằng 0 (Hiện tại: ${sum})` });
            return;
        }
        const finalScores = balanceItems.map(i => i.score);
        if (balanceAction === 'ADD') {
            await executeAddPlayer(finalScores);
        } else if (balanceAction === 'REMOVE' && pendingRemoveIdx !== null) {
            await executeRemovePlayer(pendingRemoveIdx, finalScores);
        } else if (balanceAction === 'ADJUST') {
            await executeAdjustScore(finalScores);
        }
        setShowBalanceModal(false);
        setBalanceItems([]);
        setBalanceAction(null);
    };

    const handleAdjustScore = () => {
        const currentScores = playersState.map((p, i) => ({
            id: (p as any).id,
            name: (p as any).name,
            score: (total[i] || 0) + (delta[i] || 0)
        }));
        setBalanceItems(currentScores);
        setBalanceAction('ADJUST');
        setShowBalanceModal(true);
    };

    const executeAdjustScore = async (balancedScores: number[]) => {
        setTotal(balancedScores);
        setDelta(Array(playersState.length).fill(0));
        showToast({ id: uid(), type: 'ok', message: 'Đã cập nhật điểm' });
    };

    const handleSaveCamera = async () => {
        setCameraUrl(tempCameraUrl);
        setShowCameraModal(false);
        showToast({ id: uid(), type: 'ok', message: 'Đã lưu cấu hình Camera' });
    };

    const confirmPayAndNewGame = async () => {
        if (!config.tableId) return;
        setIsOrdering(true);
        try {
            setFinalPaidAmount(currentGrandTotal);
            await updateDoc(doc(db, "tables", config.tableId), {
                paymentRequests: arrayUnion({
                    playerName: 'KHÁCH XÁC NHẬN ĐÃ CK/TIỀN MẶT (ĐỀN)',
                    amount: currentGrandTotal,
                    requestedAt: new Date().toISOString(),
                    type: 'full_confirm'
                })
            });
            setPaymentStatus('waiting');
            setShowInvoiceModal(false);
        } catch (e) {
            console.error("Error confirming payment:", e);
            alert('Lỗi kết nối!');
        } finally {
            setIsOrdering(false);
        }
    };

    useEffect(() => {
        const q = query(collection(db, 'products'));
        return onSnapshot(q, (snap) => setMenuItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as any))));
    }, []);

    const addToCart = (item: MenuItem) => {
        if (!item || !item.id) return;
        setCart(prev => {
            const existing = prev.find(i => i.id === item.id);
            if (existing) return prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
            return [...prev, { ...item, quantity: 1 }];
        });
    };

    const removeFromCart = (itemId: string) => setCart(prev => prev.filter(i => i.id !== itemId));
    const updateQuantity = (itemId: string, delta: number) => setCart(prev => prev.map(item => item.id === itemId ? { ...item, quantity: Math.max(1, item.quantity + delta) } : item));
    const handlePreSubmitOrder = () => { if (cart.length === 0) return; setShowOrderConfirmModal(true); };

    const handleRealSubmitOrder = async () => {
        setShowOrderConfirmModal(false);
        setIsOrdering(true);
        try {
            const player = playersState[orderingPlayerIdx] as any;
            const orderName = String(player.name || 'Khách').replace(' - Depa', '');
            const safeTotal = cart.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);

            await addDoc(collection(db, "orders"), {
                tableId: config.tableId,
                tableName: config.tableName,
                playerId: player.id,
                items: cart.map(i => ({ id: i.id || 'unknown', name: i.name || 'Món lạ', price: (Number(i.price) || 0), quantity: (Number(i.quantity) || 1) })),
                totalAmount: safeTotal,
                status: 'pending',
                orderedBy: orderName,
                createdAt: serverTimestamp()
            });
            setCart([]); setShowMenuModal(false); showToast({ id: uid(), type: 'ok', message: 'Đã gửi order' }, 900);
        } catch (e) { showToast({ id: uid(), type: 'error', message: 'Lỗi gửi món' }, 1400); } finally { setIsOrdering(false); }
    };

    const openOrderMenu = async (idx: number) => { await ensureAudio(); setOrderingPlayerIdx(idx); setCart([]); setShowMenuModal(true); };
    const handleAnyPointer = async () => { await ensureAudio(); };

    // --- PAYMENT DETAIL MODAL LOGIC ---
    const [paymentPlayerId, setPaymentPlayerId] = useState<string | null>(null);

    const openPaymentModal = async (pId: string) => {
        await ensureAudio();
        setPaymentPlayerId(pId);
    };

    const renderPaymentModal = () => {
        if (!paymentPlayerId) return null;
        const player = playersState.find((p: any) => p.id === paymentPlayerId);
        if (!player) return null;

        const pOrders = ordersByPlayer[paymentPlayerId] || { total: 0, items: [] };
        // Calculate estimated time share for CURRENT segment
        const currentTimeShare = n > 0 ? Math.round(currentRunningTimeCost / n) : 0;

        // Calculate Past Time Orders (from DB)
        const pastTimeOrders = orders.filter(o => o.playerId === paymentPlayerId && (o as any).isTimeCharge && o.status !== 'paid');
        const pastTimeTotal = pastTimeOrders.reduce((s, o) => s + calcTotalAmount(o), 0);

        const totalTimeFee = currentTimeShare + pastTimeTotal;
        const totalAmount = totalTimeFee + pOrders.total;

        return (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-sm animate-fade-in">
                <div className="bg-white text-slate-900 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                    <div className="bg-slate-100 p-4 border-b flex justify-between items-center shrink-0">
                        <h3 className="font-black text-xl uppercase flex items-center gap-2">
                            <Receipt className="text-orange-600" /> Hóa đơn: {player.name}
                        </h3>
                        <button onClick={() => setPaymentPlayerId(null)} className="p-2 bg-white rounded-full hover:bg-slate-200"><X size={20} /></button>
                    </div>

                    <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                        {/* LEFT: BILL DETAILS */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-4 border-b md:border-b-0 md:border-r border-slate-200">
                            {/* TIME FEE SECTION */}
                            <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                                <div className="flex justify-between items-center mb-2">
                                    <span className="font-bold text-slate-600 flex items-center gap-2"><Clock size={16} /> Tiền giờ hiện tại ({Math.floor(totalElapsedSec / 60)}p)</span>
                                    <span className="font-mono font-bold text-blue-600">{fmtVND(currentTimeShare)}</span>
                                </div>
                                {pastTimeTotal > 0 && (
                                    <div className="flex justify-between items-center border-t border-blue-200 pt-2">
                                        <span className="font-bold text-slate-500 text-sm">Giờ các vòng trước</span>
                                        <span className="font-mono font-bold text-slate-600 text-sm">{fmtVND(pastTimeTotal)}</span>
                                    </div>
                                )}
                            </div>

                            {/* MENU SECTION */}
                            <div className="space-y-2">
                                <div className="font-bold text-slate-700 border-b pb-1 uppercase text-xs">Menu & Dịch vụ</div>
                                {pOrders.items.length === 0 ? (
                                    <div className="text-slate-400 italic text-sm">Chưa gọi món nào</div>
                                ) : (
                                    pOrders.items.map((item, idx) => (
                                        <div key={idx} className="flex justify-between items-center text-sm">
                                            <div className="flex gap-2">
                                                <span className="font-bold text-slate-800">{item.quantity}x</span>
                                                <span>{item.name}</span>
                                            </div>
                                            <div className="font-mono text-slate-600">{fmtVND(item.price * item.quantity)}</div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* TOTAL */}
                            <div className="pt-4 border-t-2 border-dashed border-slate-300 mt-auto">
                                <div className="flex justify-between items-end">
                                    <span className="font-black text-xl text-slate-800 uppercase">Tổng cộng</span>
                                    <span className="font-black text-3xl text-orange-600">{fmtVND(totalAmount)}</span>
                                </div>
                            </div>
                        </div>

                        {/* RIGHT: QR CODE */}
                        <div className="w-full md:w-[350px] bg-slate-50 flex flex-col p-6 items-center justify-center text-center shrink-0">
                            <h4 className="font-black text-slate-400 uppercase tracking-widest mb-4">Quét mã thanh toán</h4>
                            <div className="bg-white p-3 rounded-2xl shadow-lg border-2 border-slate-200 mb-4">
                                <img
                                    src={`https://img.vietqr.io/image/${BANK_CONFIG.BANK_ID}-${BANK_CONFIG.ACCOUNT_NO}-${BANK_CONFIG.TEMPLATE}.png?amount=${totalAmount}&addInfo=${encodeURIComponent(`${(config as any).tableName} ${player.name} TT`)}&accountName=${encodeURIComponent(BANK_CONFIG.ACCOUNT_NAME)}`}
                                    className="w-48 h-48 object-contain"
                                    alt="QR Code"
                                />
                            </div>
                            <div className="bg-white/50 border border-slate-200 px-4 py-2 rounded-xl mb-6 w-full">
                                <p className="text-xs text-slate-400 font-bold uppercase">Số tiền cần chuyển</p>
                                <p className="text-2xl font-black text-blue-600 font-mono">{fmtVND(totalAmount)}</p>
                            </div>

                            <div className="w-full grid grid-cols-1 gap-2">
                                <button
                                    onClick={async () => {
                                        await handleRequestPayment(player.name);
                                        setPaymentPlayerId(null);
                                    }}
                                    className="w-full py-3 rounded-xl font-black bg-orange-600 text-white shadow-lg hover:bg-orange-700 active:scale-95 flex items-center justify-center gap-2"
                                >
                                    <BellRing size={20} /> GỌI THANH TOÁN
                                </button>
                                <button onClick={() => setPaymentPlayerId(null)} className="py-3 rounded-xl font-bold bg-white border border-slate-300 text-slate-500 hover:bg-slate-100">
                                    Quay lại
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="h-screen bg-gray-950 flex flex-col overflow-hidden" onPointerDown={handleAnyPointer}>
            {/* HEADER */}
            <div className="sticky top-0 z-20 bg-gray-950 border-b border-gray-800 shrink-0">
                <div className="relative px-2 py-2 flex items-center justify-between gap-2 h-[10vh]">
                    {/* LEFT GROUP */}
                    <div className="flex items-center gap-2">
                        <button
                            className={`h-[7vh] aspect-square rounded-xl text-white flex items-center justify-center active:scale-[0.98] ${cameraUrl ? 'bg-sky-600' : 'bg-gray-700'}`}
                            onClick={() => { setTempCameraUrl(cameraUrl); setShowCameraModal(true); }}
                        >
                            <Camera className="h-[4vh] w-[4vh]" />
                        </button>
                        <button className={`h-[5vh] aspect-square rounded-xl flex items-center justify-center active:scale-[0.98] ${isUnlocked.current ? 'bg-lime-600 text-white' : 'bg-gray-800 text-white'}`} onClick={handleAnyPointer}><Volume2 className="h-4 w-4" /></button>
                        <button
                            className="h-[7vh] px-4 rounded-xl bg-indigo-600 text-white font-bold flex items-center justify-center gap-2 active:scale-[0.98] shadow-md hover:bg-indigo-700 disabled:bg-gray-700 disabled:text-gray-500 uppercase"
                            disabled={playersState.length >= 5}
                            onClick={() => { setIsAddingPlayer(true); setNewPlayerName(''); }}
                        >
                            <PlusIcon className="h-5 w-5" /> THÊM NGƯỜI
                        </button>
                    </div>

                    {/* CENTER GROUP - ABSOLUTE CENTER */}
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-2 z-10">
                        <button className="h-[7vh] px-4 rounded-xl bg-emerald-600 text-white text-[2.5vmin] font-black flex items-center justify-center gap-2 active:scale-[0.98] shadow-lg border-2 border-emerald-400" onClick={commitRound}><CheckCircle2 className="h-[3vh] w-[3vh]" /> GHI ĐIỂM</button>
                        <button className="h-[7vh] px-4 rounded-xl bg-slate-700 text-white text-[2.5vmin] font-black flex items-center justify-center gap-2 active:scale-[0.98] shadow-lg border-2 border-slate-500 hover:bg-slate-600" onClick={handleAdjustScore}><Settings2 className="h-[3vh] w-[3vh]" /> SỬA</button>
                    </div>

                    {/* RIGHT GROUP */}
                    <div className="flex items-center gap-2">
                        <div className="hidden sm:block text-right">
                            <div className="font-black text-white px-2 tracking-wide truncate" style={{ fontSize: '2vmin' }}>{(config as any).tableName || 'BÀN'} • {((config as any).type === 'pool') ? 'THEO BÀI' : 'ĐÁNH ĐỀN'}</div>
                        </div>
                        <button className="h-[7vh] px-4 rounded-xl bg-orange-500 text-white font-black flex items-center justify-center gap-2 active:scale-95 shadow-lg uppercase" onClick={() => setShowInvoiceModal(true)}><QrCode className="h-[3vh] w-[3vh]" /> T.TOÁN</button>
                    </div>
                </div>
            </div>

            {toast && <div className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl shadow-lg border text-sm font-black ${toast.type === 'error' ? 'bg-red-600 text-white' : toast.type === 'info' ? 'bg-blue-500 text-white' : 'bg-emerald-500 text-white'}`}>{toast.message}</div>}

            <div className="flex-1 w-full overflow-hidden p-1">
                <div className="grid gap-1 w-full h-full" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                    {playersState.map((p, idx) => {
                        const oldScore = total[idx] ?? 0;
                        const liveScore = (total[idx] || 0) + (delta[idx] || 0);

                        const pId = (p as any).id;
                        const g = ordersByPlayer[pId] || { total: 0, items: [] };
                        const generalTotal = ordersByPlayer['general']?.total || 0;
                        const sharedGeneral = n > 0 ? Math.round(generalTotal / n) : 0;

                        const due = currentSegmentShare + g.total + sharedGeneral;
                        const isOrange = idx % 2 === 1;

                        const isPendingExit = pendingRequests.includes((p as any).name);

                        return (
                            <div key={pId} className="rounded-xl border border-gray-800 bg-gray-900 text-white overflow-hidden flex flex-col h-full shadow-lg relative">

                                {isPendingExit && (
                                    <div className="absolute inset-0 bg-black/80 z-50 flex flex-col items-center justify-center text-center p-4 backdrop-blur-sm animate-fade-in">
                                        <Loader2 size={48} className="text-yellow-500 animate-spin mb-4" />
                                        <h3 className="text-xl font-black text-yellow-500 uppercase mb-2">Đang chờ thu ngân...</h3>
                                        <p className="text-sm text-gray-400">Vui lòng đợi giây lát</p>
                                    </div>
                                )}

                                <div className="h-[6vh] bg-gray-200 text-black flex items-center justify-between px-2 font-black uppercase shrink-0" style={{ fontSize: '3vmin' }}>
                                    <button className="p-1 rounded hover:bg-black/10 active:bg-black/20" onClick={() => { setEditNameIdx(idx); setTempName((p as any).name); }}><Pencil size={16} /></button>
                                    <span className="truncate">{(p as any).name}</span>
                                    <div className="w-4"></div>
                                </div>
                                <div className={`flex-1 p-2 flex flex-col justify-center ${isOrange ? 'bg-orange-500 text-white' : 'bg-white text-black'}`}>
                                    <div className="flex justify-between items-center mb-1"><button className="font-black w-[5vh] h-[5vh] bg-black/10 rounded-full flex items-center justify-center text-[2vmin]" onClick={() => applyDelta(idx, -5)}>-5</button><div className="text-center"><div className="text-[1.5vmin] font-bold opacity-60 uppercase">Điểm cũ</div><div className="font-black leading-none text-[3vmin]">{oldScore}</div></div><button className="font-black w-[5vh] h-[5vh] bg-black/10 rounded-full flex items-center justify-center text-[2vmin]" onClick={() => applyDelta(idx, +5)}>+5</button></div>
                                    <div className="flex-1 flex items-center justify-center relative min-h-0">
                                        <button className="absolute inset-y-0 left-0 w-1/2" onClick={() => applyDelta(idx, -1)} /><button className="absolute inset-y-0 right-0 w-1/2" onClick={() => applyDelta(idx, +1)} /><div className="font-black leading-none select-none" style={{ fontSize: '15vmin' }}>{liveScore}</div>
                                    </div>
                                    <button className="w-full h-[6vh] mb-1 bg-black/20 rounded-lg font-black flex items-center justify-center gap-2 shrink-0 active:scale-95 transition-transform text-[2vmin]" onClick={() => openOrderMenu(idx)}><Utensils className="h-[2vmin] w-[2vmin]" /> GỌI MÓN</button>
                                </div>
                                <div className="bg-slate-950 border-t border-white/10 shrink-0 flex flex-col h-[30vh]">
                                    <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs custom-scrollbar pr-1">
                                        {g.items.map((it, i) => (<div key={`item-${i}`} className="flex justify-between text-slate-300"><span>{it.name} <span className="text-slate-500">x{it.quantity}</span></span><span className="text-white">{fmtVND(it.price * it.quantity)}</span></div>))}

                                        {/* Hiển thị phí chung (như phí chuyển bàn) - Hiển thị phần chia đầu người */}
                                        {ordersByPlayer['general']?.items.map((it, i) => (
                                            <div key={`gen-${i}`} className="flex justify-between text-slate-400 italic bg-white/5 px-1 rounded">
                                                <span>{it.name} (Chia {n})</span>
                                                <span>{fmtVND(Math.round((it.price * it.quantity) / n))}</span>
                                            </div>
                                        ))}

                                        {currentSegmentShare > 0 && (<div className="flex justify-between text-emerald-400 font-bold border-t border-white/10 pt-1 mt-1"><span>Giờ hiện tại ({n} người)</span><span>{fmtVND(currentSegmentShare)}</span></div>)}
                                    </div>
                                </div>
                                <div className="p-2 border-t border-white/10 bg-slate-900">
                                    <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Tổng Bill Cũ</span><span>{fmtVND(g.total)}</span></div>
                                    <div className="flex justify-between text-[10px] text-slate-400 mb-1"><span>Giờ Đang Chạy</span><span>{fmtVND(currentSegmentShare)}</span></div>
                                    <div className="flex justify-between items-center pt-2 border-t border-white/10"><div className="text-xl font-black text-white">{fmtVND(due)}</div><button className="px-3 py-1.5 bg-blue-600 rounded-lg font-bold text-xs text-white hover:bg-blue-700 active:scale-95 shadow-md uppercase tracking-wide" onClick={() => openPaymentModal(pId)}>Thanh toán</button></div>
                                </div>
                            </div>
                        );
                    })}
                </div>
                {renderPaymentModal()}
            </div>

            {/* --- PREMIUM GLOBAL PAYMENT OVERLAYS --- */}
            {
                paymentStatus === 'waiting' && (
                    <div className="fixed inset-0 z-[999] flex items-center justify-center p-6 animate-fade-in">
                        <div className="absolute inset-0 bg-black/40 backdrop-blur-xl"></div>
                        <div className="relative bg-white/10 border border-white/20 p-12 rounded-[3rem] shadow-2xl flex flex-col items-center max-w-2xl w-full text-center backdrop-blur-2xl">
                            <div className="relative mb-8">
                                <div className="absolute inset-0 bg-orange-500 blur-2xl opacity-20 animate-pulse"></div>
                                <Loader2 size={80} className="text-orange-500 animate-spin relative z-10" />
                            </div>
                            <h2 className="text-4xl font-black text-white uppercase mb-4 tracking-tighter">Đang chờ xác nhận</h2>
                            <p className="text-xl text-white/60 font-medium mb-8">Vui lòng đợi trong giây lát, hệ thống đang xử lý giao dịch của bạn...</p>
                            <div className="bg-white/5 border border-white/10 px-8 py-4 rounded-2xl">
                                <p className="text-xs text-white/40 uppercase font-black tracking-widest mb-1">Số tiền thanh toán</p>
                                <p className="text-3xl font-black text-orange-400 font-mono">{finalPaidAmount.toLocaleString()}đ</p>
                            </div>
                        </div>
                    </div>
                )
            }

            {
                paymentStatus === 'success' && (
                    <div className="fixed inset-0 z-[999] flex items-center justify-center p-6 animate-fade-in">
                        <div className="absolute inset-0 bg-emerald-600/90 backdrop-blur-2xl"></div>
                        <div className="relative flex flex-col items-center text-center">
                            <div className="bg-white p-6 rounded-full shadow-2xl mb-8 animate-bounce">
                                <CheckCircle2 size={100} className="text-emerald-600" />
                            </div>
                            <h2 className="text-6xl font-black text-white uppercase mb-4 tracking-tighter drop-shadow-2xl">Thành công!</h2>
                            <div className="bg-black/20 backdrop-blur-md px-12 py-6 rounded-[2.5rem] border border-white/20 mb-8">
                                <p className="text-8xl font-black text-yellow-300 font-mono tracking-tighter">
                                    {finalPaidAmount.toLocaleString()}đ
                                </p>
                            </div>
                            <p className="text-2xl text-white/80 font-bold uppercase tracking-widest mb-12">Hệ thống sẽ tự động quay lại sau vài giây</p>
                            <Loader2 className="text-white/40 animate-spin" size={32} />
                        </div>
                    </div>
                )
            }

            {/* --- INDIVIDUAL PAYMENT SUCCESS OVERLAY --- */}
            {individualPaymentSuccess && (
                <div className="fixed inset-0 z-[1000] flex items-center justify-center p-6 animate-fade-in pointer-events-none">
                    <div className="bg-slate-900/95 backdrop-blur-xl p-10 rounded-[2.5rem] shadow-2xl text-center border-2 border-emerald-500/50 flex flex-col items-center animate-in zoom-in-50 duration-300">
                        <div className="w-20 h-20 bg-emerald-500 rounded-full flex items-center justify-center mb-6 shadow-[0_0_20px_rgba(16,185,129,0.5)]">
                            <CheckCircle2 size={40} className="text-white" />
                        </div>
                        <h3 className="text-3xl font-black text-white uppercase mb-2">{individualPaymentSuccess.name}</h3>
                        <p className="text-lg text-emerald-400 font-bold uppercase tracking-wider mb-6">Đã thanh toán thành công</p>
                        <div className="bg-black/40 px-8 py-4 rounded-2xl border border-white/10">
                            <p className="text-5xl font-black text-yellow-400 font-mono tracking-tighter">{fmtVND(individualPaymentSuccess.amount)}</p>
                        </div>
                    </div>
                </div>
            )
            }

            {/* --- INVOICE MODAL (GENERIC STYLE) --- */}
            {
                showInvoiceModal && (
                    <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-[100] p-4 backdrop-blur-md">
                        <div className="bg-white text-slate-800 w-full max-w-6xl rounded-3xl overflow-hidden shadow-2xl flex flex-col md:flex-row h-[90vh]">
                            <div className="flex-1 flex flex-col border-r bg-gray-50/50 overflow-hidden">
                                <div className="bg-slate-900 p-4 flex justify-between items-center text-white shrink-0">
                                    <div className="flex items-center gap-3">
                                        <ShoppingBag size={24} />
                                        <div>
                                            <h3 className="font-black text-xl uppercase">Hóa Đơn Chi Tiết</h3>
                                            <p className="text-xs opacity-60 font-mono">{(config as any).tableName}</p>
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <button onClick={() => setShowInvoiceModal(false)} className="p-1 hover:bg-white/10 rounded"><X /></button>
                                    </div>
                                </div>

                                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                                    {playersState.map((p, idx) => {
                                        const pId = (p as any).id;
                                        const g = ordersByPlayer[pId] || { total: 0, items: [] };
                                        const generalTotal = ordersByPlayer['general']?.total || 0;
                                        const sharedGeneral = playersState.length > 0 ? Math.round(generalTotal / playersState.length) : 0;
                                        const devidedTime = Math.round(currentRunningTimeCost / playersState.length);
                                        const due = devidedTime + g.total + sharedGeneral;
                                        const activeOrdersForThisP = getActiveOrdersForPlayer(pId);

                                        return (
                                            <div key={pId} className="bg-white border-2 border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                                                <div className="bg-slate-100 px-4 py-2 font-black border-b flex justify-between items-center uppercase text-slate-700">
                                                    <span>{(p as any).name}</span>
                                                    <span className="text-blue-600">{fmtVND(due)}</span>
                                                </div>
                                                <div className="p-4 space-y-2">
                                                    {isManagingOrders ? (
                                                        <div className="space-y-2">
                                                            {activeOrdersForThisP.map(order => (
                                                                (order.items || []).map((item, itemIdx) => (
                                                                    <div key={`${order.id}_${itemIdx}`} className="flex justify-between items-center bg-gray-50 p-2 rounded border">
                                                                        <div className="min-w-0">
                                                                            <div className="font-bold truncate">{item.name}</div>
                                                                            {(!(item as any).isTimeFee) ? (
                                                                                <div className="text-xs text-slate-500">
                                                                                    {item.quantity} x {fmtVND(item.price)}
                                                                                </div>
                                                                            ) : null}
                                                                        </div>
                                                                        <div className="font-black">{fmtVND(item.price * item.quantity)}</div>
                                                                        <div className="flex items-center gap-2">
                                                                            <div className="flex items-center bg-white border rounded">
                                                                                <button className="px-2 py-1 text-red-500" onClick={() => handleUpdateOrderItem(order.id!, itemIdx, 'quantity', item.quantity - 1)}>-</button>
                                                                                <span className="w-8 text-center font-bold">{item.quantity}</span>
                                                                                <button className="px-2 py-1 text-green-600" onClick={() => handleUpdateOrderItem(order.id!, itemIdx, 'quantity', item.quantity + 1)}>+</button>
                                                                            </div>
                                                                            <button onClick={() => handleDeleteOrderItem(order.id!, itemIdx)} className="p-2 text-red-500 hover:bg-red-50 rounded"><Trash2 size={18} /></button>
                                                                        </div>
                                                                    </div>
                                                                )
                                                                ))
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <>
                                                            {g.items.map((it: any, i) => (
                                                                <div key={i} className="flex justify-between text-sm">
                                                                    <span className="text-slate-600">{it.name} {(!it.metadata?.isTimeFee) ? `x${it.quantity}` : ''}</span>
                                                                    <span className="font-bold">{fmtVND(it.price * it.quantity)}</span>
                                                                </div>
                                                            ))}
                                                            {ordersByPlayer['general']?.items.map((it, i) => (
                                                                <div key={`gen-${i}`} className="flex justify-between text-sm text-slate-400 italic">
                                                                    <span>{it.name} (Chia {playersState.length})</span>
                                                                    <span>{fmtVND(Math.round((it.price * it.quantity) / playersState.length))}</span>
                                                                </div>
                                                            ))}
                                                            <div className="flex justify-between text-sm text-emerald-600 pt-1 border-t border-slate-100">
                                                                <span className="italic">Tiền giờ tạm tính ({playersState.length} người)</span>
                                                                <span className="font-bold">{fmtVND(devidedTime)}</span>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="p-4 bg-slate-100 border-t shrink-0">
                                    <div className="flex justify-between items-center bg-white p-4 rounded-xl border-2 border-slate-300">
                                        <span className="text-slate-500 font-bold uppercase">Tổng cộng toàn bàn</span>
                                        <span className="text-3xl font-black text-slate-900">{fmtVND(currentGrandTotal)}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="w-full md:w-[400px] bg-slate-50 flex flex-col p-8 items-center justify-center text-center">
                                <h4 className="font-black text-slate-400 uppercase tracking-widest mb-4">Quét mã thanh toán</h4>
                                <div className="bg-white p-4 rounded-3xl shadow-xl border-2 border-slate-200 mb-6">
                                    <img
                                        src={`https://img.vietqr.io/image/${BANK_CONFIG.BANK_ID}-${BANK_CONFIG.ACCOUNT_NO}-${BANK_CONFIG.TEMPLATE}.png?amount=${currentGrandTotal}&addInfo=${encodeURIComponent(`${(config as any).tableName} TT`)}&accountName=${encodeURIComponent(BANK_CONFIG.ACCOUNT_NAME)}`}
                                        className="w-64 h-64 object-contain"
                                        alt="QR Code"
                                    />
                                </div>
                                <div className="space-y-2 mb-8">
                                    <div className="text-3xl font-black text-blue-600">{fmtVND(currentGrandTotal)}</div>
                                    <div className="text-sm font-bold text-slate-400 uppercase tracking-tight">{BANK_CONFIG.ACCOUNT_NAME}</div>
                                </div>
                                <div className="w-full space-y-3">
                                    <button
                                        onClick={confirmPayAndNewGame}
                                        className="w-full py-4 bg-slate-900 text-white rounded-2xl font-black text-lg shadow-xl hover:bg-slate-800 active:scale-95 transition-all flex items-center justify-center gap-2"
                                    >
                                        <CheckCircle2 /> XÁC NHẬN THANH TOÁN
                                    </button>
                                    <button
                                        onClick={() => setShowInvoiceModal(false)}
                                        className="w-full py-3 bg-white border-2 border-slate-200 text-slate-500 rounded-2xl font-bold hover:bg-slate-50 transition-all"
                                    >
                                        QUAY LẠI
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* --- CAMERA MODAL --- */}
            {
                showCameraModal && (
                    <div className="fixed inset-0 z-[90] bg-black/95 flex items-center justify-center p-4">
                        <div className="w-full max-w-4xl bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
                            <div className="p-4 bg-slate-800 flex justify-between items-center border-b border-slate-700">
                                <h3 className="text-white font-bold text-lg flex items-center gap-2"><Video className="text-sky-500" /> Camera Bàn</h3>
                                <button onClick={() => setShowCameraModal(false)} className="text-slate-400 hover:text-white"><X /></button>
                            </div>
                            <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
                                {(cameraUrl === 'local_device' || tempCameraUrl === 'local_device') ? (
                                    <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
                                ) : (
                                    cameraUrl ? (
                                        <div className="w-full h-full relative group cursor-pointer" onClick={() => setShowCameraFullScreen(true)}>
                                            <iframe
                                                src={cameraUrl}
                                                className="w-full h-full border-0 pointer-events-none"
                                                scrolling="no"
                                                title="Camera Feed"
                                            />
                                            <div className="absolute inset-0 bg-transparent z-10"></div>
                                            <div className="absolute top-2 right-2 bg-black/50 p-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity z-20">
                                                <Maximize2 size={16} className="text-white" />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="text-slate-500 flex flex-col items-center">
                                            <Video size={48} className="mb-2 opacity-20" />
                                            <p>Chưa có tín hiệu Camera</p>
                                        </div>
                                    )
                                )}
                            </div>
                            <div className="p-4 bg-slate-800 border-t border-slate-700 flex flex-col gap-3">
                                <div className="flex flex-col sm:flex-row gap-3">
                                    <input
                                        className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-4 py-3 text-white focus:border-sky-500 outline-none"
                                        placeholder="Nhập URL Camera (MJPEG)..."
                                        value={tempCameraUrl === 'local_device' ? '' : tempCameraUrl}
                                        onChange={(e) => setTempCameraUrl(e.target.value)}
                                    />
                                    <button
                                        onClick={startLocalWebcam}
                                        className="bg-slate-700 hover:bg-slate-600 text-white px-4 py-3 rounded-lg font-bold flex items-center justify-center gap-2 active:scale-95 transition-all whitespace-nowrap"
                                    >
                                        <Webcam size={18} /> Dùng Webcam Laptop
                                    </button>
                                </div>
                                <button
                                    onClick={handleSaveCamera}
                                    className="w-full bg-sky-600 hover:bg-sky-500 text-white px-6 py-3 rounded-lg font-bold flex items-center justify-center gap-2 active:scale-95 transition-all"
                                >
                                    <Save size={18} /> Lưu Cấu Hình
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* --- BALANCE MODAL (POPUP CÂN BẰNG ĐIỂM) --- */}
            {
                showBalanceModal && (
                    <div className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center p-4">
                        <div className="bg-slate-800 w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-700 overflow-hidden animate-fade-in">
                            <div className="p-4 bg-slate-900 border-b border-slate-700 flex justify-between items-center">
                                <h3 className="text-xl font-black text-white uppercase flex items-center gap-2">
                                    <Scale className="text-yellow-500" />
                                    {balanceAction === 'ADD' ? 'Cân bằng (Thêm người)' : balanceAction === 'REMOVE' ? 'Cân bằng (Bớt người)' : 'Chỉnh sửa điểm (Cân bằng = 0)'}
                                </h3>
                                <button onClick={() => { setShowBalanceModal(false); setBalanceItems([]); setIsAddingPlayer(false); }} className="text-slate-400 hover:text-white"><X /></button>
                            </div>

                            <div className="p-6">
                                <p className="text-slate-400 text-sm mb-4 text-center">Điều chỉnh điểm sao cho <strong className="text-white">TỔNG = 0</strong> để tiếp tục.</p>

                                <div className="space-y-3 max-h-[50vh] overflow-y-auto custom-scrollbar pr-2">
                                    {balanceItems.map((item, idx) => (
                                        <div key={item.id} className="flex items-center justify-between bg-slate-700 p-3 rounded-xl border border-slate-600">
                                            <span className="font-bold text-lg text-white uppercase">{item.name}</span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    className="w-10 h-10 bg-slate-600 rounded-lg font-bold hover:bg-slate-500 active:scale-95 text-xl"
                                                    onClick={() => {
                                                        const newItems = [...balanceItems];
                                                        newItems[idx].score -= 5;
                                                        setBalanceItems(newItems);
                                                    }}
                                                >-5</button>
                                                <input
                                                    type="number"
                                                    value={item.score}
                                                    onChange={(e) => {
                                                        const val = parseInt(e.target.value) || 0;
                                                        const newItems = [...balanceItems];
                                                        newItems[idx].score = val;
                                                        setBalanceItems(newItems);
                                                    }}
                                                    className="w-24 text-center bg-slate-900 border border-slate-500 rounded-lg py-2 font-black text-xl text-yellow-400 outline-none focus:border-yellow-500"
                                                />
                                                <button
                                                    className="w-10 h-10 bg-slate-600 rounded-lg font-bold hover:bg-slate-500 active:scale-95 text-xl"
                                                    onClick={() => {
                                                        const newItems = [...balanceItems];
                                                        newItems[idx].score += 5;
                                                        setBalanceItems(newItems);
                                                    }}
                                                >+5</button>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="mt-6 pt-4 border-t border-slate-700 flex flex-col items-center">
                                    <div className="flex items-center gap-2 text-lg mb-4">
                                        <span className="font-bold text-slate-400">TỔNG HIỆN TẠI:</span>
                                        <span className={`font-black text-3xl ${balanceItems.reduce((s, i) => s + i.score, 0) === 0 ? 'text-green-500' : 'text-red-500'}`}>
                                            {balanceItems.reduce((s, i) => s + i.score, 0)}
                                        </span>
                                    </div>

                                    <button
                                        onClick={handleSaveBalance}
                                        disabled={balanceItems.reduce((s, i) => s + i.score, 0) !== 0}
                                        className="w-full py-4 rounded-xl font-black text-xl shadow-lg transition-all bg-green-600 hover:bg-green-500 text-white disabled:bg-slate-600 disabled:text-slate-400 disabled:cursor-not-allowed"
                                    >
                                        XÁC NHẬN & LƯU
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {showMenuModal && (<div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[55] p-4" onClick={() => setShowMenuModal(false)}><div className="bg-white text-slate-800 p-6 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}><div className="flex justify-between items-center mb-4 pb-2 border-b"><h3 className="font-bold text-2xl uppercase">Menu • {(playersState[orderingPlayerIdx] as any)?.name}</h3><button onClick={() => setShowMenuModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button></div><div className="flex-1 flex flex-col lg:flex-row overflow-hidden"><div className="flex-1 overflow-y-auto pr-4 space-y-3 custom-scrollbar">{(menuItems || []).map(item => { if (!item) return null; return (<div key={item.id} className="flex justify-between items-center border p-3 rounded-lg shadow-sm hover:border-blue-300 transition-colors"><div><p className="font-bold text-gray-800 text-lg">{item.name || 'Món không tên'}</p><p className="text-sm text-gray-500">{(Number(item.price) || 0).toLocaleString()}đ / {item.unit || ''}</p></div><button onClick={() => addToCart(item)} className="bg-blue-500 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1 hover:bg-blue-600 transition active:scale-95"><Plus size={18} /> Thêm</button></div>); })}</div><div className="w-full lg:w-96 bg-gray-100 p-4 rounded-lg flex flex-col border ml-0 lg:ml-4 mt-4 lg:mt-0 shrink-0"><h4 className="font-bold text-lg mb-3 border-b pb-2 flex items-center gap-2 text-blue-600"><ShoppingBag size={20} /> Giỏ hàng ({cart.length})</h4><div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">{cart.length === 0 ? (<div className="h-full flex flex-col items-center justify-center text-gray-400 italic"><ShoppingBag size={48} className="mb-2 opacity-20" />Chưa có món nào</div>) : (cart.map(item => (<div key={item.id} className="flex items-center justify-between p-3 bg-white rounded-lg shadow-sm border border-gray-200"><div className="flex-1 pr-2"><p className="font-bold text-sm leading-tight text-gray-800">{item.name}</p><p className="text-xs text-gray-500 font-bold">{((Number(item.price) || 0) * (Number(item.quantity) || 1)).toLocaleString()}đ</p></div><div className="flex items-center gap-1 bg-gray-50 rounded-lg p-1 border"><button onClick={() => updateQuantity(item.id, -1)} className="w-8 h-8 flex items-center justify-center bg-white rounded shadow-sm text-red-500 hover:bg-red-50 disabled:opacity-50" disabled={item.quantity <= 1}><Minus size={16} /></button><span className="font-black w-8 text-center text-lg">{item.quantity}</span><button onClick={() => updateQuantity(item.id, 1)} className="w-8 h-8 flex items-center justify-center bg-white rounded shadow-sm text-green-600 hover:bg-green-50"><Plus size={16} /></button></div><button onClick={() => removeFromCart(item.id)} className="ml-2 text-gray-400 hover:text-red-500 p-1"><Trash2 size={18} /></button></div>)))}</div><div className="mt-4 pt-4 border-t border-gray-300"><div className="flex justify-between items-center text-xl font-black mb-4"><span className="text-gray-600">TỔNG:</span><span className="text-orange-600">{cart.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0).toLocaleString()}đ</span></div><button onClick={handlePreSubmitOrder} disabled={cart.length === 0 || isOrdering} className="w-full bg-green-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-green-700 disabled:bg-gray-400 shadow-lg active:scale-95 transition-all text-lg">{isOrdering ? 'Đang gửi...' : <><CheckCircle2 size={22} /> XÁC NHẬN GỌI MÓN</>}</button></div></div></div></div></div>)}
            {showOrderConfirmModal && (<div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[80] p-4"><div className="bg-white text-slate-800 p-6 rounded-xl w-80 text-center shadow-2xl scale-100 animate-fade-in"><h4 className="font-bold text-xl mb-3 text-gray-800">Xác nhận Order?</h4><p className="text-gray-600 mb-6">Món sẽ được gửi xuống bếp và tính vào bill.</p><div className="flex gap-3"><button onClick={() => setShowOrderConfirmModal(false)} className="flex-1 bg-gray-200 py-3 rounded-lg font-bold text-gray-600 hover:bg-gray-300">Hủy</button><button onClick={handleRealSubmitOrder} className="flex-1 bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 shadow-lg">Đồng ý</button></div></div></div>)}
            {editNameIdx !== null && (<div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4" onClick={() => setEditNameIdx(null)}><div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl" onClick={e => e.stopPropagation()}><h3 className="text-xl font-bold mb-4 text-center text-slate-800 uppercase">Đổi tên cơ thủ</h3><input autoFocus className="w-full p-3 border-2 border-gray-300 rounded-xl text-lg font-bold text-center mb-4 text-black uppercase" value={tempName} onChange={e => setTempName(e.target.value)} /><div className="flex gap-2"><button onClick={() => setEditNameIdx(null)} className="flex-1 py-3 bg-gray-200 rounded-xl font-bold text-slate-600">Hủy</button><button onClick={() => { setPlayersState(prev => { const next = [...prev]; next[editNameIdx] = { ...next[editNameIdx], name: tempName }; return next; }); setEditNameIdx(null); }} className="flex-1 py-3 bg-blue-600 text-white rounded-xl font-bold shadow-lg">Lưu</button></div></div></div>)}
            {isAddingPlayer && (<div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4" onClick={() => setIsAddingPlayer(false)}><div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl animate-fade-in" onClick={e => e.stopPropagation()}><h3 className="text-xl font-black mb-4 text-center text-slate-800 uppercase">Thêm người chơi</h3><input autoFocus className="w-full p-3 border-2 border-gray-300 rounded-xl text-lg font-bold text-center mb-4 text-black outline-none focus:border-blue-500 uppercase" placeholder="Nhập tên..." value={newPlayerName} onChange={e => setNewPlayerName(e.target.value)} onKeyDown={e => e.key === 'Enter' && initiateAddPlayer()} /><div className="flex gap-2"><button onClick={() => setIsAddingPlayer(false)} className="flex-1 py-3 bg-gray-200 rounded-xl font-bold text-slate-600 hover:bg-gray-300">Hủy</button><button onClick={initiateAddPlayer} className="flex-1 py-3 bg-green-600 text-white rounded-xl font-bold shadow-lg hover:bg-green-700">Tiếp tục</button></div></div></div>)}
            {
                showExitModal && (
                    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4" onClick={() => setShowExitModal(false)}>
                        <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-fade-in" onClick={e => e.stopPropagation()}>
                            <div className="bg-rose-600 p-4 text-white text-center"><h3 className="font-bold text-xl uppercase tracking-wider flex items-center justify-center gap-2"><UserMinus size={24} /> {exitPlayerIdx === null ? 'Chọn người nghỉ' : 'Xác nhận nghỉ'}</h3></div>
                            <div className="p-6">
                                {exitPlayerIdx === null ? (
                                    <div className="grid grid-cols-2 gap-3">{playersState.map((p, idx) => (<button key={idx} onClick={() => setExitPlayerIdx(idx)} className="p-4 bg-gray-100 rounded-xl font-bold text-slate-700 border-2 border-transparent hover:border-rose-500 hover:bg-rose-50 hover:text-rose-600 transition-all uppercase">{p.name}</button>))}</div>
                                ) : (
                                    <div className="space-y-4">
                                        <div className="text-center mb-4"><div className="text-sm text-gray-500">Người chơi</div><div className="text-2xl font-black text-slate-800 uppercase">{playersState[exitPlayerIdx].name}</div></div>
                                        <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-2 text-sm">{(() => { const pName = normalizeName(playersState[exitPlayerIdx].name); const pId = (playersState[exitPlayerIdx] as any).id; const g = ordersByPlayer[pId] || { total: 0, items: [] }; const generalTotal = ordersByPlayer['general']?.total || 0; const sharedGeneral = n > 0 ? Math.round(generalTotal / n) : 0; const finalDue = currentSegmentShare + g.total + sharedGeneral; return (<><div className="flex justify-between text-gray-600"><span>Tiền giờ ({n} người)</span><span className="font-bold">{fmtVND(currentSegmentShare)}</span></div>{sharedGeneral > 0 && <div className="flex justify-between text-gray-400 italic"><span>Phí chung (Chuyển bàn, v.v.)</span><span>{fmtVND(sharedGeneral)}</span></div>}{g.items.length > 0 && (<div className="border-t border-gray-200 pt-2 mt-2"><div className="text-xs font-bold text-gray-400 uppercase mb-1">Món ăn / Giờ cũ</div>{g.items.map((it, i) => (<div key={i} className="flex justify-between text-gray-600"><span>{it.name} x{it.quantity}</span><span>{fmtVND(it.price * it.quantity)}</span></div>))}</div>)}<div className="flex justify-between items-center border-t border-gray-300 pt-3 mt-2"><span className="font-bold text-lg text-slate-800">CẦN TRẢ</span><span className="font-black text-2xl text-rose-600">{fmtVND(finalDue)}</span></div></>); })()}</div>
                                        <div className="flex gap-3 pt-2"><button onClick={() => setExitPlayerIdx(null)} className="flex-1 py-3 bg-gray-200 rounded-xl font-bold text-gray-600 hover:bg-gray-300">Quay lại</button><button onClick={initiateRemovePlayer} className="flex-1 py-3 bg-rose-600 text-white rounded-xl font-bold shadow-lg hover:bg-rose-700">Thanh toán & Nghỉ</button></div>
                                    </div>
                                )}
                            </div>
                            {exitPlayerIdx === null && (<div className="p-4 border-t bg-gray-50 flex justify-center"><button onClick={() => setShowExitModal(false)} className="text-gray-500 font-bold hover:text-gray-700">Hủy bỏ</button></div>)}
                        </div>
                    </div>
                )
            }
            {
                transferMsg && (
                    <div className="fixed inset-0 bg-black/95 flex flex-col items-center justify-center z-[1000] p-4 text-center animate-fade-in font-sans">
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
                )
            }
            {/* --- FULLSCREEN CAMERA MODAL --- */}
            {showCameraFullScreen && (
                <div className="fixed inset-0 z-[100] bg-black flex flex-col animate-fade-in">
                    {/* Header */}
                    <div className="h-16 bg-gradient-to-b from-black/80 to-transparent absolute top-0 left-0 right-0 z-20 flex items-center px-4">
                        <button
                            onClick={() => setShowCameraFullScreen(false)}
                            className="bg-black/40 hover:bg-white/20 text-white p-2 rounded-full backdrop-blur-md transition-all border border-white/10"
                        >
                            <ArrowLeft size={32} />
                        </button>
                    </div>

                    {/* Main Feed */}
                    <div className="flex-1 relative bg-black flex items-center justify-center">
                        <iframe
                            src={cameraUrl}
                            className="w-full h-full border-0 pointer-events-none"
                            scrolling="no"
                            title="Camera Fullscreen"
                        />
                    </div>

                    {/* Controls */}
                    <div className="h-32 bg-gradient-to-t from-black/90 via-black/50 to-transparent absolute bottom-0 left-0 right-0 z-20 flex items-center justify-center gap-8 pb-8">
                        <button
                            onClick={() => showToast({ id: uid(), type: 'info', message: 'Chức năng Tua lại chưa hỗ trợ trên Live Stream' })}
                            className="flex flex-col items-center gap-1 group active:scale-95 transition-all"
                        >
                            <div className="w-14 h-14 rounded-full bg-white/10 border border-white/20 flex items-center justify-center group-hover:bg-white/20 backdrop-blur-md shadow-lg relative">
                                <Rewind size={28} className="text-white fill-white" />
                                <span className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded shadow-sm">10s</span>
                            </div>
                            <span className="text-white/80 text-xs font-bold uppercase tracking-wider">Lui 10s</span>
                        </button>

                        <button
                            onClick={() => showToast({ id: uid(), type: 'info', message: 'Chức năng Tua lại chưa hỗ trợ trên Live Stream' })}
                            className="flex flex-col items-center gap-1 group active:scale-95 transition-all"
                        >
                            <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center group-hover:bg-white/20 backdrop-blur-md shadow-lg relative">
                                <Rewind size={32} className="text-white fill-white" />
                                <span className="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded shadow-sm">20s</span>
                            </div>
                            <span className="text-white/80 text-xs font-bold uppercase tracking-wider">Lui 20s</span>
                        </button>

                        <button
                            onClick={() => showToast({ id: uid(), type: 'info', message: 'Chức năng Chậm chưa hỗ trợ trên Live Stream' })}
                            className="flex flex-col items-center gap-1 group active:scale-95 transition-all"
                        >
                            <div className="w-14 h-14 rounded-full bg-white/10 border border-white/20 flex items-center justify-center group-hover:bg-white/20 backdrop-blur-md shadow-lg">
                                <div className="text-white font-black text-xl">1/4</div>
                            </div>
                            <span className="text-white/80 text-xs font-bold uppercase tracking-wider">Chậm</span>
                        </button>
                    </div>
                </div>
            )}
        </div >
    );
};

export default AdvancedScoreboard;