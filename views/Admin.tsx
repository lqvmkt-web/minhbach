import React, { useEffect, useMemo, useState } from 'react';
import {
  AppView,
  UserProfile,
  BilliardTable,
  UserRole,
  TableStatus,
  GameType,
  RoleDefinition,
  Order,
  MenuItem
} from '../types';

import { db, firebaseConfig } from '../firebase';

import {
  collection,
  addDoc,
  updateDoc,
  doc,
  deleteDoc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  getDocs
} from 'firebase/firestore';

import { initializeApp, deleteApp, getApps } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  signInWithEmailAndPassword
} from 'firebase/auth';

import {
  LayoutGrid,
  Users,
  Plus,
  Trash2,
  LogOut,
  Edit,
  X,
  Package,
  TrendingUp,
  Calendar,
  ArrowDownCircle,
  ArrowRightLeft,
  Shield,
  Receipt,
  Bell,
  Printer,
  CheckCircle2,
  Lightbulb,
  Clock
} from 'lucide-react';

import { InvoicePrint } from './InvoicePrint';

interface AdminProps {
  onNavigate: (view: AppView) => void;
}

interface Invoice {
  id?: string;
  tableId: string;
  tableName: string;
  startTime: any;
  endTime: any;
  durationSeconds: number;
  timeFee: number;
  menuTotal: number;
  totalAmount: number;
  createdAt: any;
  playerName?: string | null;
  orders?: any[];
}

const DEFAULT_HOURLY_RATE = 60000;

const roundTo100 = (n: number) => {
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(Number(n || 0));
  const r = abs % 100;
  let base = abs - r;
  if (r >= 50) base += 100;
  return sign * base;
};

const isTimeOrder = (o: Order) => (o.items || []).some(i => {
  const id = String(i.id || '');
  return id.startsWith('match_') ||
    id.startsWith('transfer_') ||
    id.startsWith('time_share') ||
    id.startsWith('paid') ||
    id.startsWith('seg_');
});

