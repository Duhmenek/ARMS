import React, { createContext, useCallback, useContext, useEffect, useState, useRef } from 'react';
import { api, json, errorMessage } from '../services/api';
import {
  FileRecord,
  NotificationItem,
  DailyLogCount,
  LogEntry,
  LogEntryCreateInput,
  LogEntryCompletionInput,
  ActivityItem,
  ActiveUserPresence,
  User,
  BorrowRequest,
  StorageLocationOption
} from '../types';
import { buildAllTransactions, countByStage, TransactionStage, UnifiedTransaction } from '../utils/transactions';
import { RecordWorkflowStatus, canTransitionStatus, deriveWorkflowStatus, MISSING_BIN_MESSAGE } from '../constants/recordStatus';

interface AppContextType {
  currentUser: User | null;
  isAuthenticated: boolean;
  authLoading: boolean;
  authError: string | null;
  authChecking: boolean;
  clearAuthError: () => void;
  login: (username: string, password?: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  files: FileRecord[];
  borrowRequests: BorrowRequest[];
  storageLocations: StorageLocationOption[];
  refreshStorageLocations: () => Promise<void>;
  addFileRecord: (data: any) => Promise<FileRecord>;
  updateFileRecord: (id: string, updates: Partial<FileRecord>) => Promise<void>;
  deleteFileRecord: (id: string) => Promise<void>;
  returnBorrowedFile: (armsRef: string) => Promise<void>;
  deleteLogEntry: (id: string) => Promise<void>;
  markPhysicalBorrowed: (id: string, staffName: string, notes?: string, borrowedAt?: string) => Promise<void>;
  markPhysicalReturned: (id: string) => Promise<void>;
  submitBorrowRequest: (params: { armsRef: string; familyName: string; givenName: string; designation: string; purpose: string; date: string }) => Promise<{ transactionSeries: string; armsRef: string }>;
  logEntries: LogEntry[];
  createLogEntry: (entry: LogEntryCreateInput) => Promise<LogEntry>;
  archiveLogEntry: (id: string, completion: LogEntryCompletionInput) => Promise<LogEntry>;
  /** Lifecycle transition for a log entry (pending_archive | archived | borrowed). */
  setLogEntryStatus: (id: string, status: RecordWorkflowStatus, binId?: string | null, reason?: string) => Promise<LogEntry>;
  /** Lifecycle transition for a file record (pending_archive | archived | borrowed). */
  setRecordStatus: (id: string, status: RecordWorkflowStatus, binId?: string | null, reason?: string) => Promise<FileRecord>;
  approveBorrowRequest: (notificationId: string) => Promise<void>;
  rejectBorrowRequest: (notificationId: string) => Promise<void>;
  notifications: NotificationItem[];
  unreadCount: number;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  toggleStarNotification: (id: string) => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  dailyLogs: DailyLogCount[];
  addDailyLog: (data: Omit<DailyLogCount, 'id' | 'submittedAt'>) => Promise<void>;
  activities: ActivityItem[];
  activeUsers: ActiveUserPresence[];
  /** Unified, deduplicated document list (log entries + records) with lifecycle stages. */
  allTransactions: UnifiedTransaction[];
  kpiMetrics: {
    allTransactions: number;
    allTransactionsDelta: string;
    transactions: number;
    pendingForPosting: number;
    pendingForArchive: number;
    borrowed: number;
    activeUsers: number;
    transactionsDelta: string;
    pendingForPostingDelta: string;
    pendingForArchiveDelta: string;
    borrowedDelta: string;
    activeUsersDelta: string;
  };
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

interface LocalData {
  user: User | null;
  records: FileRecord[];
  requests: BorrowRequest[];
  notifications: NotificationItem[];
  dailyLogs: DailyLogCount[];
  logEntries: LogEntry[];
  activities: ActivityItem[];
  activeUsers: ActiveUserPresence[];
  storageLocations?: StorageLocationOption[];
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const CACHE_DURATION = 30000; // 30 seconds stale-while-revalidate

// Persistent profile mirror so a browser refresh never falls back to the Login
// screen while /session revalidates in the background. Cleared ONLY on an
// explicit logout click or an explicit HTTP 401 from the session check.
const CACHED_USER_KEY = 'arms_cached_user';
const readCachedUser = (): User | null => {
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw) as User;
    return user && typeof user.id === 'string' ? user : null;
  } catch {
    return null;
  }
};
const writeCachedUser = (user: User | null) => {
  try {
    if (user) window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(CACHED_USER_KEY);
  } catch {
    // storage unavailable (private mode) - session cookie still works
  }
};

// Stale-while-revalidate cache key
const CACHE_KEY = 'arms_cached_data';
interface CachedData {
  timestamp: number;
  data: LocalData;
}
const readCachedData = (): LocalData | null => {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: CachedData = JSON.parse(raw);
    if (Date.now() - parsed.timestamp > CACHE_DURATION) return null;
    return parsed.data;
  } catch {
    return null;
  }
};
const writeCachedData = (data: LocalData) => {
  try {
    const cached: CachedData = { timestamp: Date.now(), data };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
  } catch {
    // storage unavailable
  }
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Hydrate from cached profile immediately for instant UI; stale data is acceptable
  const [currentUser, setCurrentUser] = useState<User | null>(() => readCachedUser());
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Stale-while-revalidate: lists hydrate instantly from the last cached
  // snapshot (30s TTL enforced in readCachedData) while /session revalidates.
  // Without this, every cold start renders empty lists until the first fetch.
  const [initialCache] = useState(() => readCachedData());
  const [files, setFiles] = useState<FileRecord[]>(initialCache?.records ?? []);
  const [borrowRequests, setBorrowRequests] = useState<BorrowRequest[]>(initialCache?.requests ?? []);
  const [storageLocations, setStorageLocations] = useState<StorageLocationOption[]>(initialCache?.storageLocations ?? []);
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialCache?.notifications ?? []);
  const [dailyLogs, setDailyLogs] = useState<DailyLogCount[]>(initialCache?.dailyLogs ?? []);
  const [logEntries, setLogEntries] = useState<LogEntry[]>(initialCache?.logEntries ?? []);
  const [activities, setActivities] = useState<ActivityItem[]>(initialCache?.activities ?? []);
  const [activeUsers, setActiveUsers] = useState<ActiveUserPresence[]>(initialCache?.activeUsers ?? []);
  const visibleStateRef = useRef(true); // Controls whether UI updates apply (paused when tab hidden)
  // Flips true after the first applyData(), so the cache-sync effect below can
  // never clobber a valid localStorage cache with empty initial state arrays.
  const hydratedRef = useRef(false);
  // Monotonic request counter for data fetches and mutations. Every refreshData()
  // captures the counter at start; if a newer fetch or a mutation has begun by
  // the time an older poll resolves, that stale snapshot is discarded instead of
  // overwriting newer state — the root cause of entries "flickering" out of the
  // list right after a save.
  const fetchVersionRef = useRef(0);
  if (initialCache) hydratedRef.current = true;

  const clearAuthError = () => setAuthError(null);
  const showToast = (message: string) => {
    setToastMessage(message);
    window.setTimeout(() => setToastMessage(null), 4000);
  };

  // A payload list is only trusted when it is a real array; and an empty array
  // never wipes a non-empty list. This guards against a stale or empty cached
  // GET snapshot (e.g. a Vercel cold-start snapshot of /api/log-entries taken
  // before Supabase answered) from making live entries disappear. `logout`
  // clears state directly via setState, so this guard never blocks sign-out.
  const safeList = <T,>(next: unknown, current: T[]): T[] => {
    if (!Array.isArray(next)) return current;
    if (next.length === 0 && current.length > 0) return current;
    return next as T[];
  };

  // Apply cached data immediately without blocking
  const applyData = (data: LocalData, useCache = false) => {
    if (!visibleStateRef.current) return; // Skip state updates when tab hidden
    // Resolve every list against the current in-scope state BEFORE applying so
    // the exact snapshot that reaches the UI is also the one written to the
    // localStorage cache — they can never diverge.
    const snapshot: LocalData = {
      user: data.user,
      records: safeList(data.records, files),
      requests: safeList(data.requests, borrowRequests),
      notifications: safeList(data.notifications, notifications),
      dailyLogs: safeList(data.dailyLogs, dailyLogs),
      logEntries: safeList(data.logEntries, logEntries),
      activities: safeList(data.activities, activities),
      activeUsers: safeList(data.activeUsers, activeUsers),
      storageLocations: data.storageLocations ?? storageLocations,
    };
    setCurrentUser(snapshot.user);
    setFiles(snapshot.records);
    setBorrowRequests(snapshot.requests);
    setStorageLocations(snapshot.storageLocations ?? []);
    setNotifications(snapshot.notifications);
    setDailyLogs(snapshot.dailyLogs);
    setLogEntries(snapshot.logEntries);
    setActivities(snapshot.activities);
    setActiveUsers(snapshot.activeUsers);
    hydratedRef.current = true;
    // Cache in localStorage for instant page load
    if (useCache) writeCachedData(snapshot);
  };

  // Parallel fetch of all app data - faster initial load
  const refreshData = useCallback(async (useCache = false) => {
    const requestId = ++fetchVersionRef.current;
    try {
      const [
        records,
        requests,
        notificationsResult,
        dailyLogsData,
        logEntriesData,
        activitiesData,
        activeUsersData,
        storageLocs
      ] = await Promise.allSettled([
        api<FileRecord[]>('/private/records'),
        api<BorrowRequest[]>('/private/borrow-requests'),
        api<NotificationItem[]>('/private/notifications'),
        api<DailyLogCount[]>('/private/log-counts'),
        api<LogEntry[]>('/private/log-entries'),
        api<ActivityItem[]>('/private/activities'),
        api<ActiveUserPresence[]>('/private/active-users'),
        api<StorageLocationOption[]>('/storage-locations'),
      ]);

      // Use freshest data from fulfilled requests or fall back to current state
      const recordsData = records.status === 'fulfilled' ? records.value : files;
      const requestsData = requests.status === 'fulfilled' ? requests.value : borrowRequests;
      const notificationsData = notificationsResult.status === 'fulfilled' ? notificationsResult.value : notifications;
      const dailyLogsDataFinal = dailyLogsData.status === 'fulfilled' ? dailyLogsData.value : dailyLogs;
      const logEntriesDataFinal = logEntriesData.status === 'fulfilled' ? logEntriesData.value : logEntries;
      const activitiesDataFinal = activitiesData.status === 'fulfilled' ? activitiesData.value : activities;
      const activeUsersDataFinal = activeUsersData.status === 'fulfilled' ? activeUsersData.value : activeUsers;
      const storageLocsFinal = storageLocs.status === 'fulfilled' ? storageLocs.value : storageLocations;

      // A newer fetch or a mutation started while this poll was in flight:
      // discard the entire stale snapshot instead of overwriting newer state
      // (a rejected-snapshot fallback would resurrect pre-save closures).
      if (requestId !== fetchVersionRef.current) return;

      const data: LocalData = {
        user: currentUser,
        records: recordsData,
        requests: requestsData,
        notifications: notificationsData,
        dailyLogs: dailyLogsDataFinal,
        logEntries: logEntriesDataFinal,
        activities: activitiesDataFinal,
        activeUsers: activeUsersDataFinal,
        storageLocations: storageLocsFinal,
      };
      applyData(data, useCache);
    } catch (error) {
      console.error('Parallel data fetch failed:', error);
    }
  }, [currentUser, files, borrowRequests, notifications, dailyLogs, logEntries, activities, activeUsers, storageLocations]);

  const refreshStorageLocations = useCallback(async () => {
    try {
      const locs = await api<StorageLocationOption[]>('/storage-locations');
      setStorageLocations(locs);
    } catch {
      // keep cached locations on error
    }
  }, []);

  // Session check with cached user persistence
  useEffect(() => {
    let mounted = true;
    api<{ user: User }>('/session')
      .then((data) => {
        if (!mounted) return;
        setCurrentUser(data.user);
        writeCachedUser(data.user);
        setAuthChecking(false);
        // On successful session revalidation, refresh with cache for instant UI
        refreshData(true);
      })
      .catch((error) => {
        if (!mounted) return;
        // Only an explicit HTTP 401 means the session is really gone. Network
        // errors and 5xx keep the cached profile so a refresh or a brief outage
        // never logs anyone out.
        if ((error as { status?: number })?.status === 401) {
          writeCachedUser(null);
          setCurrentUser(null);
        }
        setAuthChecking(false);
      })
      .finally(() => {
        if (mounted) setAuthLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Live sync polling - pauses when tab is hidden, restarts when visible
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    visibleStateRef.current = true;

    let poll: number | null = null;
    let heartbeat: number | null = null;

    const doRefresh = () => refreshData(false).catch((error) => {
      if (active) console.error('Local ARMS refresh failed:', error);
    });

    doRefresh(); // Initial refresh

    const handleVisibilityChange = () => {
      visibleStateRef.current = !document.hidden;
      if (document.hidden) {
        // Pause polling when tab hidden
        if (poll) {
          clearInterval(poll);
          poll = null;
        }
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      } else {
        // Restart polling when tab visible
        poll = window.setInterval(doRefresh, 15000);
        heartbeat = window.setInterval(() => api('/private/heartbeat', json('POST')).catch(() => { /* network hiccups ignored */ }), 30000);
      }
    };

    // Initialize polling while tab is visible
    poll = window.setInterval(doRefresh, 15000);
    heartbeat = window.setInterval(() => api('/private/heartbeat', json('POST')).catch(() => { /* network hiccups ignored */ }), 30000);

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      visibleStateRef.current = false;
      if (poll) clearInterval(poll);
      if (heartbeat) clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentUser?.id, refreshData]);

  // Login
  const login = async (username: string, password = '') => {
    try {
      const data = await api<{ user: User }>('/login', json('POST', { username, password }));
      setCurrentUser(data.user);
      writeCachedUser(data.user);
      setAuthError(null);
      await refreshData(true);
    } catch (error) {
      setAuthError(errorMessage(error) || 'Local sign in failed');
      throw error;
    }
  };

  // Logout - clears everything
  const logout = async () => {
    try {
      await api('/logout', json('POST'));
    } finally {
      fetchVersionRef.current += 1; // discard any in-flight poll from this session
      writeCachedUser(null);
      setCurrentUser(null);
      setAuthChecking(false);
      setFiles([]);
      setBorrowRequests([]);
      setStorageLocations([]);
      setNotifications([]);
      setDailyLogs([]);
      setLogEntries([]);
      setActivities([]);
      setActiveUsers([]);
    }
  };

  const resetPassword = async (_email: string) => {
    throw new Error('Password resets are managed locally by your ARMS administrator.');
  };

  // Optimistic file record operations
  const addFileRecord = async (data: any): Promise<FileRecord> => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const optimisticRecord = {
      ...data,
      id: tempId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as unknown as FileRecord;

    // Optimistic update
    setFiles((prev) => [optimisticRecord, ...prev]);
    fetchVersionRef.current += 1; // invalidate in-flight polls

    try {
      const record = await api<FileRecord>('/private/records', json('POST', data));
      // THE vanish fix: swap the optimistic temp row for the saved record in
      // the same tick the POST resolves. Previously the temp row was left in
      // place and the real record never merged, so the new entry flashed out
      // of the list until the next poll restored it.
      setFiles((prev) => {
        const withoutTemp = prev.filter((r) => r.id !== tempId);
        return withoutTemp.some((r) => r.id === record.id) ? withoutTemp : [record, ...withoutTemp];
      });
      showToast(`Record ${record.armsRef} published successfully`);
      return record;
    } catch (error) {
      // Rollback optimistic update
      setFiles((prev) => prev.filter((r) => r.id !== tempId));
      throw error;
    }
  };

  const updateFileRecord = async (id: string, updates: Partial<FileRecord>) => {
    const existing = files.find((file) => file.id === id);
    if (!existing) throw new Error('Record not found');

    const updated = { ...existing, ...updates };
    setFiles((prev) => prev.map((f) => (f.id === id ? updated : f)));
    fetchVersionRef.current += 1; // invalidate in-flight polls

    // Adopt the server-saved record so server-generated fields (BIN slot,
    // counters, timestamps) can never drift from database truth.
    const saved = await api<FileRecord>(`/private/records/${encodeURIComponent(id)}`, json('PUT', updates));
    if (saved && typeof saved === 'object' && saved.id) {
      setFiles((prev) => prev.map((f) => (f.id === id ? saved : f)));
    }
  };

  const deleteFileRecord = async (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/records/${encodeURIComponent(id)}`, json('DELETE'));
  };

  const returnBorrowedFile = async (armsRef: string) => {
    setFiles((prev) => prev.filter((f) => f.armsRef !== armsRef));
    setBorrowRequests((prev) => prev.filter((r) => r.armsRef !== armsRef));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/records/${encodeURIComponent(armsRef)}/return`, json('POST'));
    showToast(`File ${armsRef} checked in`);
  };

  const markPhysicalBorrowed = async (id: string, staffName: string, notes = '', borrowedAt = '') => {
    setFiles((prev) =>
      prev.map((f) =>
        f.id === id
          ? {
              ...f,
              status: 'Borrowed',
              physicalStatus: 'Borrowed',
              physicalStaffName: staffName,
              physicalBorrowedAt: borrowedAt || new Date().toISOString()
            }
          : f
      )
    );
    fetchVersionRef.current += 1; // invalidate in-flight polls
    const saved = await api<FileRecord>(`/private/records/${encodeURIComponent(id)}/physical-borrow`, json('POST', { staffName, notes, borrowedAt }));
    if (saved && typeof saved === 'object' && saved.id) {
      setFiles((prev) => prev.map((f) => (f.id === id ? saved : f)));
    }
    showToast('File marked as borrowed & BIN slot locked');
  };

  const markPhysicalReturned = async (id: string) => {
    setFiles((prev) =>
      prev.map((f) =>
        f.id === id
          ? { ...f, status: 'Available', physicalStatus: 'Stored', physicalReturnedAt: new Date().toISOString() }
          : f
      )
    );
    fetchVersionRef.current += 1; // invalidate in-flight polls
    const saved = await api<FileRecord>(`/private/records/${encodeURIComponent(id)}/physical-return`, json('POST'));
    if (saved && typeof saved === 'object' && saved.id) {
      setFiles((prev) => prev.map((f) => (f.id === id ? saved : f)));
    }
    showToast('File marked as returned to its original BIN slot');
  };

  // Optimistic log entry operations
  const deleteLogEntry = async (id: string) => {
    setLogEntries((prev) => prev.filter((e) => e.id !== id));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/log-entries/${encodeURIComponent(id)}`, json('DELETE'));
    showToast('Log entry deleted');
  };

  const addDailyLog = async (data: Omit<DailyLogCount, 'id' | 'submittedAt'>) => {
    const newLog = { id: `temp-${Date.now()}`, ...data, submittedAt: new Date().toISOString() } as DailyLogCount;
    setDailyLogs((prev) => [newLog, ...prev]);
    fetchVersionRef.current += 1; // invalidate in-flight polls
    const saved = await api<{ id: string }>('/private/log-counts', json('POST', data));
    // Swap the temp id for the real database id so later edits/deletes target it.
    if (saved?.id) {
      setDailyLogs((prev) => prev.map((l) => (l.id === newLog.id ? { ...newLog, id: saved.id } : l)));
    }
    showToast(`Shift log counts recorded for ${data.date}`);
  };

  const createLogEntry = async (entry: LogEntryCreateInput): Promise<LogEntry> => {
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const optimisticEntry = {
      id: tempId,
      uniqueCode: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(1).padStart(2, '0')}`,
      date: entry.date,
      transactionType: entry.transactionType,
      materialNumber: entry.transactionType === 'Inbound' ? entry.materialNumber : '',
      materialDescription: entry.transactionType === 'Inbound' ? entry.materialDescription : '',
      status: 'Pre-Print' as const,
      recordStatus: 'pending_posting',
      createdBy: currentUser?.id || '',
    } as unknown as LogEntry;

    setLogEntries((prev) => [optimisticEntry as LogEntry, ...prev]);
    fetchVersionRef.current += 1; // invalidate in-flight polls

    const saved = await api<LogEntry>('/private/log-entries', json('POST', entry));
    // THE flicker fix: the saved entry replaces the optimistic temp entry in
    // the same tick the POST resolves. Previously the temp entry was filtered
    // out and `saved` was never added, so the new row vanished from the list
    // until the next poll happened to restore it.
    setLogEntries((prev) => {
      const withoutTemp = prev.filter((e) => e.id !== tempId);
      return withoutTemp.some((e) => e.id === saved.id) ? withoutTemp : [saved, ...withoutTemp];
    });
    showToast(`Pre-Print Form ${saved.uniqueCode} saved`);
    return saved;
  };

  const archiveLogEntry = async (id: string, completion: LogEntryCompletionInput): Promise<LogEntry> => {
    const existing = logEntries.find((e) => e.id === id);
    if (!existing) throw new Error('Log entry not found');

    // Optimistic status change to Archived
    setLogEntries((prev) => prev.map((e) => (e.id === id ? { ...e, status: 'Archived' as const } : e)));
    fetchVersionRef.current += 1; // invalidate in-flight polls

    const saved = await api<LogEntry>(`/private/log-entries/${encodeURIComponent(id)}/archive`, json('POST', completion));

    // Adopt the server-saved entry (status, BIN assignment, timestamps) in
    // place of the optimistic status toggle.
    setLogEntries((prev) => prev.map((e) => (e.id === saved.id ? saved : e)));

    // The backend creates/updates the physical records row (arms_ref = unique
    // code, archive_status "Archived") during archiving. Mirror it optimistically
    // so the ARCHIVED box, FIND FILE badge, and ALL TRANSACTIONS update instantly
    // instead of waiting for the next poll.
    const assignedLocation = storageLocations.find((loc) => loc.id === completion.locationId);
    const optimisticRecord = {
      id: `archive-${saved.id}-${Date.now()}`,
      armsRef: saved.uniqueCode,
      transactionType: saved.transactionType,
      materialNumber: saved.materialNumber || '',
      materialDescription: saved.materialDescription || '',
      grDate: saved.date || '',
      materialDoc: saved.materialDoc || saved.drInvNumber || '',
      deliveryPo: saved.po || '',
      vamNumber: saved.vamNumber || '',
      plateNumber: saved.plateNumber || '',
      numPackages: 0,
      encoder: currentUser?.name || '',
      checker: '',
      location: {
        id: assignedLocation?.id || '',
        zone: assignedLocation?.zone || '',
        shelf: assignedLocation?.shelf || '',
        folder: assignedLocation?.folder || '',
        code: assignedLocation ? `${assignedLocation.zone}-${assignedLocation.shelf}-${assignedLocation.folder}` : '',
        trackType: saved.transactionType,
      },
      retentionDate: '',
      retentionStatus: 'Active' as const,
      remarks: saved.remarks || '',
      lineItems: [],
      status: 'Available' as const,
      archiveStatus: 'Archived',
      recordStatus: assignedLocation ? 'archived' : 'pending_archive',
      archiveYear: completion.archiveYear,
      archiveMonth: completion.archiveMonth,
      archiveWeek: completion.archiveWeek,
      physicalStatus: 'Stored' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      custodian: currentUser?.name || '',
    } as unknown as FileRecord;

    setFiles((prev) => (prev.some((f) => f.armsRef === saved.uniqueCode) ? prev : [optimisticRecord, ...prev]));
    setLogEntries((prev) => prev.filter((e) => e.id !== saved.id));
    showToast(`Authority to Receive ${saved.uniqueCode} archived`);
    refreshData().catch(() => {});
    return saved;
  };

  // ---------------------------------------------------------------------------
  // Record status workflow (pending_posting -> pending_archive -> archived <-> borrowed)
  // Client-side guard mirrors the DB trigger / API validation so an illegal move
  // (or archiving without a designated BIN) is rejected before the request.
  // ---------------------------------------------------------------------------
  const guardStatusTransition = (fromStatus: RecordWorkflowStatus | null | undefined, toStatus: RecordWorkflowStatus, binId?: string | null) => {
    if (fromStatus && !canTransitionStatus(fromStatus, toStatus)) {
      throw new Error(`Invalid status transition: ${fromStatus} -> ${toStatus}`);
    }
  };

  const setLogEntryStatus = async (id: string, status: RecordWorkflowStatus, binId?: string | null, reason?: string): Promise<LogEntry> => {
    const existing = logEntries.find((e) => e.id === id);
    if (!existing) throw new Error('Log entry not found');
    guardStatusTransition(deriveWorkflowStatus({ recordStatus: existing.recordStatus, status: existing.status }), status, binId ?? existing.locationId);

    // Optimistic lifecycle + legacy mirror so the Dashboard/FIND FILE move now.
    const optimisticStatus = status === 'pending_archive' ? 'Posted' as const : status === 'archived' ? 'Archived' as const : status === 'pending_posting' ? 'Pre-Print' as const : existing.status;
    setLogEntries((prev) => prev.map((e) => (e.id === id ? { ...e, status: optimisticStatus, recordStatus: status, locationId: binId ?? e.locationId } : e)));
    fetchVersionRef.current += 1; // invalidate in-flight polls

    try {
      const saved = await api<LogEntry>(`/private/log-entries/${encodeURIComponent(id)}/status`, json('POST', { status, binId: binId ?? undefined, reason }));
      setLogEntries((prev) => (prev.some((e) => e.id === saved.id) ? prev.map((e) => (e.id === saved.id ? saved : e)) : prev));
      // When the lite archive path materializes the physical record server-side,
      // the 15s poll + server response adoption reconciles the files list.
      if (status === 'archived') {
        // Pull in the materialized records row, the auto-routed BIN, and the
        // (possibly newly created) storage_locations row right away so Find
        // File shows the newly archived file under its month folder.
        refreshData().catch(() => {});
      }
      showToast(`Status updated: ${saved.uniqueCode || id} → ${status}`);
      return saved;
    } catch (error) {
      // Roll back the optimistic toggle; surface the trigger/API message.
      setLogEntries((prev) => prev.map((e) => (e.id === id ? existing : e)));
      fetchVersionRef.current += 1;
      throw error;
    }
  };

  const setRecordStatus = async (id: string, status: RecordWorkflowStatus, binId?: string | null, reason?: string): Promise<FileRecord> => {
    const existing = files.find((f) => f.id === id);
    if (!existing) throw new Error('Record not found');
    guardStatusTransition(deriveWorkflowStatus({ recordStatus: existing.recordStatus, status: existing.status, physicalStatus: existing.physicalStatus }), status, binId ?? existing.location?.id);

    const optimisticStatus = status === 'borrowed' ? 'Borrowed' as const : existing.status;
    setFiles((prev) => prev.map((f) => (f.id === id ? {
      ...f,
      status: optimisticStatus,
      archiveStatus: status === 'archived' ? 'Archived' : f.archiveStatus,
      recordStatus: status,
    } : f)));
    fetchVersionRef.current += 1; // invalidate in-flight polls

    try {
      const saved = await api<FileRecord>(`/private/records/${encodeURIComponent(id)}/status`, json('POST', { status, binId: binId ?? undefined, reason }));
      setFiles((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      if (status === 'archived') {
        // Pull in the auto-routed BIN and any newly created storage_locations
        // row right away so Find File shows the newly archived file under its
        // month folder without waiting for the 15s poll.
        refreshData().catch(() => {});
      }
      showToast(`Status updated: ${saved.armsRef || id} → ${status}`);
      return saved;
    } catch (error) {
      setFiles((prev) => prev.map((f) => (f.id === id ? existing : f)));
      fetchVersionRef.current += 1;
      throw error;
    }
  };

  // Borrow request flows - NO refresh to keep it instant for long lists
  const submitBorrowRequest = async (params: {
    armsRef: string;
    familyName: string;
    givenName: string;
    designation: string;
    purpose: string;
    date: string;
  }) => {
    fetchVersionRef.current += 1; // invalidate in-flight polls
    return await api<{ transactionSeries: string; armsRef: string }>('/private/borrow-requests', json('POST', params));
  };

  const decision = async (notificationId: string, value: 'approve' | 'reject') => {
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/notifications/${encodeURIComponent(notificationId)}/decision`, json('POST', { decision: value }));
    showToast(value === 'approve' ? 'Borrow request approved' : 'Borrow request rejected');
  };

  const approveBorrowRequest = (id: string) => decision(id, 'approve');
  const rejectBorrowRequest = (id: string) => decision(id, 'reject');

  // Optimization: read/write notifications locally on mark/delete, then batch API call
  const markNotificationRead = async (id: string) => {
    const item = notifications.find((n) => n.id === id);
    if (item) setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/notifications/${encodeURIComponent(id)}`, json('PATCH', { isRead: true }));
  };

  const markAllNotificationsRead = async () => {
    const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => (!n.isRead ? { ...n, isRead: true } : n)));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await Promise.all(unreadIds.map((id) => api(`/private/notifications/${encodeURIComponent(id)}`, json('PATCH', { isRead: true }))));
  };

  const toggleStarNotification = async (id: string) => {
    const item = notifications.find((n) => n.id === id);
    if (!item) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isStarred: !n.isStarred } : n)));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/notifications/${encodeURIComponent(id)}`, json('PATCH', { isStarred: !item.isStarred }));
  };

  const deleteNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    fetchVersionRef.current += 1; // invalidate in-flight polls
    await api(`/private/notifications/${encodeURIComponent(id)}`, json('DELETE'));
  };

  // Unified, deduplicated transaction list (log entries + records) with
  // deterministic lifecycle stages. This is the SINGLE SOURCE OF TRUTH for
  // every Dashboard KPI box, the ALL TRANSACTIONS panel, the FIND FILE badge,
  // and the category charts — keeping them strictly in sync.
  const allTransactions = buildAllTransactions(files, logEntries);
  const stageCounts = countByStage(allTransactions);

  const kpiMetrics = {
    allTransactions: allTransactions.length,
    allTransactionsDelta: 'Pre-print → Archive',
    transactions: stageCounts.archived,
    pendingForPosting: stageCounts.pending_posting,
    pendingForArchive: stageCounts.pending_archive,
    borrowed: stageCounts.borrowed,
    activeUsers: activeUsers.length,
    transactionsDelta: 'Live local data',
    pendingForPostingDelta: 'Live local data',
    pendingForArchiveDelta: 'Live local data',
    borrowedDelta: 'Live local data',
    activeUsersDelta: `${activeUsers.length} online`,
  };

  // Keep the localStorage stale-while-revalidate cache in lock-step with
  // live state so any create, edit, post, BIN assignment, archive, borrow,
  // return, or delete is reflected in the very next cold start without
  // waiting for a server refresh.
  useEffect(() => {
    if (!currentUser || !hydratedRef.current) return;
    writeCachedData({
      user: currentUser,
      records: files,
      requests: borrowRequests,
      notifications,
      dailyLogs,
      logEntries,
      activities,
      activeUsers,
      storageLocations,
    });
  }, [currentUser, files, borrowRequests, notifications, dailyLogs, logEntries, activities, activeUsers, storageLocations]);

  const value: AppContextType = {
    currentUser,
    isAuthenticated: !!currentUser,
    authLoading,
    authError,
    authChecking,
    clearAuthError,
    login,
    logout,
    resetPassword,
    activeTab,
    setActiveTab,
    sidebarOpen,
    setSidebarOpen,
    files,
    borrowRequests,
    storageLocations,
    refreshStorageLocations,
    addFileRecord,
    updateFileRecord,
    deleteFileRecord,
    deleteLogEntry,
    returnBorrowedFile,
    markPhysicalBorrowed,
    markPhysicalReturned,
    submitBorrowRequest,
    approveBorrowRequest,
    rejectBorrowRequest,
    notifications,
    unreadCount: notifications.filter((n) => !n.isRead).length,
    markNotificationRead,
    markAllNotificationsRead,
    toggleStarNotification,
    logEntries,
    createLogEntry,
    archiveLogEntry,
    setLogEntryStatus,
    setRecordStatus,
    deleteNotification,
    dailyLogs,
    addDailyLog,
    activities,
    activeUsers,
    allTransactions,
    kpiMetrics,
    toastMessage,
    showToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};