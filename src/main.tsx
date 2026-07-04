import React, { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient, Session } from '@supabase/supabase-js';
import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInAnonymously,
  signInWithRedirect,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart3,
  Download,
  FileJson,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import './styles.css';

type RecordItem = {
  id: string;
  title: string;
  mainCategory: string;
  project: string;
  workstream: string;
  recordType: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

type ProjectNode = {
  name: string;
  workstreams: string[];
};

type CategoryNode = {
  name: string;
  projects: ProjectNode[];
};

type AppConfig = {
  categories: CategoryNode[];
  recordTypes: string[];
};

type FilterState = {
  mainCategory: string;
  project: string;
  workstream: string;
};

type ViewMode = 'all' | 'week' | 'month';

type ImportPayload = {
  appName?: string;
  exportedAt?: string;
  records?: RecordItem[];
  config?: AppConfig;
};

const RECORDS_KEY = 'personal-records-mvp-v2-records';
const CONFIG_KEY = 'personal-records-mvp-v2-config';
const LEGACY_RECORDS_KEY = 'personal-records-mvp-v1';
const WORKSPACE_KEY = 'personal-records-mvp-v2-workspace';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};
const hasFirebaseConfig = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId,
);
const firebaseApp = hasFirebaseConfig ? initializeApp(firebaseConfig) : null;
const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;
const firestore = firebaseApp ? getFirestore(firebaseApp) : null;
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase =
  !hasFirebaseConfig && supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;
const cloudMode = hasFirebaseConfig ? 'firebase' : supabase ? 'supabase' : 'local';

const defaultConfig: AppConfig = {
  categories: [
    {
      name: '회사 업무',
      projects: [
        {
          name: '메디퍼피',
          workstreams: ['서포터즈 운영', '메타광고 기획', '신제품 출시 리뷰작업', '리뷰작업 기획', '업무 회고'],
        },
      ],
    },
    { name: '개인 프로젝트', projects: [] },
    { name: '목표', projects: [] },
    { name: '메모', projects: [] },
    { name: '성과 관리', projects: [] },
  ],
  recordTypes: ['할 일', '목표', '계획', '회고', '성과정리', '배운점', '아이디어', '메모'],
};

const cloneConfig = (config: AppConfig): AppConfig => JSON.parse(JSON.stringify(config)) as AppConfig;

const unique = (values: string[]) => Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));

const todayIso = () => new Date().toISOString();

const emptyForm = (config: AppConfig, preset?: Partial<RecordItem>): RecordItem => {
  const now = todayIso();
  const firstCategory = config.categories[0];
  const firstProject = firstCategory?.projects[0];
  return {
    id: crypto.randomUUID(),
    title: '',
    mainCategory: preset?.mainCategory || firstCategory?.name || '메모',
    project: preset?.project || firstProject?.name || '',
    workstream: preset?.workstream || firstProject?.workstreams[0] || '',
    recordType: preset?.recordType || config.recordTypes[0] || '메모',
    content: '',
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...preset,
  };
};

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