const normalizePlayerName = (s: any) => {
  const str = String(s ?? '');
  return str.replace(/\s*-\s*depa\s*$/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
};

const getPlayerDisplayName = (p: any) => {
  if (typeof p === 'string') return p;
  if (!p) return '';
  return String(p.name ?? p.label ?? p.title ?? p.id ?? '');
};

const samePlayer = (a: any, b: any) => normalizePlayerName(a) === normalizePlayerName(b);

const splitRoundedShares100 = (total: number, n: number) => {
  const t = Math.max(0, roundTo100(total));
  if (n <= 0) return [] as number[];
  const base = Math.floor((t / n) / 100) * 100;
  const shares = Array(n).fill(base);
  let remain = t - base * n;
  let i = 0;
  while (remain > 0) {
    shares[i] += 100;
    remain -= 100;
    i = (i + 1) % n;
  }
  return shares;
};

const calculatePrecisePastShare = (ordersList: Order[], totalPlayersNow: number) => {
  let share = 0;
  ordersList.forEach(o => {
    if (!String(o.items?.[0]?.id).startsWith('paid')) return;
    const amt = Number(o.totalAmount) || 0;
    const label = (o as any).matchLabel || o.items?.[0]?.name || '';
    const match = label.match(/(?:chơi|chia)\s+(\d+)\s+người/i);
    let n = totalPlayersNow;
    if (match && match[1]) n = parseInt(match[1], 10);
    if (n > 0) share += (amt / n);
  });
  return roundTo100(share);
};

const normalizeLoginId = (s: string) => (s || '').toLowerCase().trim().replace(/\s+/g, '').replace(/[^a-z0-9_-]/g, '');

const PERMISSION_MODULES = [
  { label: 'Quản lý Bàn', key: 'table', permissions: [{ id: 'table.view', label: 'Xem & Thanh toán' }, { id: 'table.add', label: 'Thêm Bàn' }, { id: 'table.edit', label: 'Sửa Bàn' }, { id: 'table.delete', label: 'Xóa Bàn' }, { id: 'table.transfer', label: 'Chuyển Bàn' }] },
  { label: 'Kho & Thực Đơn', key: 'menu', permissions: [{ id: 'menu.view', label: 'Xem Menu' }, { id: 'menu.add', label: 'Thêm Món' }, { id: 'menu.edit', label: 'Sửa Món' }, { id: 'menu.delete', label: 'Xóa Món' }, { id: 'menu.import', label: 'Nhập Kho' }] },
  { label: 'Nhân sự', key: 'user', permissions: [{ id: 'user.view', label: 'Xem DS User' }, { id: 'user.add', label: 'Tạo User' }, { id: 'user.edit', label: 'Phân Quyền' }, { id: 'user.delete', label: 'Xóa User' }] },
  { label: 'Vai trò', key: 'role', permissions: [{ id: 'role.view', label: 'Xem Vai trò' }, { id: 'role.add', label: 'Tạo Vai trò' }, { id: 'role.edit', label: 'Sửa Vai trò' }, { id: 'role.delete', label: 'Xóa Vai trò' }] },
  { label: 'Báo cáo', key: 'stats', permissions: [{ id: 'stats.view', label: 'Xem Doanh thu' }] }
];
const ALL_PERMISSIONS = PERMISSION_MODULES.flatMap(m => m.permissions.map(p => p.id));
const SYSTEM_ROLES: RoleDefinition[] = [
  { id: 'sys_admin', key: UserRole.ADMIN, name: 'Admin', color: '#7c3aed', description: 'Full quyền hệ thống', permissions: ALL_PERMISSIONS, isSystem: true },
  { id: 'sys_user', key: UserRole.USER, name: 'User', color: '#3b82f6', description: 'Người dùng mặc định', permissions: [], isSystem: true }
];
const fmtVND = (n: number) => (Number(n || 0)).toLocaleString('vi-VN');

export const Admin: React.FC<AdminProps> = ({ onNavigate }) => {
  const auth = getAuth();
  const [activeTab, setActiveTab] = useState<'tables' | 'inventory' | 'stats' | 'users' | 'roles'>('tables');
  const [tables, setTables] = useState<BilliardTable[]>([]);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [customRoles, setCustomRoles] = useState<RoleDefinition[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [now, setNow] = useState(Date.now());
  const [tableForm, setTableForm] = useState({ name: '', type: GameType.POOL, cameraUrl: '' });

  // Modal states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showTableModal, setShowTableModal] = useState(false);
  const [editingTable, setEditingTable] = useState<BilliardTable | null>(null);
  const [tableName, setTableName] = useState('');
  const [tableType, setTableType] = useState<GameType>(GameType.CAROM);
  const [tablePassword, setTablePassword] = useState('');
  const [tableRate, setTableRate] = useState(DEFAULT_HOURLY_RATE);
  const [tableLoginId, setTableLoginId] = useState('');
  const [tableLoginPass, setTableLoginPass] = useState('');
  const [tableCameraUrl, setTableCameraUrl] = useState('');
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferSourceTable, setTransferSourceTable] = useState<BilliardTable | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<string>(UserRole.USER);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#f97316');
  const [newRolePerms, setNewRolePerms] = useState<string[]>([]);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<MenuItem | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState(0);
  const [prodUnit, setProdUnit] = useState('lon');
  const [prodCategory, setProdCategory] = useState('Đồ uống');
  const [prodStock, setProdStock] = useState(0);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importItem, setImportItem] = useState<MenuItem | null>(null);
  const [importQty, setImportQty] = useState(0);

  // CHECKOUT STATES
  const [invoiceTable, setInvoiceTable] = useState<BilliardTable | null>(null);
  const [manualTimeFee, setManualTimeFee] = useState<number>(0);
  const [checkoutMode, setCheckoutMode] = useState<'all' | 'player'>('all');
  const [receiptState, setReceiptState] = useState<null | { invoice: any; onConfirm: () => Promise<void> | void }>(null);
  const [statsDate, setStatsDate] = useState(new Date().toISOString().split('T')[0]);
  const [requestPlayerName, setRequestPlayerName] = useState<string | null>(null);

  const allRoles = useMemo(() => { const merged = [...SYSTEM_ROLES]; customRoles.forEach(r => { if (!merged.find(mr => mr.key === r.key)) merged.push(r); }); return merged; }, [customRoles]);
  const hasPermission = (perm: string) => { if (!currentUserProfile) return false; if (currentUserProfile.role === UserRole.ADMIN) return true; const role = allRoles.find(r => r.key === currentUserProfile.role); return role?.permissions?.includes(perm) ?? false; };

  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  useEffect(() => {
    const unsubRoles = onSnapshot(query(collection(db, 'roles')), qs => setCustomRoles(qs.docs.map(d => ({ id: d.id, ...d.data() } as RoleDefinition))));
    const unsubAuth = onAuthStateChanged(auth, user => { if (!user) { setCurrentUserProfile(null); return; } onSnapshot(doc(db, 'users', user.uid), snap => { if (snap.exists()) setCurrentUserProfile({ id: snap.id, ...snap.data() } as UserProfile); }); });
    const unsubMenu = onSnapshot(query(collection(db, 'products')), qs => setMenuItems(qs.docs.map(d => ({ id: d.id, ...d.data() } as MenuItem)).sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name))));
    const unsubTables = onSnapshot(query(collection(db, 'tables')), qs => setTables(qs.docs.map(d => ({ id: d.id, ...d.data() } as BilliardTable)).sort((a, b) => a.name.localeCompare(b.name))));
    const unsubOrders = onSnapshot(query(collection(db, 'orders'), where('status', 'in', ['pending', 'confirmed', 'served', 'merged'])), qs => setActiveOrders(qs.docs.map(d => ({ id: d.id, ...d.data() } as Order))));
    return () => { unsubRoles(); unsubAuth(); unsubMenu(); unsubTables(); unsubOrders(); };
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    if (activeTab === 'users' && hasPermission('user.view')) unsub = onSnapshot(query(collection(db, 'users')), qs => setUsers(qs.docs.map(d => ({ id: d.id, ...d.data() } as UserProfile))));
    else if (activeTab === 'stats' && hasPermission('stats.view')) {
      const s = new Date(statsDate); s.setHours(0, 0, 0, 0); const e = new Date(statsDate); e.setHours(23, 59, 59, 999);
      unsub = onSnapshot(query(collection(db, 'invoices'), where('createdAt', '>=', s), where('createdAt', '<=', e), orderBy('createdAt', 'desc')), qs => setInvoices(qs.docs.map(d => ({ id: d.id, ...d.data() } as Invoice))));
    }
    return () => { if (unsub) unsub(); };
  }, [activeTab, statsDate, currentUserProfile]);

  const ordersByTable = useMemo(() => { const map: Record<string, Order[]> = {}; for (const o of activeOrders) { if (o.tableId) (map[o.tableId] ||= []).push(o); } return map; }, [activeOrders]);

  const getTableBill = (table: BilliardTable) => {
    const rate = (table as any).hourlyRate || DEFAULT_HOURLY_RATE;
    const tableOrders = ordersByTable[table.id] || [];
    let durationSecs = 0; let startTime = 0; let hasStarted = false;

    if (table.status === TableStatus.OCCUPIED && (table as any).currentStart) {
      const startObj = (table as any).currentStart;
      startTime = typeof startObj.toDate === 'function' ? startObj.toDate().getTime() : new Date(startObj).getTime();
      if (startTime > 0) { durationSecs = Math.max(0, Math.floor((now - startTime) / 1000)); hasStarted = true; }
    }
    const blocks = Math.ceil(durationSecs / 6);
    const currentTimeFee = Math.round(blocks * (rate / 600));

    const matchOrders = tableOrders.filter(o => isTimeOrder(o));
    const costOrders = matchOrders.filter(o => !String(o.items?.[0]?.id).startsWith('paid'));

    const currentMenuTotal = tableOrders.filter(o => ['pending', 'confirmed', 'served'].includes(o.status) && !isTimeOrder(o)).reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const mergedOrders = tableOrders.filter(o => o.status === 'merged' && !isTimeOrder(o));
    const mergedMenuTotal = mergedOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const totalTimeSystem = matchOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

    const totalAmount = currentMenuTotal + mergedMenuTotal + totalTimeSystem + currentTimeFee;

    return {
      hasStarted,
      startTime,
      durationSecs,
      currentTimeFee,
      currentMenuTotal,
      mergedOrders,
      currentOrders: tableOrders.filter(o => ['pending', 'confirmed', 'served'].includes(o.status) && !isTimeOrder(o)),
      matchOrders: costOrders,
      allTimeOrders: matchOrders,
      hourlyRate: rate,
      totalAmount
    };
  };

  useEffect(() => { if (invoiceTable) setManualTimeFee(getTableBill(invoiceTable).currentTimeFee); }, [invoiceTable]);

  const handleProcessRequest = (table: BilliardTable, playerName: string) => {
    setInvoiceTable(table);
    setCheckoutMode('player');
    setRequestPlayerName(playerName);
  };

  const handleSaveTable = async () => { setIsSubmitting(true); try { const d: any = { name: (tableName || '').trim(), type: tableType, password: (tablePassword || '').trim() || null, hourlyRate: Number(tableRate) || DEFAULT_HOURLY_RATE, cameraUrl: (tableCameraUrl || '').trim() || null, loginId: normalizeLoginId(tableLoginId || tableName) || null, tableLoginPass: (tableLoginPass || '').trim() || null, updatedAt: serverTimestamp() }; if (!d.name) { alert('Tên bàn?'); return; } if (editingTable) await updateDoc(doc(db, 'tables', editingTable.id), d); else await addDoc(collection(db, 'tables'), { ...d, status: TableStatus.AVAILABLE, createdAt: serverTimestamp() }); setShowTableModal(false); } catch (e: any) { console.error(e); alert(e.message); } finally { setIsSubmitting(false); } };
  const handleQuickUpdateRate = async (tableId: string, val: any) => { const rate = Number(val); if (isNaN(rate) || rate < 0) return; try { await updateDoc(doc(db, "tables", tableId), { hourlyRate: rate }); } catch (e) { console.error(e); } };
  const handleDeleteTable = async (id: string) => { if (confirm('Xóa bàn?')) await deleteDoc(doc(db, 'tables', id)); };
  const handleOpenTableModal = (table?: BilliardTable) => {
    setEditingTable(table || null);
    if (table) {
      setTableName(table.name);
      setTableType(table.type);
      setTableRate((table as any).hourlyRate || 60000);
      setTableCameraUrl((table as any).cameraUrl || '');
    } else {
      setTableName('');
      setTableType(GameType.CAROM);
      setTableRate(60000);
      setTableCameraUrl('');
    }
    setShowTableModal(true);
  };

  // --- [IOT] HÀM BẬT TẮT ĐÈN THỦ CÔNG ---
  const handleToggleLight = async (table: BilliardTable) => {
    try {
      const isLightOn = (table as any).isLightOn || false;
      await updateDoc(doc(db, 'tables', table.id), {
        isLightOn: !isLightOn
      });
    } catch (e: any) {
      console.error("Lỗi bật đèn:", e);
      alert("Lỗi kết nối IoT: " + e.message);
    }
  };

  const handleOpenTransferModal = (t: BilliardTable) => { setTransferSourceTable(t); setTransferTargetId(''); setShowTransferModal(true); };

  // --- [FIX] LOGIC CHUYỂN BÀN: CHUYỂN TOÀN BỘ CHI TIẾT & HIỂN THỊ THÔNG BÁO ---
  const handleConfirmTransfer = async () => {
    if (!transferSourceTable || !transferTargetId) return;
    setIsSubmitting(true);
    try {
      const targetTable = tables.find(t => t.id === transferTargetId);
      if (!targetTable) throw new Error('Lỗi bàn đích');

      const batch = writeBatch(db);
      let oldFee = 0;
      const transferLabel = `Chuyển từ ${transferSourceTable.name}`;

      const latestSource = tables.find(t => t.id === transferSourceTable.id);
      if (!latestSource) throw new Error('Không tìm thấy bàn nguồn cập nhật');

      // 1-2. Tính tiền giờ tại bàn cũ & chốt vào lịch sử bàn mới
      if ((latestSource as any).currentStart) {
        const startObj = (latestSource as any).currentStart;
        const sTime = typeof startObj.toDate === 'function' ? startObj.toDate().getTime() : new Date(startObj).getTime();
        const dSec = Math.max(0, Math.floor((Date.now() - sTime) / 1000));
        const blocks = Math.ceil(dSec / 6);
        oldFee = Math.round(blocks * (((latestSource as any).hourlyRate || DEFAULT_HOURLY_RATE) / 600));

        if (oldFee > 0) {
          const h = Math.floor(dSec / 3600);
          const m = Math.floor((dSec % 3600) / 60);
          const timeStr = h > 0 ? `${h}h${m}p` : `${m}p`;

          batch.set(doc(collection(db, 'orders')), {
            tableId: targetTable.id,
            tableName: targetTable.name,
            items: [{
              id: `transfer_${Date.now()}`,
              name: `Tiền giờ ${latestSource.name} (${timeStr})`,
              price: oldFee,
              quantity: 1,
              unit: 'lần',
              metadata: { isTimeFee: true, sourceTable: latestSource.name, durationSecs: dSec }
            }],
            totalAmount: oldFee,
            status: 'merged',
            matchLabel: `Chuyển bàn`,
            orderedBy: transferLabel,
            createdAt: serverTimestamp()
          });
        }
      }

      // 3. Sao chép Cấu hình & Trạng thái Trận đấu sang bàn mới (CẬP NHẬT TABLE ID ĐÍCH)
      const sourceConfig = (latestSource as any).currentConfig || null;
      let targetConfig = sourceConfig;
      if (targetConfig) {
        targetConfig = {
          ...targetConfig,
          tableId: targetTable.id,
          tableName: targetTable.name
        };
      }
      const sourceMatchData = (latestSource as any).matchData || null;

      batch.update(doc(db, 'tables', transferTargetId), {
        status: TableStatus.OCCUPIED,
        currentStart: serverTimestamp(), // Bắt đầu tính giờ mới tại đây
        matchData: sourceMatchData,
        currentConfig: targetConfig,
        paymentRequests: (transferSourceTable as any).paymentRequests || [],
        isLightOn: (transferSourceTable as any).isLightOn ?? true,
        transferringTo: null // Đảm bảo bàn mới ko bị dính cờ chuyển
      });

      // 4. Giải phóng bàn cũ (Có cờ thông báo chuyển bàn)
      batch.update(doc(db, 'tables', transferSourceTable.id), {
        status: TableStatus.AVAILABLE,
        currentStart: null,
        matchData: null,
        currentConfig: null,
        paymentRequests: [],
        isLightOn: false,
        transferringTo: targetTable.name // <--- Cờ thông báo cho Scoreboard
      });

      // Xóa cờ thông báo sau 10 giây (để bàn sạch cho khách sau)
      setTimeout(() => {
        updateDoc(doc(db, 'tables', transferSourceTable.id), { transferringTo: null }).catch(() => { });
      }, 10000);

      // 5. Chuyển toàn bộ Order sang bàn mới (GIỮ NGUYÊN trạng thái chi tiết)
      const qOrders = query(
        collection(db, 'orders'),
        where('tableId', '==', transferSourceTable.id),
        where('status', 'in', ['pending', 'confirmed', 'served', 'merged'])
      );
      const snap = await getDocs(qOrders);

      snap.forEach(d => {
        batch.update(doc(db, 'orders', d.id), {
          tableId: targetTable.id,
          tableName: targetTable.name
        });
      });

      await batch.commit();
      setShowTransferModal(false);
      setTransferSourceTable(null);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenProductModal = (i?: MenuItem) => { if (i) { setEditingProduct(i); setProdName(i.name); setProdPrice(i.price); setProdUnit(i.unit); setProdCategory(i.category || 'Khác'); setProdStock(i.stock || 0); } else { setEditingProduct(null); setProdName(''); setProdPrice(0); setProdUnit('lon'); setProdCategory('Đồ uống'); setProdStock(0); } setShowProductModal(true); };
  const handleSaveProduct = async () => { if (!prodName) return; const d: any = { name: prodName, price: Number(prodPrice), unit: prodUnit, category: prodCategory, stock: Number(prodStock), updatedAt: serverTimestamp() }; if (editingProduct?.id) await updateDoc(doc(db, 'products', editingProduct.id), d); else await addDoc(collection(db, 'products'), { ...d, createdAt: serverTimestamp() }); setShowProductModal(false); };
  const handleDeleteProduct = async (id: string) => { if (confirm('Xóa?')) await deleteDoc(doc(db, 'products', id)); };
  const openImportModal = (i: MenuItem) => { setImportItem(i); setImportQty(0); setShowImportModal(true); };
  const handleImportStock = async () => { if (!importItem?.id) return; await updateDoc(doc(db, 'products', importItem.id), { stock: (importItem.stock || 0) + Number(importQty) }); setShowImportModal(false); };
  const handleAddUser = async () => {
    if (!newUserEmail || !newUserPassword) return;
    let sa: any;
    try {
      const apps = getApps();
      const existingApp = apps.find(a => a.name === 'Secondary');
      if (existingApp) await deleteApp(existingApp);

      sa = initializeApp(firebaseConfig, 'Secondary');
      const saAuth = getAuth(sa);

      try {
        await createUserWithEmailAndPassword(saAuth, newUserEmail, newUserPassword);
        // New user created successfully
        await setDoc(doc(db, 'users', saAuth.currentUser!.uid), {
          email: newUserEmail,
          role: newUserRole,
          createdAt: serverTimestamp()
        });
      } catch (innerError: any) {
        if (innerError.code === 'auth/email-already-in-use') {
          // Try to recover by signing in
          try {
            const userCredential = await signInWithEmailAndPassword(saAuth, newUserEmail, newUserPassword);
            // If checking password succeeds, restore the user doc
            await setDoc(doc(db, 'users', userCredential.user.uid), {
              email: newUserEmail,
              role: newUserRole,
              createdAt: serverTimestamp(),
              restoredAt: serverTimestamp()
            });
            alert('Tài khoản cũ đã được khôi phục quyền truy cập thành công.');
          } catch (signInError: any) {
            console.error(signInError);
            throw new Error('Email đã tồn tại nhưng mật khẩu không khớp. Không thể khôi phục tài khoản cũ.');
          }
        } else {
          throw innerError;
        }
      }

      await signOut(saAuth);
      setShowAddUser(false);
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole(UserRole.USER);
    } catch (e: any) {
      alert(e.message);
    } finally {
      if (sa) await deleteApp(sa);
    }
  };
  const handleDeleteUser = async (id: string) => {
    if (confirm('LƯU Ý: Hành động này chỉ xóa khỏi danh sách quản lý. Tài khoản đăng nhập vẫn tồn tại trên hệ thống (do giới hạn bảo mật). Bạn có chắc chắn xóa?')) {
      await deleteDoc(doc(db, 'users', id));
    }
  };
  const handleChangeUserRole = async (id: string, r: string) => { if (hasPermission('user.edit')) await updateDoc(doc(db, 'users', id), { role: r }); };
  const handleOpenRoleModal = (r?: RoleDefinition) => { if (r) { setEditingRoleId(r.id || null); setNewRoleName(r.name); setNewRoleDesc(r.description || ''); setNewRoleColor(r.color); setNewRolePerms(r.permissions || []); } else { setEditingRoleId(null); setNewRoleName(''); setNewRoleDesc(''); setNewRoleColor('#f97316'); setNewRolePerms([]); } setShowRoleModal(true); };
  const togglePermission = (id: string) => setNewRolePerms(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const handleSaveRole = async () => { if (!newRoleName) return; const d: any = { name: newRoleName, key: newRoleName.toUpperCase().replace(/\s+/g, '_'), description: newRoleDesc, color: newRoleColor, permissions: newRolePerms, updatedAt: serverTimestamp(), isSystem: false }; if (editingRoleId) await updateDoc(doc(db, 'roles', editingRoleId), d); else await addDoc(collection(db, 'roles'), { ...d, createdAt: serverTimestamp() }); setShowRoleModal(false); };
  const handleDeleteRole = async (id: string) => { if (confirm('Xóa?')) await deleteDoc(doc(db, 'roles', id)); };

  const buildCommonInvoice = (table: BilliardTable): Invoice => {
    const bill = getTableBill(table);
    const tableOrders = activeOrders.filter(o => o.tableId === table.id && ['pending', 'confirmed', 'served', 'merged'].includes(o.status));
    const totalMergedMenu = bill.mergedOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const totalPastTimeFee = bill.matchOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const currentMenuTotal = bill.currentMenuTotal;
    const currentTimeFee = roundTo100(manualTimeFee);

    const totalAmount = totalMergedMenu + currentMenuTotal + bill.allTimeOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0) + currentTimeFee;

    // Add virtual order for current time fee to ensure it appears on invoice
    const finalOrders = [...tableOrders];
    if (currentTimeFee > 0) {
      const sTime = bill.startTime ? new Date(bill.startTime) : new Date();
      const eTime = new Date();
      const fmt = (d: Date) => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      // Use manual calculation if needed, or rely on bill.durationSecs
      // If durationSecs is 0 but fee > 0 (manual entry), show 0 mins? or just skip duration?
      const minutes = Math.floor(bill.durationSecs / 60);

      const timeOrderItem = {
        id: `current_time_fee_item_${Date.now()}`, // Unique ID
        name: `Tiền giờ: ${fmt(sTime)} - ${fmt(eTime)} (${minutes} phút)`,
        price: currentTimeFee,
        quantity: 1,
        metadata: { isTimeFee: true }
      };

      finalOrders.unshift({ // Add to FRONT of list
        id: `current_time_fee_order_${Date.now()}`,
        items: [timeOrderItem],
        totalAmount: currentTimeFee,
        status: 'pending'
      } as any);
    }

    return {
      tableId: table.id, tableName: table.name, playerName: null, startTime: bill.startTime ? new Date(bill.startTime) : null, endTime: new Date(),
      durationSeconds: bill.durationSecs, timeFee: totalPastTimeFee + currentTimeFee, menuTotal: totalMergedMenu + currentMenuTotal,
      totalAmount: totalAmount, orders: finalOrders, createdAt: new Date()
    };
  };

  const buildPlayerInvoice = (table: BilliardTable, playerName: string): Invoice => {
    const bill = getTableBill(table);
    const tableOrders = activeOrders.filter(o => o.tableId === table.id);
    const rawPlayers = ((table as any).currentConfig?.players || []) as any[];
    const playerEntries = rawPlayers.map((raw, i) => ({ raw, name: getPlayerDisplayName(raw), i })).filter(e => e.name);
    const n = Math.max(1, playerEntries.length);
    const idx = playerEntries.findIndex(e => normalizePlayerName(e.name) === normalizePlayerName(playerName));
    const playerId = (playerEntries[idx]?.raw as any)?.id;

    const personalTimeOrders = bill.allTimeOrders.filter(o => {
      if (!isTimeOrder(o)) return false;
      if (String(o.items?.[0]?.id).startsWith('paid')) return false;

      if ((o as any).playerId && playerId) {
        return (o as any).playerId === playerId;
      }
      return normalizePlayerName(o.orderedBy) === normalizePlayerName(playerName);
    });

    const playerPastTimeFee = personalTimeOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

    const currentTimeFee = roundTo100(manualTimeFee);
    const currentShares = splitRoundedShares100(currentTimeFee, n);
    const playerCurrentTimeFee = currentShares[idx >= 0 ? idx : 0] || 0;

    const playerTimeFee = playerPastTimeFee + playerCurrentTimeFee;

    const playerMenuOrders = tableOrders.filter(o => !isTimeOrder(o) && samePlayer(o.orderedBy || '', playerName) && o.status !== 'merged');
    const playerMenuTotal = playerMenuOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

    const timeOrder: Order = {
      id: `time_share_${Date.now()}`, tableId: table.id, tableName: table.name, status: 'merged', orderedBy: playerName, totalAmount: playerTimeFee, createdAt: new Date(),
      items: [{ id: `time_share`, name: `Tiền giờ (${n} người)`, price: playerTimeFee, quantity: 1 }] as any
    } as any;

    return {
      tableId: table.id, tableName: table.name, playerName, startTime: bill.startTime ? new Date(bill.startTime) : null, endTime: new Date(),
      durationSeconds: bill.durationSecs, timeFee: playerTimeFee, menuTotal: playerMenuTotal,
      totalAmount: playerMenuTotal + playerTimeFee, orders: [...playerMenuOrders, timeOrder], createdAt: new Date()
    };
  };

  const commitCommonCheckout = async (shouldPrint: boolean) => {
    const currentTable = invoiceTable;
    if (!currentTable) return; setIsSubmitting(true);
    setInvoiceTable(null); // [UX] Close immediately
    try {
      const inv = buildCommonInvoice(currentTable);
      await addDoc(collection(db, 'invoices'), { ...inv, createdAt: serverTimestamp(), startTime: inv.startTime, endTime: serverTimestamp() });
      const batch = writeBatch(db);
      activeOrders.filter(o => o.tableId === currentTable.id).forEach(o => {
        if (!isTimeOrder(o)) (o.items || []).forEach(i => { const p = menuItems.find(x => x.id === i.id); if (p?.id) batch.update(doc(db, 'products', p.id), { stock: Math.max(0, (p.stock || 0) - (i.quantity || 0)) }); });
        if (o.id) batch.update(doc(db, 'orders', o.id), { status: 'paid' });
      });

      // [IOT] Thanh toán xong (Bàn Trống) -> Tự động TẮT đèn.
      batch.update(doc(db, 'tables', currentTable.id), {
        status: TableStatus.AVAILABLE,
        currentStart: null,
        matchData: null,
        currentConfig: null,
        paymentRequests: [],
        isLightOn: false // <--- Tự động TẮT
      });

      await batch.commit();
      if (shouldPrint) {
        setReceiptState({ invoice: inv, onConfirm: () => { setInvoiceTable(null); } });
      }
    } catch (e: any) { console.error(e); alert("Lỗi: " + e.message); } finally { setIsSubmitting(false); }
  };

  const commitPlayerCheckout = async (playerName: string, shouldPrint: boolean, targetTable: BilliardTable) => {
    if (!targetTable) return; setIsSubmitting(true);
    try {
      const inv = buildPlayerInvoice(targetTable, playerName);
      await addDoc(collection(db, 'invoices'), { ...inv, createdAt: serverTimestamp(), startTime: inv.startTime, endTime: serverTimestamp() });

      const batch = writeBatch(db);

      // 1. Mark target player's menu orders as PAID
      (inv.orders || []).forEach(o => {
        if (o.id && !o.id.startsWith('time_share')) {
          if (!isTimeOrder(o)) (o.items || []).forEach((i: any) => { const p = menuItems.find(x => x.id === i.id); if (p?.id) batch.update(doc(db, 'products', p.id), { stock: Math.max(0, (p.stock || 0) - (i.quantity || 0)) }); });
          batch.update(doc(db, 'orders', o.id), { status: 'paid' });
        }
      });

      // 2. Handle Time Logic: Split Segment for Remaining Players
      const rawPlayers = ((targetTable as any).currentConfig?.players || []) as any[];
      const remainingPlayers = rawPlayers.filter((p: any) => normalizePlayerName(getPlayerDisplayName(p)) !== normalizePlayerName(playerName));

      if (remainingPlayers.length > 0) {
        // Calculate the SHARE of the current segment to save for remaining players
        const now = Date.now();
        const start = targetTable.currentStart ? ((targetTable.currentStart as any).toDate?.().getTime() || new Date(targetTable.currentStart).getTime()) : now;
        const durationHours = (now - start) / 3600000;
        const rate = Number((targetTable as any).hourlyRate) || 0;
        const segmentTotalFee = Math.round(durationHours * rate); // Total fee for this period
        const n = Math.max(1, rawPlayers.length);
        const sharePerPerson = Math.round(segmentTotalFee / n);

        // Helper for time format
        const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const startStr = fmtTime(start);
        const endStr = fmtTime(now);

        remainingPlayers.forEach((p: any) => {
          const ordRef = doc(collection(db, 'orders'));
          batch.set(ordRef, {
            tableId: targetTable.id,
            tableName: targetTable.name,
            items: [{
              id: 'time_split',
              name: `Tiền giờ ${n} người từ ${startStr} đến ${endStr}`,
              price: sharePerPerson,
              quantity: 1,
              isTimeFee: true
            }],
            totalAmount: sharePerPerson,
            status: 'pending',
            orderedBy: getPlayerDisplayName(p),
            playerId: p.id || p.name,
            isTimeCharge: true, // Critical for Scoreboard identification
            createdAt: serverTimestamp()
          });
        });
      };

      const currentRequests = ((targetTable as any).paymentRequests || []) as any[];
      const newRequests = currentRequests.filter(r => normalizePlayerName(r.playerName) !== normalizePlayerName(playerName));

      if (remainingPlayers.length === 0) {
        // Table Empty -> Reset fully
        activeOrders.filter(o => o.tableId === targetTable.id).forEach(o => { if (o.id) batch.update(doc(db, 'orders', o.id), { status: 'paid' }); });
        batch.update(doc(db, 'tables', targetTable.id), {
          status: TableStatus.AVAILABLE,
          currentStart: null,
          matchData: null,
          currentConfig: null,
          paymentRequests: [],
          isLightOn: false
        });
      } else {
        // Table continues -> Reset Start Time + Update Players
        batch.update(doc(db, 'tables', targetTable.id), {
          currentConfig: { ...(targetTable as any).currentConfig, players: remainingPlayers },
          paymentRequests: newRequests,
          currentStart: serverTimestamp() // Reset timer for new segment
        });
      }



      const updatedTableState = {
        ...targetTable,
        currentConfig: {
          ...(targetTable as any).currentConfig,
          players: remainingPlayers
        },
        paymentRequests: newRequests,
        currentStart: remainingPlayers.length === 0 ? null : new Date()
      };

      await batch.commit();

      if (shouldPrint) {
        setReceiptState({
          invoice: inv, onConfirm: () => {
            if (remainingPlayers.length === 0) setInvoiceTable(null);
            else setInvoiceTable(updatedTableState as BilliardTable);
            setRequestPlayerName(null);
          }
        });
      } else {
        if (remainingPlayers.length === 0) setInvoiceTable(null);
        else setInvoiceTable(updatedTableState as BilliardTable);
        setRequestPlayerName(null);
      }

    } catch (e) { console.error(e); } finally { setIsSubmitting(false); }
  };

  const openReceiptAll = () => { if (!invoiceTable) return; setReceiptState({ invoice: buildCommonInvoice(invoiceTable), onConfirm: () => commitCommonCheckout(true) }); };

  return (
    <div className="flex h-[100dvh] min-h-[100dvh] w-full bg-slate-100 text-slate-900 font-sans overflow-hidden">
      <aside className="hidden md:flex w-64 bg-slate-900 text-white flex-col shadow-2xl z-20 shrink-0">
        <div className="p-6"><h1 className="font-bold text-xl uppercase flex items-center gap-2"><div className="w-8 h-8 bg-orange-500 rounded flex items-center justify-center">V</div>Admin</h1></div>
        <nav className="flex-1 px-2 space-y-1">
          {[
            ['tables', 'Bàn', LayoutGrid, 'table.view'],
            ['inventory', 'Kho & Menu', Package, 'menu.view'],
            ['stats', 'Thống Kê', TrendingUp, 'stats.view'],
            ['users', 'Users', Users, 'user.view'],
            ['roles', 'Phân Quyền', Shield, 'role.view']
          ].map(([k, l, I, perm]: any) => (
            hasPermission(perm) && (
              <button key={k} onClick={() => setActiveTab(k)} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg ${activeTab === k ? 'bg-orange-600 font-bold' : 'text-slate-400 hover:bg-slate-800'}`}>
                <I size={18} /> {l}
              </button>
            )
          ))}
        </nav>
        <div className="p-4"><button onClick={() => onNavigate(AppView.HOME)} className="w-full flex items-center gap-2 text-slate-400 hover:text-white px-4 py-2 hover:bg-slate-800 rounded-lg text-sm"><LogOut size={16} /> Thoát</button></div>
      </aside>

      <div className="flex-1 flex flex-col bg-slate-100 relative min-w-0">
        <div className="flex-1 overflow-auto">
          <main className="p-3 sm:p-6 max-w-[1600px] mx-auto">
            {activeTab === 'tables' && (
              <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-4">
                <div className="col-span-full flex justify-end mb-2">
                  {hasPermission('table.add') && (
                    <button onClick={() => handleOpenTableModal()} className="bg-slate-800 text-white px-4 py-2 rounded flex items-center gap-2 font-bold shadow hover:bg-slate-700"><Plus size={18} /> Thêm Bàn</button>
                  )}
                </div>
                {tables.map(table => {
                  const bill = getTableBill(table);
                  const isOccupied = table.status === TableStatus.OCCUPIED;
                  const requests = ((table as any).paymentRequests || []) as any[];
                  const hasRequest = requests.length > 0;

                  return (
                    <div key={table.id} className={`bg-white rounded-xl shadow border-2 overflow-hidden relative group ${hasRequest ? 'border-red-500 animate-pulse' : (isOccupied ? 'border-orange-500' : 'border-slate-200')}`}>
                      {hasRequest && <div className="absolute top-0 right-0 bg-red-600 text-white text-xs font-bold px-2 py-1 z-10 flex items-center gap-1"><Bell size={12} fill="currentColor" /> Cần thanh toán</div>}
                      <div className="p-4 border-b bg-slate-50 flex justify-between items-center">
                        <h3 className="font-bold text-lg cursor-pointer hover:text-blue-600" onClick={() => handleOpenTableModal(table)}>
                          {table.name} <span className="text-sm text-slate-400 font-normal">({table.type})</span>
                        </h3>

                        {/* --- [IOT] KHU VỰC NÚT ĐIỀU KHIỂN --- */}
                        <div className="flex gap-1 items-center">
                          {isOccupied && <span className="text-xs bg-orange-100 text-orange-700 px-2 py-1 rounded font-bold mr-1">{bill.durationSecs > 0 ? Math.floor(bill.durationSecs / 60) + 'p' : 'Mới vào'}</span>}

                          {/* Button Bật Đèn THỦ CÔNG - Luôn hoạt động */}
                          {/* Button Bật Đèn THỦ CÔNG - Luôn hoạt động */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleLight(table);
                            }}
                            className={`p-1.5 rounded-full border transition-all duration-300 ${(table as any).isLightOn
                              ? 'bg-yellow-100 text-yellow-600 border-yellow-200 shadow-[0_0_8px_rgba(234,179,8,0.5)]' // Đèn sáng
                              : 'bg-white text-slate-300 border-transparent hover:text-yellow-500 hover:bg-slate-50'   // Đèn tắt
                              }`}
                            title={(table as any).isLightOn ? "Tắt đèn" : "Bật đèn"}
                          >
                            <Lightbulb size={18} fill={(table as any).isLightOn ? "currentColor" : "none"} />
                          </button>

                          {hasPermission('table.transfer') && (
                            <button
                              onClick={() => handleOpenTransferModal(table)}
                              className="p-1 text-slate-400 hover:text-blue-600"
                              title="Chuyển bàn"
                            >
                              <ArrowRightLeft size={16} />
                            </button>
                          )}

                          {/* NÚT SỬA BÀN MỚI THÊM */}
                          {hasPermission('table.edit') && (
                            <button
                              onClick={() => handleOpenTableModal(table)}
                              className="p-1 text-slate-400 hover:text-orange-600"
                              title="Sửa bàn"
                            >
                              <Edit size={16} />
                            </button>
                          )}

                          {hasPermission('table.delete') && (
                            <button
                              onClick={() => handleDeleteTable(table.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                              title="Xóa bàn"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* QUICK EDIT HOURLY RATE BOX */}
                      <div className="px-4 py-2 bg-blue-50/50 flex items-center justify-between border-b border-blue-100/50">
                        <div className="flex items-center gap-2 text-[10px] font-black text-blue-700 uppercase tracking-tighter">
                          <Clock size={12} />
                          <span>GIÁ GIỜ:</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            key={(table as any).hourlyRate} // Re-render when rate changes externally
                            defaultValue={(table as any).hourlyRate || 60000}
                            onBlur={(e) => handleQuickUpdateRate(table.id, e.target.value)}
                            className="w-20 bg-white border border-blue-200 rounded px-2 py-0.5 text-right font-black text-blue-700 outline-none focus:border-blue-500 shadow-sm text-sm"
                            step="1000"
                          />
                          <span className="text-[10px] font-bold text-blue-400 uppercase">vnđ</span>
                        </div>
                      </div>

                      <div className="p-4 space-y-3">
                        {hasRequest && (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-2 space-y-2">
                            {requests.map((r: any, idx: number) => (
                              <div key={idx} className="flex justify-between items-center bg-white p-2 rounded border border-red-100 shadow-sm"><div className="text-xs font-bold text-red-700 uppercase">Khách: {r.playerName}</div><button onClick={() => handleProcessRequest(table, r.playerName)} className="px-2 py-1 bg-red-600 text-white text-xs font-bold rounded hover:bg-red-700">Xử lý</button></div>
                            ))}
                          </div>
                        )}
                        {isOccupied ? (
                          <div className="text-sm space-y-2">
                            <div className="flex justify-between text-slate-500"><span>Tiền giờ:</span><span className="font-bold text-slate-800">{fmtVND(bill.currentTimeFee)}</span></div>
                            <div className="flex justify-between text-slate-500"><span>Menu:</span><span className="font-bold text-slate-800">{fmtVND(bill.currentMenuTotal)}</span></div>
                            <div className="flex justify-between items-center border-t border-slate-100 pt-2 mt-1">
                              <span className="font-bold text-slate-700">Tổng cộng:</span>
                              <span className="font-black text-xl text-orange-600">{fmtVND(bill.totalAmount)}</span>
                            </div>
                            <button
                              onClick={() => { setInvoiceTable(table); setCheckoutMode('all'); }}
                              className="w-full mt-3 py-3 bg-slate-100 hover:bg-slate-200 font-bold rounded-xl text-slate-700 uppercase tracking-wide text-xs"
                            >
                              Thanh toán
                            </button>
                          </div>
                        ) : (<div className="py-8 text-center text-slate-400 italic">Trống</div>)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'inventory' && (<div><h2 className="text-2xl font-bold mb-4">Kho & Menu</h2>
              {hasPermission('menu.add') && <button onClick={() => handleOpenProductModal()} className="bg-orange-600 text-white px-4 py-2 rounded font-bold mb-4"><Plus className="inline" /> Thêm món</button>}
              <div className="bg-white rounded-xl shadow overflow-hidden"><table className="w-full text-left"><thead><tr className="bg-slate-50 border-b"><th>Tên</th><th>Giá</th><th>Đơn vị</th><th>Tồn</th><th></th></tr></thead><tbody>{menuItems.map(i => (<tr key={i.id} className="border-b hover:bg-slate-50"><td className="p-3 font-bold">{i.name}<div className="text-xs font-normal text-gray-400">{i.category}</div></td><td>{fmtVND(i.price)}</td><td>{i.unit}</td><td className={i.stock && i.stock < 10 ? 'text-red-500 font-bold' : ''}>{i.stock}</td><td className="flex gap-2 p-3">
                {hasPermission('menu.import') && <button onClick={() => openImportModal(i)} className="text-blue-600 bg-blue-50 p-2 rounded hover:bg-blue-100" title="Nhập hàng"><ArrowDownCircle size={16} /></button>}
                {hasPermission('menu.edit') && <button onClick={() => handleOpenProductModal(i)} className="text-slate-600 bg-slate-100 p-2 rounded hover:bg-slate-200"><Edit size={16} /></button>}
                {hasPermission('menu.delete') && <button onClick={() => handleDeleteProduct(i.id!)} className="text-red-600 bg-red-50 p-2 rounded hover:bg-red-100"><Trash2 size={16} /></button>}
              </td></tr>))}</tbody></table></div></div>)}

            {activeTab === 'stats' && (
              <div>
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold flex items-center gap-2"><TrendingUp /> Thống Kê Doanh Thu</h2>
                  <div className="flex items-center gap-2 bg-white p-2 rounded-lg shadow border border-slate-200">
                    <Calendar size={18} className="text-slate-500" />
                    <input type="date" value={statsDate} onChange={e => setStatsDate(e.target.value)} className="outline-none font-bold text-slate-700 uppercase" />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                  <div className="bg-white p-6 rounded-2xl shadow border border-orange-100">
                    <div className="text-sm font-bold text-slate-400 uppercase">Tổng Doanh Thu</div>
                    <div className="text-3xl font-black text-orange-600">{fmtVND(invoices.reduce((s, i) => s + i.totalAmount, 0))}</div>
                  </div>
                  <div className="bg-white p-6 rounded-2xl shadow border border-blue-100">
                    <div className="text-sm font-bold text-slate-400 uppercase">Tiền Giờ</div>
                    <div className="text-3xl font-black text-blue-600">{fmtVND(invoices.reduce((s, i) => s + i.timeFee, 0))}</div>
                  </div>
                  <div className="bg-white p-6 rounded-2xl shadow border border-emerald-100">
                    <div className="text-sm font-bold text-slate-400 uppercase">Dịch Vụ / Menu</div>
                    <div className="text-3xl font-black text-emerald-600">{fmtVND(invoices.reduce((s, i) => s + i.menuTotal, 0))}</div>
                  </div>
                </div>
                <div className="bg-white rounded-xl shadow overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b uppercase text-xs text-slate-500 font-bold">
                      <tr><th className="p-4">Thời gian</th><th>Bàn</th><th>Thời lượng</th><th>Tiền giờ</th><th>Menu</th><th>Tổng</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invoices.map(i => (
                        <tr key={i.id} className="hover:bg-slate-50">
                          <td className="p-4 text-slate-500">{new Date(i.createdAt.seconds * 1000).toLocaleTimeString('vi-VN')}</td>
                          <td className="font-bold">{i.tableName} <span className="text-xs font-normal text-slate-400">({i.playerName || 'Chung'})</span></td>
                          <td>{Math.floor(i.durationSeconds / 60)}p</td>
                          <td>{fmtVND(i.timeFee)}</td>
                          <td>{fmtVND(i.menuTotal)}</td>
                          <td className="font-black text-orange-600">{fmtVND(i.totalAmount)}</td>
                        </tr>
                      ))}
                      {invoices.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-slate-400 italic">Không có hóa đơn nào trong ngày này.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'users' && (
              <div>
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold flex items-center gap-2"><Users /> Quản lý Nhân sự</h2>
                  {hasPermission('user.add') && <button onClick={() => setShowAddUser(true)} className="bg-blue-600 text-white px-4 py-2 rounded-lg font-bold shadow hover:bg-blue-700 flex items-center gap-2"><Plus size={18} /> Thêm Nhân viên</button>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {users.map(u => (
                    <div key={u.id} className="bg-white p-4 rounded-xl shadow border border-slate-200 flex flex-col gap-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-bold text-lg">{u.email}</div>
                          <div className="text-xs text-slate-400 font-mono">{u.id}</div>
                        </div>
                        <span className={`px-2 py-1 rounded text-xs font-black uppercase ${u.role === UserRole.ADMIN ? 'bg-purple-100 text-purple-700' : 'bg-blue-50 text-blue-600'}`}>{allRoles.find(r => r.key === u.role)?.name || u.role}</span>
                      </div>
                      <div className="pt-3 border-t border-slate-100 flex justify-between items-center">
                        {hasPermission('user.edit') ? (
                          <select value={u.role} onChange={(e) => handleChangeUserRole(u.id, e.target.value)} className="bg-slate-50 border border-slate-200 text-sm rounded px-2 py-1 outline-none">
                            {allRoles.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}
                          </select>
                        ) : <span></span>}
                        {hasPermission('user.delete') && <button onClick={() => handleDeleteUser(u.id)} className="text-red-500 hover:bg-red-50 p-2 rounded"><Trash2 size={16} /></button>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'roles' && (
              <div>
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold flex items-center gap-2"><Shield /> Vai trò & Phân quyền</h2>
                  {hasPermission('role.add') && <button onClick={() => handleOpenRoleModal()} className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold shadow hover:bg-indigo-700 flex items-center gap-2"><Plus size={18} /> Tạo Vai trò</button>}
                </div>
                <div className="space-y-4">
                  {allRoles.map(role => (
                    <div key={role.key} className="bg-white p-6 rounded-xl shadow border-l-4" style={{ borderLeftColor: role.color || '#ccc' }}>
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <h3 className="text-xl font-bold flex items-center gap-2" style={{ color: role.color }}>{role.name} {role.isSystem && <span className="text-xs bg-gray-200 text-gray-600 px-2 py-1 rounded">SYSTEM</span>}</h3>
                          <p className="text-slate-500 text-sm">{role.description}</p>
                        </div>
                        {!role.isSystem && (
                          <div className="flex gap-2">
                            {hasPermission('role.edit') && <button onClick={() => handleOpenRoleModal(role)} className="bg-slate-100 p-2 rounded hover:bg-slate-200"><Edit size={16} /></button>}
                            {hasPermission('role.delete') && <button onClick={() => handleDeleteRole(role.id!)} className="bg-red-50 text-red-600 p-2 rounded hover:bg-red-100"><Trash2 size={16} /></button>}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {PERMISSION_MODULES.map(module => {
                          const rolePerms = role.permissions || [];
                          const hasInModule = module.permissions.filter(p => rolePerms.includes(p.id));
                          if (hasInModule.length === 0) return null;
                          return (
                            <div key={module.key} className="bg-slate-50 border border-slate-200 rounded px-3 py-2 text-sm">
                              <span className="font-bold text-slate-700 block text-xs uppercase mb-1">{module.label}</span>
                              <div className="flex flex-wrap gap-1">
                                {hasInModule.map(p => (
                                  <span key={p.id} className="bg-white border px-1.5 py-0.5 rounded text-xs text-slate-600">{p.label}</span>
                                ))}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {showProductModal && (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"><div className="bg-white w-full max-w-lg rounded-xl shadow-xl p-6 space-y-4"><h3 className="font-bold text-lg">{editingProduct ? 'Sửa' : 'Thêm'} Món</h3><input value={prodName} onChange={e => setProdName(e.target.value)} className="w-full border p-2 rounded" placeholder="Tên món (Bắt buộc)" /><div className="grid grid-cols-2 gap-4"><input type="number" value={prodPrice} onChange={e => setProdPrice(Number(e.target.value))} className="w-full border p-2 rounded" placeholder="Giá" /><input value={prodUnit} onChange={e => setProdUnit(e.target.value)} className="w-full border p-2 rounded" placeholder="Đơn vị (lon, chai...)" /></div><div className="grid grid-cols-2 gap-4"><select value={prodCategory} onChange={e => setProdCategory(e.target.value)} className="w-full border p-2 rounded"><option value="Đồ uống">Đồ uống</option><option value="Đồ ăn">Đồ ăn</option><option value="Khác">Khác</option></select><input type="number" value={prodStock} onChange={e => setProdStock(Number(e.target.value))} className="w-full border p-2 rounded" placeholder="Tồn kho" /></div><div className="flex justify-end gap-2"><button onClick={() => setShowProductModal(false)} className="px-4 py-2 border rounded">Hủy</button><button onClick={handleSaveProduct} className="px-4 py-2 bg-orange-600 text-white rounded">Lưu</button></div></div></div>)}

      {showTableModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl animate-fade-in">
            <h3 className="font-black text-xl uppercase text-slate-800">{editingTable ? 'Sửa Bàn' : 'Thêm Bàn Mới'}</h3>
            <div><label className="text-xs font-bold text-slate-500 uppercase">Tên bàn</label><input value={tableName} onChange={e => setTableName(e.target.value)} className="w-full border-2 border-slate-200 rounded-lg p-3 font-bold outline-none focus:border-orange-500" /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="text-xs font-bold text-slate-500 uppercase">Loại bàn</label><select value={tableType} onChange={(e: any) => setTableType(e.target.value)} className="w-full border-2 border-slate-200 rounded-lg p-3 outline-none"><option value={GameType.CAROM}>Phăng (Carom)</option><option value={GameType.POOL}>Lỗ (Pool)</option></select></div>
              <div><label className="text-xs font-bold text-slate-500 uppercase">Giá giờ</label><input type="number" value={tableRate} onChange={e => setTableRate(Number(e.target.value))} className="w-full border-2 border-slate-200 rounded-lg p-3 font-bold outline-none" /></div>
            </div>
            <div><label className="text-xs font-bold text-slate-500 uppercase">ID Đăng nhập (Mặc định là tên bàn)</label><input value={tableLoginId} onChange={e => setTableLoginId(e.target.value)} placeholder="vd: ban1" className="w-full border-2 border-slate-200 rounded-lg p-3 font-mono outline-none" /></div>
            <div><label className="text-xs font-bold text-slate-500 uppercase">Mật khẩu bàn (Để trống = ko cần)</label><input value={tableLoginPass} onChange={e => setTableLoginPass(e.target.value)} placeholder="vd: 123456" className="w-full border-2 border-slate-200 rounded-lg p-3 font-mono outline-none" /></div>
            <div><label className="text-xs font-bold text-slate-500 uppercase">Camera URL (RTSP/HTTP)</label><input value={tableCameraUrl} onChange={e => setTableCameraUrl(e.target.value)} className="w-full border-2 border-slate-200 rounded-lg p-3 text-xs font-mono outline-none" /></div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowTableModal(false)} className="flex-1 py-3 bg-slate-100 font-bold rounded-xl hover:bg-slate-200">Hủy</button>
              <button onClick={handleSaveTable} disabled={isSubmitting} className="flex-1 py-3 bg-orange-600 text-white font-bold rounded-xl hover:bg-orange-700 shadow-lg disabled:opacity-50">{isSubmitting ? 'Lưu...' : 'Lưu Bàn'}</button>
            </div>
          </div>
        </div>
      )}

      {showAddUser && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-xl uppercase">Thêm Nhân Viên</h3>
            <input value={newUserEmail} onChange={e => setNewUserEmail(e.target.value)} className="w-full border p-3 rounded-lg" placeholder="Email đăng nhập" />
            <input type="password" value={newUserPassword} onChange={e => setNewUserPassword(e.target.value)} className="w-full border p-3 rounded-lg" placeholder="Mật khẩu" />
            <select value={newUserRole} onChange={e => setNewUserRole(e.target.value)} className="w-full border p-3 rounded-lg bg-white">
              {allRoles.map(r => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
            <div className="flex gap-3">
              <button onClick={() => setShowAddUser(false)} className="flex-1 bg-gray-100 py-3 rounded-lg font-bold">Hủy</button>
              <button onClick={handleAddUser} className="flex-1 bg-blue-600 text-white py-3 rounded-lg font-bold">Tạo User</button>
            </div>
          </div>
        </div>
      )}

      {showRoleModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl p-6 space-y-4 shadow-2xl my-8">
            <div className="flex justify-between items-center"><h3 className="font-black text-xl uppercase">Cấu hình Vai trò</h3><button onClick={() => setShowRoleModal(false)}><X /></button></div>
            <div className="grid grid-cols-2 gap-4">
              <input value={newRoleName} onChange={e => setNewRoleName(e.target.value)} className="border p-2 rounded" placeholder="Tên vai trò (vd: Thu ngân)" />
              <input type="color" value={newRoleColor} onChange={e => setNewRoleColor(e.target.value)} className="h-10 w-full cursor-pointer" />
            </div>
            <input value={newRoleDesc} onChange={e => setNewRoleDesc(e.target.value)} className="w-full border p-2 rounded" placeholder="Mô tả ngắn" />
            <div className="h-[300px] overflow-y-auto border rounded p-4 bg-slate-50 grid grid-cols-2 gap-4">
              {PERMISSION_MODULES.map(m => (
                <div key={m.key} className="bg-white p-3 rounded border shadow-sm">
                  <h4 className="font-bold text-sm uppercase mb-2 border-b pb-1">{m.label}</h4>
                  <div className="space-y-2">
                    {m.permissions.map(p => (
                      <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input type="checkbox" checked={newRolePerms.includes(p.id)} onChange={() => togglePermission(p.id)} className="w-4 h-4 accent-indigo-600" />
                        {p.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button onClick={handleSaveRole} className="w-full bg-indigo-600 text-white py-3 rounded-lg font-bold shadow hover:bg-indigo-700">Lưu Cấu Hình</button>
          </div>
        </div>
      )}

      {showImportModal && importItem && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-80 p-6 space-y-4 shadow-2xl text-center">
            <h3 className="font-bold text-lg">Nhập kho: {importItem.name}</h3>
            <div className="flex items-center justify-center gap-2">
              <button onClick={() => setImportQty(q => q - 1)} className="w-10 h-10 bg-gray-200 rounded font-bold">-</button>
              <input type="number" value={importQty} onChange={e => setImportQty(Number(e.target.value))} className="w-20 text-center font-bold text-xl border-b-2 outline-none" />
              <button onClick={() => setImportQty(q => q + 1)} className="w-10 h-10 bg-gray-200 rounded font-bold">+</button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowImportModal(false)} className="flex-1 py-2 bg-gray-100 rounded">Hủy</button>
              <button onClick={handleImportStock} className="flex-1 py-2 bg-blue-600 text-white rounded font-bold">Nhập</button>
            </div>
          </div>
        </div>
      )}

      {showTransferModal && transferSourceTable && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4 animate-fade-in">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-black text-xl uppercase text-slate-800">Chuyển Bàn</h3>
              <button onClick={() => setShowTransferModal(false)} className="text-slate-400 hover:text-slate-600"><X size={24} /></button>
            </div>

            <div className="flex items-center gap-4 bg-orange-50 p-4 rounded-xl border border-orange-100">
              <div className="flex-1 text-center">
                <div className="text-xs text-slate-500 uppercase font-bold mb-1">Từ bàn</div>
                <div className="font-black text-xl text-orange-600">{transferSourceTable.name}</div>
              </div>
              <ArrowRightLeft className="text-orange-300" size={32} />
              <div className="flex-1 text-center">
                <div className="text-xs text-slate-500 uppercase font-bold mb-1">Sang bàn</div>
                <div className={`font-black text-xl ${transferTargetId ? 'text-blue-600' : 'text-slate-300'}`}>
                  {transferTargetId ? tables.find(t => t.id === transferTargetId)?.name : '?'}
                </div>
              </div>
            </div>

            <div>
              <label className="text-sm font-bold text-slate-700 uppercase mb-3 block">Chọn bàn trống:</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[300px] overflow-y-auto custom-scrollbar p-1">
                {tables.filter(t => t.id !== transferSourceTable.id && t.status === TableStatus.AVAILABLE).map(t => (
                  <button
                    key={t.id}
                    onClick={() => setTransferTargetId(t.id)}
                    className={`p-4 rounded-xl border-2 font-bold text-sm transition-all flex flex-col items-center justify-center gap-1
                                    ${transferTargetId === t.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-md ring-2 ring-blue-200 scale-[0.98]'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-600 hover:shadow-sm'
                      }`}
                  >
                    {t.name}
                    <span className="text-[10px] font-normal opacity-60 bg-slate-100 px-1.5 rounded">Trống</span>
                  </button>
                ))}

                {tables.filter(t => t.id !== transferSourceTable.id && t.status === TableStatus.AVAILABLE).length === 0 && (
                  <div className="col-span-full flex flex-col items-center justify-center py-8 text-slate-400 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50">
                    <span className="italic font-medium">Không còn bàn nào trống!</span>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2 flex gap-3 border-t mt-2">
              <button onClick={() => setShowTransferModal(false)} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold text-slate-600 hover:bg-slate-200 transition-colors">Hủy</button>
              <button
                onClick={handleConfirmTransfer}
                disabled={!transferTargetId || isSubmitting}
                className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-bold shadow-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
              >
                {isSubmitting ? 'Đang chuyển...' : <><CheckCircle2 size={18} /> Xác nhận chuyển</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {invoiceTable && !receiptState && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-4xl rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b flex justify-between items-center bg-slate-50">
              <h3 className="font-black text-xl uppercase text-slate-700 flex items-center gap-2"><Receipt /> Thanh Toán: {invoiceTable.name}</h3>
              <button onClick={() => { setInvoiceTable(null); setRequestPlayerName(null); }}><X /></button>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {checkoutMode === 'player' || requestPlayerName ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 mb-4">
                    <button onClick={() => { setCheckoutMode('all'); setRequestPlayerName(null); }} className="text-sm font-bold text-slate-400 hover:text-slate-600">Thanh toán chung</button>
                    <span className="text-slate-300">|</span>
                    <span className="text-sm font-bold text-blue-600 border-b-2 border-blue-600">Theo người</span>
                  </div>

                  {(() => {
                    const freshTable = tables.find(t => t.id === invoiceTable.id) || invoiceTable;
                    const rawPlayers = ((freshTable as any).currentConfig?.players || []) as any[];
                    const playerEntries = rawPlayers.map((raw, i) => ({ raw, name: getPlayerDisplayName(raw), i })).filter(e => e.name);

                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {playerEntries.map((p, idx) => {
                          const bill = getTableBill(freshTable);
                          const n = Math.max(1, playerEntries.length);
                          const pastShare = calculatePrecisePastShare(bill.matchOrders, n);
                          const currentTimeFee = roundTo100(manualTimeFee);
                          const currentShares = splitRoundedShares100(currentTimeFee, n);
                          const timeFee = pastShare + (currentShares[idx] || 0);
                          const playerOrders = activeOrders.filter(o => o.tableId === freshTable.id && !isTimeOrder(o) && samePlayer(o.orderedBy || '', p.name));
                          const menuTotal = playerOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
                          const total = timeFee + menuTotal;
                          const isTarget = requestPlayerName ? samePlayer(requestPlayerName, p.name) : false;

                          return (
                            <div key={idx} className={`border rounded-xl p-4 flex flex-col justify-between ${isTarget ? 'border-red-500 bg-red-50 ring-2 ring-red-200' : 'border-slate-200 bg-white'}`}>
                              <div>
                                <div className="font-black text-lg text-slate-800 uppercase flex justify-between">
                                  {p.name}
                                  {isTarget && <span className="text-[10px] bg-red-600 text-white px-2 py-1 rounded">YÊU CẦU</span>}
                                </div>
                                <div className="mt-2 space-y-1 text-sm text-slate-600">
                                  <div className="flex justify-between"><span>Menu ({playerOrders.length} món):</span><span className="font-bold">{fmtVND(menuTotal)}</span></div>
                                  <div className="flex justify-between"><span>Giờ chơi:</span><span className="font-bold">{fmtVND(timeFee)}</span></div>
                                </div>
                              </div>
                              <div className="mt-4 pt-4 border-t border-slate-200/50">
                                <div className="flex justify-between items-center mb-3">
                                  <span className="font-bold text-slate-500">TỔNG CỘNG</span>
                                  <span className="font-black text-xl text-blue-700">{fmtVND(total)}</span>
                                </div>
                                <div className="mt-2 text-center">
                                  <button onClick={() => commitPlayerCheckout(p.name, true, freshTable)} className="flex items-center justify-center gap-2 w-full py-2 bg-blue-600 text-white rounded font-bold hover:bg-blue-700 shadow uppercase"><Printer size={16} /> Thu & In Bill</button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="flex flex-col h-full">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="text-sm font-bold text-orange-600 border-b-2 border-orange-600">Thanh toán chung</span>
                    <span className="text-slate-300">|</span>
                    <button onClick={() => setCheckoutMode('player')} className="text-sm font-bold text-slate-400 hover:text-slate-600">Theo người</button>
                  </div>

                  <div className="flex-1 space-y-2 overflow-y-auto">
                    {(() => {
                      const bill = getTableBill(invoiceTable);
                      return (
                        <>
                          {(bill.mergedOrders.length > 0 || bill.currentOrders.length > 0) && (
                            <div className="mb-3 pb-3 border-b border-dashed border-slate-300">
                              <div className="text-xs font-bold text-slate-400 uppercase mb-2">Menu & Đồ uống</div>
                              {[...bill.mergedOrders, ...bill.currentOrders].map((order, idx) => (
                                <div key={order.id} className="mb-1">
                                  {order.items?.map((item, iIdx) => (
                                    <div key={`${order.id}_${iIdx}`} className="flex justify-between text-sm py-0.5">
                                      <span className="text-slate-700">{item.name} <span className="text-xs text-slate-400">x{item.quantity}</span></span>
                                      <span className="font-medium">{fmtVND((Number(item.price) || 0) * (Number(item.quantity) || 1))}</span>
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="text-xs font-bold text-slate-400 uppercase mb-2">Lịch sử & Phụ thu</div>
                          {bill.allTimeOrders.map((o, i) => (
                            <div key={i} className="flex justify-between text-sm py-1">
                              <span>{o.items?.[0]?.metadata?.isTimeFee ? o.items[0].name : (o.matchLabel || o.items?.[0]?.name)}</span>
                              <span className={Number(o.totalAmount) < 0 ? "text-red-500" : ""}>{fmtVND(Number(o.totalAmount))}</span>
                            </div>
                          ))}

                          <div className="flex justify-between items-center mt-3 pt-2 border-t border-orange-100 pl-2"><span className="text-sm font-bold text-slate-500">Tiền giờ hiện tại:</span><div className="flex items-center gap-1"><input type="number" value={manualTimeFee} onChange={e => setManualTimeFee(Number(e.target.value))} onBlur={() => setManualTimeFee(prev => roundTo100(prev))} className="w-24 text-right font-bold text-slate-800 border rounded px-2 py-1 outline-none" /><span className="text-xs text-slate-400">đ</span></div></div>
                          <div className="flex justify-between items-center pt-4 mt-2 border-t border-slate-200"><span className="font-black text-lg">Tổng cộng</span><span className="font-black text-2xl text-orange-600">{fmtVND(bill.totalAmount)}đ</span></div>
                        </>
                      );
                    })()}
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-200">
                    <button onClick={() => commitCommonCheckout(true)} className="flex items-center justify-center gap-2 w-full py-4 bg-orange-600 text-white font-black rounded-xl hover:bg-orange-700 shadow-lg uppercase"><Printer /> THU TIỀN & IN BILL</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {receiptState && <InvoicePrint invoice={receiptState.invoice} onClose={() => { setReceiptState(null); setInvoiceTable(null); }} onConfirm={receiptState.onConfirm} />}
    </div>
  );
};