const periodLabel = (date: Date, mode: ViewMode) => {
  if (mode === 'week') {
    const start = startOfWeek(date);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return `${start.getMonth() + 1}/${start.getDate()} - ${end.getMonth() + 1}/${end.getDate()}`;
  }
  if (mode === 'month') return `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
  return '전체 기록';
};

const startOfWeek = (date: Date) => {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
};

const isInCurrentPeriod = (iso: string, mode: ViewMode) => {
  if (mode === 'all') return true;
  const target = new Date(iso);
  const now = new Date();
  if (mode === 'month') {
    return target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth();
  }
  const start = startOfWeek(now);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return target >= start && target < end;
};

const parseTags = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

const normalizeConfig = (config?: Partial<AppConfig>): AppConfig => {
  const fallback = cloneConfig(defaultConfig);
  if (!config?.categories?.length) return fallback;

  const categories = config.categories
    .map((category) => ({
      name: String(category.name || '').trim(),
      projects: (category.projects || [])
        .map((project) => ({
          name: String(project.name || '').trim(),
          workstreams: unique(project.workstreams || []),
        }))
        .filter((project) => project.name),
    }))
    .filter((category) => category.name);

  return {
    categories: categories.length ? categories : fallback.categories,
    recordTypes: unique(config.recordTypes || fallback.recordTypes),
  };
};

const normalizeRecord = (record: Partial<RecordItem>, config: AppConfig): RecordItem | null => {
  if (!record.title || !record.content) return null;
  const now = todayIso();
  const base = emptyForm(config);
  return {
    ...base,
    id: record.id || crypto.randomUUID(),
    title: String(record.title),
    mainCategory: String(record.mainCategory || base.mainCategory),
    project: String(record.project || ''),
    workstream: String(record.workstream || ''),
    recordType: String(record.recordType || base.recordType),
    content: String(record.content),
    tags: Array.isArray(record.tags) ? record.tags.map(String) : [],
    createdAt: record.createdAt || now,
    updatedAt: record.updatedAt || now,
  };
};

type CloudRecord = {
  id: string;
  title: string;
  main_category: string;
  project: string;
  workstream: string;
  record_type: string;
  content: string;
  tags: string[] | null;
  created_at: string;
  updated_at: string;
};

type CloudConfig = {
  config: AppConfig | null;
};

const fromCloudRecord = (record: CloudRecord): RecordItem => ({
  id: record.id,
  title: record.title,
  mainCategory: record.main_category,
  project: record.project || '',
  workstream: record.workstream || '',
  recordType: record.record_type,
  content: record.content,
  tags: record.tags || [],
  createdAt: record.created_at,
  updatedAt: record.updated_at,
});

const toCloudRecord = (record: RecordItem, userId: string) => ({
  id: record.id,
  user_id: userId,
  title: record.title,
  main_category: record.mainCategory,
  project: record.project,
  workstream: record.workstream,
  record_type: record.recordType,
  content: record.content,
  tags: record.tags,
  created_at: record.createdAt,
  updated_at: record.updatedAt,
});

function App() {
  const [config, setConfig] = useState<AppConfig>(() => cloneConfig(defaultConfig));
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [form, setForm] = useState<RecordItem>(() => emptyForm(defaultConfig));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [filter, setFilter] = useState<FilterState>({ mainCategory: '전체', project: '', workstream: '' });
  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [isManagingStructure, setIsManagingStructure] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [email, setEmail] = useState('');
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [workspaceId, setWorkspaceId] = useState(() => localStorage.getItem(WORKSPACE_KEY) || '');
  const [authMessage, setAuthMessage] = useState('');
  const [syncStatus, setSyncStatus] = useState(
    cloudMode === 'local' ? '로컬 저장 모드' : '로그인하면 동기화됩니다',
  );
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const savedConfig = localStorage.getItem(CONFIG_KEY);
    const nextConfig = normalizeConfig(savedConfig ? (JSON.parse(savedConfig) as AppConfig) : defaultConfig);
    setConfig(nextConfig);
    setForm(emptyForm(nextConfig));

    const savedRecords = localStorage.getItem(RECORDS_KEY) || localStorage.getItem(LEGACY_RECORDS_KEY);
    if (!savedRecords) return;
    try {
      const parsed = JSON.parse(savedRecords) as RecordItem[];
      setRecords(parsed.map((item) => normalizeRecord(item, nextConfig)).filter(Boolean) as RecordItem[]);
    } catch {
      setRecords([]);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  }, [records]);

  useEffect(() => {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (workspaceId) localStorage.setItem(WORKSPACE_KEY, workspaceId);
    else localStorage.removeItem(WORKSPACE_KEY);
  }, [workspaceId]);

  useEffect(() => {
    if (!firebaseAuth) return;

    setPersistence(firebaseAuth, browserLocalPersistence)
      .then(() => getRedirectResult(firebaseAuth))
      .then((result) => {
        if (result?.user) {
          setFirebaseUser(result.user);
          setAuthMessage('');
          setSyncStatus('Google 계정으로 로그인됨');
        }
      })
      .catch((error) => {
        const code =
          typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
        setAuthMessage(`Google 로그인 실패: ${code}`);
      });
    return onAuthStateChanged(firebaseAuth, (user) => {
      setFirebaseUser(user);
      setCloudLoaded(false);
      if (user) setSyncStatus('Google 계정으로 로그인됨');
    });
  }, []);

  useEffect(() => {
    if (!firestore || !firebaseUser || !workspaceId || cloudLoaded) return;

    const loadFirebaseData = async () => {
      setSyncStatus('클라우드 기록을 불러오는 중');
      try {
        const configRef = doc(firestore, 'workspaces', workspaceId, 'meta', 'app');
        const recordsRef = collection(firestore, 'workspaces', workspaceId, 'records');
        const [configSnap, recordsSnap] = await Promise.all([getDoc(configRef), getDocs(recordsRef)]);
        const cloudConfig = configSnap.exists() ? (configSnap.data().config as AppConfig) : config;
        const nextConfig = normalizeConfig(cloudConfig);
        const nextRecords = recordsSnap.docs
          .map((item) => normalizeRecord(item.data() as Partial<RecordItem>, nextConfig))
          .filter(Boolean) as RecordItem[];

        setConfig(nextConfig);
        if (nextRecords.length) {
          setRecords(nextRecords.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        }
        setForm((current) => ({ ...emptyForm(nextConfig), ...current }));
        setCloudLoaded(true);
        setSyncStatus('동기화 코드로 연결됨');
      } catch {
        setSyncStatus('Firebase 연결을 확인해주세요');
      }
    };

    loadFirebaseData();
  }, [cloudLoaded, config, firebaseUser, workspaceId]);

  useEffect(() => {
    if (!firestore || !firebaseUser || !workspaceId || !cloudLoaded) return;

    const saveFirebaseData = async () => {
      setSyncStatus('저장 중');
      try {
        const recordsRef = collection(firestore, 'workspaces', workspaceId, 'records');
        const existing = await getDocs(recordsRef);
        const ids = new Set(records.map((record) => record.id));
        const batch = writeBatch(firestore);

        records.forEach((record) => {
          batch.set(doc(firestore, 'workspaces', workspaceId, 'records', record.id), record);
        });
        existing.docs.forEach((item) => {
          if (!ids.has(item.id)) batch.delete(item.ref);
        });
        await batch.commit();
        await setDoc(doc(firestore, 'workspaces', workspaceId, 'meta', 'app'), {
          config,
          updatedAt: todayIso(),
        });
        setSyncStatus('클라우드에 저장됨');
      } catch {
        setSyncStatus('저장 실패: Firebase 설정을 확인해주세요');
      }
    };

    const timeoutId = window.setTimeout(saveFirebaseData, 500);
    return () => window.clearTimeout(timeoutId);
  }, [cloudLoaded, config, firebaseUser, records, workspaceId]);

  useEffect(() => {
    if (!supabase || cloudMode !== 'supabase') return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setCloudLoaded(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || cloudMode !== 'supabase' || !session?.user || cloudLoaded) return;

    const loadCloudData = async () => {
      setSyncStatus('클라우드 기록을 불러오는 중');
      const [{ data: cloudRecords, error: recordsError }, { data: cloudConfig, error: configError }] =
        await Promise.all([
          supabase
            .from('records')
            .select('id,title,main_category,project,workstream,record_type,content,tags,created_at,updated_at')
            .order('created_at', { ascending: false }),
          supabase.from('app_configs').select('config').maybeSingle<CloudConfig>(),
        ]);

      if (recordsError || configError) {
        setSyncStatus('클라우드 연결을 확인해주세요');
        return;
      }

      const nextConfig = normalizeConfig(cloudConfig?.config || config);
      const nextRecords = (cloudRecords || []).map((record) => fromCloudRecord(record as CloudRecord));
      setConfig(nextConfig);
      setRecords(nextRecords);
      setForm((current) => ({ ...emptyForm(nextConfig), ...current }));
      setCloudLoaded(true);
      setSyncStatus('클라우드 동기화 중');
    };

    loadCloudData();
  }, [cloudLoaded, config, session]);

  useEffect(() => {
    if (!supabase || cloudMode !== 'supabase' || !session?.user || !cloudLoaded) return;

    const saveCloudData = async () => {
      setSyncStatus('저장 중');
      const userId = session.user.id;
      const ids = records.map((record) => record.id);
      const { error: recordsError } = records.length
        ? await supabase
            .from('records')
            .upsert(records.map((record) => toCloudRecord(record, userId)), { onConflict: 'id' })
        : await supabase.from('records').delete().eq('user_id', userId);

      const { error: pruneError } = ids.length
        ? await supabase.from('records').delete().eq('user_id', userId).not('id', 'in', `(${ids.join(',')})`)
        : { error: null };

      const { error: configError } = await supabase
        .from('app_configs')
        .upsert({ user_id: userId, config, updated_at: todayIso() }, { onConflict: 'user_id' });

      if (recordsError || pruneError || configError) setSyncStatus('저장 실패: 연결을 확인해주세요');
      else setSyncStatus('클라우드에 저장됨');
    };

    const timeoutId = window.setTimeout(saveCloudData, 500);
    return () => window.clearTimeout(timeoutId);
  }, [cloudLoaded, config, records, session]);

  const categoryNames = useMemo(() => config.categories.map((category) => category.name), [config]);

  const projectOptions = useMemo(
    () =>
      unique([
        ...config.categories.flatMap((category) => category.projects.map((project) => project.name)),
        ...records.map((record) => record.project),
      ]),
    [config, records],
  );

  const workstreamOptions = useMemo(
    () =>
      unique([
        ...config.categories.flatMap((category) => category.projects.flatMap((project) => project.workstreams)),
        ...records.map((record) => record.workstream),
      ]),
    [config, records],
  );

  const filteredRecords = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return records
      .filter((record) => {
        const matchesMain = filter.mainCategory === '전체' || record.mainCategory === filter.mainCategory;
        const matchesProject = !filter.project || record.project === filter.project;
        const matchesWorkstream = !filter.workstream || record.workstream === filter.workstream;
        const matchesPeriod = isInCurrentPeriod(record.createdAt, viewMode);
        const searchable = [
          record.title,
          record.mainCategory,
          record.project,
          record.workstream,
          record.recordType,
          record.content,
          record.tags.join(' '),
        ]
          .join(' ')
          .toLowerCase();
        return matchesMain && matchesProject && matchesWorkstream && matchesPeriod && (!query || searchable.includes(query));
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [filter, records, searchText, viewMode]);

  const groupedRecords = useMemo(() => {
    const groups = new Map<string, RecordItem[]>();
    filteredRecords.forEach((record) => {
      const label = periodLabel(new Date(record.createdAt), viewMode);
      groups.set(label, [...(groups.get(label) || []), record]);
    });
    return Array.from(groups.entries());
  }, [filteredRecords, viewMode]);

  const stats = useMemo(() => {
    const weekRecords = records.filter((record) => isInCurrentPeriod(record.createdAt, 'week'));
    const monthRecords = records.filter((record) => isInCurrentPeriod(record.createdAt, 'month'));
    return {
      week: weekRecords.length,
      month: monthRecords.length,
      wins: monthRecords.filter((record) => record.recordType === '성과정리').length,
      retros: monthRecords.filter((record) => record.recordType === '회고').length,
    };
  }, [records]);

  const selectedRecord = selectedId ? records.find((record) => record.id === selectedId) : null;

  const startNewRecord = (preset?: Partial<RecordItem>) => {
    const nextMainCategory = filter.mainCategory !== '전체' ? filter.mainCategory : preset?.mainCategory;
    const next = emptyForm(config, {
      ...preset,
      mainCategory: nextMainCategory || preset?.mainCategory,
      project: preset?.project ?? filter.project,
      workstream: preset?.workstream ?? filter.workstream,
    });
    setSelectedId(null);
    setForm(next);
  };

  const selectRecord = (record: RecordItem) => {
    setSelectedId(record.id);
    setForm(record);
  };

  const saveRecord = () => {
    const title = form.title.trim();
    const content = form.content.trim();
    if (!title || !content) {
      alert('제목과 본문을 입력해주세요.');
      return;
    }

    const now = todayIso();
    const recordToSave: RecordItem = {
      ...form,
      title,
      content,
      mainCategory: form.mainCategory.trim() || '메모',
      project: form.project.trim(),
      workstream: form.workstream.trim(),
      recordType: form.recordType.trim() || '메모',
      updatedAt: now,
    };

    setRecords((current) => {
      const exists = current.some((record) => record.id === recordToSave.id);
      if (exists) return current.map((record) => (record.id === recordToSave.id ? recordToSave : record));
      return [recordToSave, ...current];
    });
    syncStructureFromRecord(recordToSave);
    setSelectedId(recordToSave.id);
  };

  const deleteRecord = async () => {
    if (!selectedId) return;
    if (!confirm('이 기록을 삭제할까요?')) return;
    if (firestore && firebaseUser && workspaceId) {
      await deleteDoc(doc(firestore, 'workspaces', workspaceId, 'records', selectedId));
    }
    if (supabase && session?.user) {
      await supabase.from('records').delete().eq('id', selectedId);
    }
    setRecords((current) => current.filter((record) => record.id !== selectedId));
    startNewRecord();
  };

  const syncStructureFromRecord = (record: RecordItem) => {
    setConfig((current) => {
      const next = cloneConfig(current);
      let category = next.categories.find((item) => item.name === record.mainCategory);
      if (!category) {
        category = { name: record.mainCategory, projects: [] };
        next.categories.push(category);
      }
      if (record.project) {
        let project = category.projects.find((item) => item.name === record.project);
        if (!project) {
          project = { name: record.project, workstreams: [] };
          category.projects.push(project);
        }
        if (record.workstream && !project.workstreams.includes(record.workstream)) {
          project.workstreams.push(record.workstream);
        }
      }
      if (!next.recordTypes.includes(record.recordType)) next.recordTypes.push(record.recordType);
      return next;
    });
  };

  const renameCategory = (oldName: string) => {
    const nextName = prompt('대분류 이름을 바꿀게요.', oldName)?.trim();
    if (!nextName || nextName === oldName) return;
    setConfig((current) => ({
      ...current,
      categories: current.categories.map((category) =>
        category.name === oldName ? { ...category, name: nextName } : category,
      ),
    }));
    setRecords((current) =>
      current.map((record) => (record.mainCategory === oldName ? { ...record, mainCategory: nextName } : record)),
    );
    setFilter((current) => ({
      ...current,
      mainCategory: current.mainCategory === oldName ? nextName : current.mainCategory,
    }));
  };

  const addCategory = () => {
    const name = prompt('새 대분류 이름')?.trim();
    if (!name) return;
    setConfig((current) =>
      current.categories.some((category) => category.name === name)
        ? current
        : { ...current, categories: [...current.categories, { name, projects: [] }] },
    );
  };

  const addProject = (categoryName: string) => {
    const name = prompt(`${categoryName} 안에 추가할 프로젝트 이름`)?.trim();
    if (!name) return;
    setConfig((current) => ({
      ...current,
      categories: current.categories.map((category) =>
        category.name === categoryName && !category.projects.some((project) => project.name === name)
          ? { ...category, projects: [...category.projects, { name, workstreams: [] }] }
          : category,
      ),
    }));
  };

  const renameProject = (categoryName: string, oldName: string) => {
    const nextName = prompt('프로젝트 이름을 바꿀게요.', oldName)?.trim();
    if (!nextName || nextName === oldName) return;
    setConfig((current) => ({
      ...current,
      categories: current.categories.map((category) =>
        category.name === categoryName
          ? {
              ...category,
              projects: category.projects.map((project) =>
                project.name === oldName ? { ...project, name: nextName } : project,
              ),
            }
          : category,
      ),
    }));
    setRecords((current) =>
      current.map((record) =>
        record.mainCategory === categoryName && record.project === oldName ? { ...record, project: nextName } : record,
      ),
    );
  };

  const addWorkstream = (categoryName: string, projectName: string) => {
    const name = prompt(`${projectName} 안에 추가할 업무 구분`)?.trim();
    if (!name) return;
    setConfig((current) => ({
      ...current,
      categories: current.categories.map((category) =>
        category.name === categoryName
          ? {
              ...category,
              projects: category.projects.map((project) =>
                project.name === projectName && !project.workstreams.includes(name)
                  ? { ...project, workstreams: [...project.workstreams, name] }
                  : project,
              ),
            }
          : category,
      ),
    }));
  };

  const renameWorkstream = (categoryName: string, projectName: string, oldName: string) => {
    const nextName = prompt('업무 구분 이름을 바꿀게요.', oldName)?.trim();
    if (!nextName || nextName === oldName) return;
    setConfig((current) => ({
      ...current,
      categories: current.categories.map((category) =>
        category.name === categoryName
          ? {
              ...category,
              projects: category.projects.map((project) =>
                project.name === projectName
                  ? { ...project, workstreams: project.workstreams.map((item) => (item === oldName ? nextName : item)) }
                  : project,
              ),
            }
          : category,
      ),
    }));
    setRecords((current) =>
      current.map((record) =>
        record.mainCategory === categoryName && record.project === projectName && record.workstream === oldName
          ? { ...record, workstream: nextName }
          : record,
      ),
    );
  };

  const insertTemplate = (kind: 'work' | 'retro' | 'win') => {
    const templates = {
      work: '한 일:\n결정한 것:\n막힌 점:\n다음 행동:\n',
      retro: '잘한 점:\n아쉬운 점:\n배운 점:\n다음에는:\n',
      win: '상황:\n내가 한 일:\n결과:\n수치/근거:\n포트폴리오에 쓸 문장:\n',
    };
    setField('content', `${form.content}${form.content ? '\n' : ''}${templates[kind]}`);
  };

  const exportJson = () => {
    const payload = {
      appName: 'personal-records-mvp',
      schemaVersion: 2,
      exportedAt: todayIso(),
      config,
      records,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `personal-records-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ImportPayload | RecordItem[];
      const nextConfig = normalizeConfig(Array.isArray(parsed) ? config : parsed.config || config);
      const incoming = Array.isArray(parsed) ? parsed : parsed.records || [];
      const normalized = incoming.map((item) => normalizeRecord(item, nextConfig)).filter(Boolean) as RecordItem[];
      if (!normalized.length) {
        alert('가져올 수 있는 기록이 없습니다.');
        return;
      }
      const shouldReplace = confirm(
        `${normalized.length}개의 기록을 불러옵니다.\n확인: 기존 기록을 모두 바꾸기\n취소: 기존 기록에 추가하기`,
      );
      setConfig(nextConfig);
      if (shouldReplace) setRecords(normalized);
      else {
        setRecords((current) => {
          const merged = new Map(current.map((record) => [record.id, record]));
          normalized.forEach((record) => merged.set(record.id, record));
          return Array.from(merged.values());
        });
      }
    } catch {
      alert('JSON 파일을 읽지 못했습니다. 파일 구조를 확인해주세요.');
    } finally {
      event.target.value = '';
    }
  };

  const setField = <K extends keyof RecordItem>(key: K, value: RecordItem[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const isSignedIn = Boolean(firebaseUser || session);

  const requestLoginLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) {
      setAuthMessage('Supabase 설정을 먼저 넣어주세요.');
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;

    const { error } = await supabase.auth.signInWithOtp({
      email: trimmedEmail,
      options: {
        emailRedirectTo: window.location.origin,
      },
    });
    setAuthMessage(error ? '로그인 링크 발송에 실패했어요.' : '메일함에서 로그인 링크를 눌러주세요.');
  };

  const signInWithGoogle = async () => {
    if (!firebaseAuth) {
      setAuthMessage('Firebase 설정을 먼저 넣어주세요.');
      return;
    }
    try {
      const provider = new GoogleAuthProvider();
      await signInWithRedirect(firebaseAuth, provider);
      setAuthMessage('');
    } catch (error) {
      const code =
        typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
      setAuthMessage(`Google 로그인 실패: ${code}`);
    }
  };

  const prepareAnonymousSync = async () => {
    if (!firebaseAuth) {
      setAuthMessage('Firebase 설정을 먼저 넣어주세요.');
      return;
    }
    try {
      await signInAnonymously(firebaseAuth);
      setAuthMessage('동기화 준비 완료. 새 코드를 만들거나 기존 코드를 입력하세요.');
    } catch (error) {
      const code =
        typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
      setAuthMessage(`동기화 준비 실패: ${code}`);
    }
  };

  const createWorkspace = async () => {
    if (!firebaseUser) await prepareAnonymousSync();
    const nextWorkspaceId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    setWorkspaceId(nextWorkspaceId);
    setWorkspaceInput(nextWorkspaceId);
    setCloudLoaded(false);
    setSyncStatus('동기화 코드를 만들었습니다');
  };

  const joinWorkspace = async () => {
    const nextWorkspaceId = workspaceInput.trim();
    if (!nextWorkspaceId) return;
    if (!firebaseUser) await prepareAnonymousSync();
    setWorkspaceId(nextWorkspaceId);
    setCloudLoaded(false);
    setSyncStatus('동기화 코드에 연결 중');
  };

  const signOut = async () => {
    if (firebaseAuth) {
      await firebaseSignOut(firebaseAuth);
      setFirebaseUser(null);
    }
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setCloudLoaded(false);
    setSyncStatus('로그인하면 동기화됩니다');
  };

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <FileJson size={24} />
          <div>
            <strong>나의 기록장</strong>
            <span>업무, 목표, 회고, 성과</span>
          </div>
        </div>

        <section className="sync-box">
          <div className="sync-state">
            {isSignedIn ? <Wifi size={16} /> : <WifiOff size={16} />}
            <span>{isSignedIn ? 'PC/폰 동기화' : '로컬 저장'}</span>
          </div>
          <p>{syncStatus}</p>
          {cloudMode === 'firebase' ? (
            workspaceId ? (
              <>
                <p>동기화 코드: {workspaceId}</p>
                <button onClick={() => setWorkspaceId('')}>코드 연결 해제</button>
              </>
            ) : (
              <>
                <button onClick={createWorkspace}>새 동기화 코드 만들기</button>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    joinWorkspace();
                  }}
                >
                  <input
                    value={workspaceInput}
                    onChange={(event) => setWorkspaceInput(event.target.value)}
                    placeholder="폰에서 같은 코드 입력"
                  />
                  <button type="submit">연결</button>
                </form>
                <button onClick={prepareAnonymousSync}>동기화 준비</button>
              </>
            )
          ) : supabase ? (
            session ? (
              <button onClick={signOut}>로그아웃</button>
            ) : (
              <form onSubmit={requestLoginLink}>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="이메일 로그인"
                />
                <button type="submit">링크 받기</button>
              </form>
            )
          ) : (
            <p>배포 설정 전에는 이 기기에만 저장됩니다.</p>
          )}
          {authMessage && <p>{authMessage}</p>}
        </section>

        <button className="new-record-button" onClick={() => startNewRecord()}>
          <Plus size={18} />
          새 기록
        </button>

        <div className="sidebar-tools">
          <button onClick={() => setIsManagingStructure((value) => !value)}>
            <Pencil size={15} />
            구조 편집
          </button>
          <button onClick={addCategory}>
            <FolderPlus size={15} />
            대분류 추가
          </button>
        </div>

        <nav className="tree">
          <button
            className={filter.mainCategory === '전체' ? 'active' : ''}
            onClick={() => setFilter({ mainCategory: '전체', project: '', workstream: '' })}
          >
            전체 기록
          </button>

          {config.categories.map((category) => (
            <div className="tree-group" key={category.name}>
              <div className="tree-line">
                <button
                  className={filter.mainCategory === category.name && !filter.project ? 'active' : ''}
                  onClick={() => setFilter({ mainCategory: category.name, project: '', workstream: '' })}
                >
                  {category.name}
                </button>
                {isManagingStructure && (
                  <button className="mini-action" title="대분류 이름 수정" onClick={() => renameCategory(category.name)}>
                    <Pencil size={13} />
                  </button>
                )}
              </div>

              <div className="tree-children">
                {category.projects.map((project) => (
                  <div key={project.name}>
                    <div className="tree-line">
                      <button
                        className={filter.project === project.name && !filter.workstream ? 'active' : ''}
                        onClick={() =>
                          setFilter({ mainCategory: category.name, project: project.name, workstream: '' })
                        }
                      >
                        <Folder size={14} />
                        {project.name}
                      </button>
                      {isManagingStructure && (
                        <button
                          className="mini-action"
                          title="프로젝트 이름 수정"
                          onClick={() => renameProject(category.name, project.name)}
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                    </div>
                    <div className="tree-children nested">
                      {project.workstreams.map((item) => (
                        <div className="tree-line" key={item}>
                          <button
                            className={filter.workstream === item ? 'active' : ''}
                            onClick={() =>
                              setFilter({
                                mainCategory: category.name,
                                project: project.name,
                                workstream: item,
                              })
                            }
                          >
                            {item}
                          </button>
                          {isManagingStructure && (
                            <button
                              className="mini-action"
                              title="업무 구분 이름 수정"
                              onClick={() => renameWorkstream(category.name, project.name, item)}
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                        </div>
                      ))}
                      {isManagingStructure && (
                        <button className="add-node" onClick={() => addWorkstream(category.name, project.name)}>
                          + 업무 구분
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {isManagingStructure && (
                  <button className="add-node" onClick={() => addProject(category.name)}>
                    + 프로젝트
                  </button>
                )}
              </div>
            </div>
          ))}
        </nav>

        <div className="json-actions">
          <button onClick={exportJson}>
            <Download size={16} />
            JSON 내보내기
          </button>
          <button onClick={() => fileInputRef.current?.click()}>
            <Upload size={16} />
            JSON 불러오기
          </button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" onChange={importJson} />
        </div>
      </aside>

      <section className="list-panel">
        <header className="list-header">
          <div>
            <span className="breadcrumb">
              {filter.mainCategory}
              {filter.project && ` / ${filter.project}`}
              {filter.workstream && ` / ${filter.workstream}`}
            </span>
            <h1>기록 모아보기</h1>
          </div>
          <span className="count">{filteredRecords.length}개</span>
        </header>

        <section className="insight-strip">
          <div>
            <Sparkles size={17} />
            <span>이번 주</span>
            <strong>{stats.week}</strong>
          </div>
          <div>
            <BarChart3 size={17} />
            <span>이번 달</span>
            <strong>{stats.month}</strong>
          </div>
          <div>
            <span>성과</span>
            <strong>{stats.wins}</strong>
          </div>
          <div>
            <span>회고</span>
            <strong>{stats.retros}</strong>
          </div>
        </section>

        <div className="list-controls">
          <label className="search-box">
            <Search size={18} />
            <input
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="제목, 본문, 태그, 프로젝트 검색"
            />
          </label>
          <div className="segmented">
            {[
              ['all', '전체'],
              ['week', '이번 주'],
              ['month', '이번 달'],
            ].map(([value, label]) => (
              <button
                key={value}
                className={viewMode === value ? 'active' : ''}
                onClick={() => setViewMode(value as ViewMode)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="record-list">
          {filteredRecords.length === 0 && (
            <button className="empty-state" onClick={() => startNewRecord()}>
              아직 기록이 없습니다. 오늘 한 일이나 생각을 가볍게 남겨보세요.
            </button>
          )}

          {groupedRecords.map(([group, items]) => (
            <section className="record-group" key={group}>
              {viewMode !== 'all' && <h3>{group}</h3>}
              {items.map((record) => (
                <button
                  className={`record-card ${selectedRecord?.id === record.id ? 'selected' : ''}`}
                  key={record.id}
                  onClick={() => selectRecord(record)}
                >
                  <div className="card-topline">
                    <strong>{record.title}</strong>
                    <span>{formatDate(record.createdAt)}</span>
                  </div>
                  <p>{record.content}</p>
                  <div className="meta-row">
                    <span>{record.mainCategory}</span>
                    {record.project && <span>{record.project}</span>}
                    {record.workstream && <span>{record.workstream}</span>}
                    <span className="type-pill">{record.recordType}</span>
                  </div>
                </button>
              ))}
            </section>
          ))}
        </div>
      </section>

      <section className="editor-panel">
        <header className="editor-header">
          <div>
            <span className="breadcrumb">{selectedId ? '기록 수정' : '빠른 작성'}</span>
            <h2>{selectedId ? '선택한 기록' : '새 기록'}</h2>
          </div>
          <button className="icon-button" title="새 기록" onClick={() => startNewRecord()}>
            <Plus size={19} />
          </button>
        </header>

        <div className="template-row">
          <button onClick={() => insertTemplate('work')}>업무 템플릿</button>
          <button onClick={() => insertTemplate('retro')}>회고 템플릿</button>
          <button onClick={() => insertTemplate('win')}>성과 템플릿</button>
        </div>

        <div className="form-grid">
          <label>
            제목
            <input
              value={form.title}
              onChange={(event) => setField('title', event.target.value)}
              placeholder="예: 메디퍼피 리뷰작업 회고"
            />
          </label>

          <label>
            대분류
            <input
              list="category-options"
              value={form.mainCategory}
              onChange={(event) => setField('mainCategory', event.target.value)}
              placeholder="예: 회사 업무"
            />
            <datalist id="category-options">
              {categoryNames.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          </label>

          <label>
            프로젝트
            <input
              list="project-options"
              value={form.project}
              onChange={(event) => setField('project', event.target.value)}
              placeholder="예: 메디퍼피"
            />
            <datalist id="project-options">
              {projectOptions.map((project) => (
                <option key={project} value={project} />
              ))}
            </datalist>
          </label>

          <label>
            업무 구분
            <input
              list="workstream-options"
              value={form.workstream}
              onChange={(event) => setField('workstream', event.target.value)}
              placeholder="예: 서포터즈 운영"
            />
            <datalist id="workstream-options">
              {workstreamOptions.map((workstream) => (
                <option key={workstream} value={workstream} />
              ))}
            </datalist>
          </label>

          <label>
            기록 유형
            <input
              list="record-type-options"
              value={form.recordType}
              onChange={(event) => setField('recordType', event.target.value)}
              placeholder="예: 성과정리"
            />
            <datalist id="record-type-options">
              {config.recordTypes.map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>
          </label>

          <label>
            태그
            <input
              value={form.tags.join(', ')}
              onChange={(event) => setField('tags', parseTags(event.target.value))}
              placeholder="쉼표로 구분: 광고, 회고, 성과"
            />
          </label>

          <label className="content-field">
            본문
            <textarea
              value={form.content}
              onChange={(event) => setField('content', event.target.value)}
              placeholder="오늘 한 일, 고민, 배운 점, 다음 행동, 성과로 쓸 만한 점을 편하게 적어두세요."
            />
          </label>
        </div>

        <footer className="editor-actions">
          <button className="save-button" onClick={saveRecord}>
            <Save size={18} />
            저장
          </button>
          <button className="delete-button" onClick={deleteRecord} disabled={!selectedId}>
            <Trash2 size={18} />
            삭제
          </button>
        </footer>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
