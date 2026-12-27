import { useEffect, useState } from 'react';
import { Download, FolderDown, Gauge, HardDriveDownload, ListVideo, Palette, RadioReceiver, Settings2 } from 'lucide-react';
import { useApp } from '../store/app';
import { useFiles } from '../store/files';
import { useStudio } from '../store/studio';
import { useFolder } from '../store/folder';
import { FolderButton, FolderPrompt, FolderSettings } from './components/Folder';
import { LookSettings } from './components/LookSettings';
import { Mishkat, UpdateBar } from './components/Mishkat';
import { cx } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Devices } from './pages/Devices';
import { Files } from './pages/Files';
import { ExportGate } from './pages/ExportGate';
import { Profiles } from './pages/Profiles';
import { Studio } from './pages/Studio';
import { Updates } from './pages/Updates';

const PAGES = {
  dashboard: { label: 'المتابعة', icon: Gauge, view: Dashboard },
  devices: { label: 'الأجهزة والشاشات', icon: RadioReceiver, view: Devices },
  updates: { label: 'تحديثات السوفت', icon: HardDriveDownload, view: Updates },
  files: { label: 'ملفات القنوات', icon: FolderDown, view: Files },
  studio: { label: 'محرر القنوات', icon: ListVideo, view: Studio },
  export: { label: 'التصدير', icon: Download, view: ExportGate },
  profiles: { label: 'ملفات التعريف', icon: Settings2, view: Profiles },
} as const;
export type PageId = keyof typeof PAGES;
const fromHash = (): PageId => { const h = location.hash.replace(/^#\/?/, ''); return h in PAGES ? (h as PageId) : 'dashboard'; };

export function App() {
  const [page, setPage] = useState<PageId>(fromHash);
  const fetchUpdates = useApp((s) => s.fetchUpdates);
  const restore = useStudio((s) => s.restore);
  const loadFiles = useFiles((s) => s.load);
  const loadFolder = useFolder((s) => s.load);
  const refreshFolder = useFolder((s) => s.refresh);
  useEffect(() => {
    const back = () => void refreshFolder();
    void loadFolder();
    addEventListener('focus', back);
    return () => removeEventListener('focus', back);
  }, [loadFolder, refreshFolder]);
  useEffect(() => {
    const on = () => { setPage(fromHash()); scrollTo(0, 0); };
    addEventListener('hashchange', on);
    void fetchUpdates();
    void restore();
    void loadFiles();
    return () => removeEventListener('hashchange', on);
  }, [fetchUpdates, restore, loadFiles]);
  const [look, setLook] = useState(false);
  const [folder, setFolder] = useState(false);
  const View = PAGES[page].view;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 z-30 bg-petrol text-white lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
        <div className="flex items-center gap-2.5 px-4 pt-3 lg:py-5">
          <img src="./favicon.svg" alt="" className="size-8 rounded-md ring-1 ring-white/25" />
          <span className="text-lg font-semibold">مركز الريسيفر</span>
          <FolderButton compact onClick={() => setFolder(true)} className="ms-auto inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md px-2 font-medium text-white/85 hover:bg-white/12 hover:text-white focus-visible:outline-white lg:hidden" />
          <button type="button" onClick={() => setLook(true)} className="not-[button+*]:ms-auto inline-flex min-h-10 items-center gap-2 rounded-md px-3 font-medium text-white/85 hover:bg-white/12 hover:text-white focus-visible:outline-white lg:hidden"><Palette className="size-[1.125rem]" aria-hidden />المظهر</button>
        </div>
        <nav aria-label="الأقسام" className="flex gap-1 overflow-x-auto px-2 py-2 lg:flex-col lg:px-3">
          {(Object.keys(PAGES) as PageId[]).map((id) => {
            const { label, icon: Icon } = PAGES[id];
            return (
              <a key={id} ref={page === id ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'center' }) : undefined} href={`#${id}`} aria-current={page === id ? 'page' : undefined}
                className={cx('flex min-h-10 shrink-0 items-center gap-2.5 rounded-md px-3 font-medium focus-visible:outline-white', page === id ? 'bg-white text-petrol' : 'text-white/85 hover:bg-white/12 hover:text-white')}>
                <Icon className="size-[18px]" aria-hidden />{label}
              </a>
            );
          })}
        </nav>
        <FolderButton onClick={() => setFolder(true)} className="mx-3 mt-auto flex min-h-10 min-w-0 shrink-0 items-center gap-2.5 rounded-md px-3 text-start font-medium text-white/85 hover:bg-white/12 hover:text-white focus-visible:outline-white max-lg:hidden" />
        <button type="button" onClick={() => setLook(true)} className="mx-3 flex min-h-10 shrink-0 items-center gap-2.5 rounded-md px-3 font-medium text-white/85 hover:bg-white/12 hover:text-white focus-visible:outline-white max-lg:hidden"><Palette className="size-[1.125rem]" aria-hidden />المظهر والخط</button>
        <Mishkat className="mx-3 mt-2 mb-4 shrink-0 border-t border-white/20 px-1 pt-3 text-white hover:bg-white/12 focus-visible:outline-white max-lg:hidden" />
      </aside>
      <main className="mx-auto w-full max-w-[1500px] min-w-0 p-4 lg:p-6">
        <View />
        <footer className="mt-8 border-t pt-4 lg:hidden"><Mishkat className="w-fit" /></footer>
      </main>
      <UpdateBar />
      <FolderPrompt />
      {folder && <FolderSettings onClose={() => setFolder(false)} />}
      {look && <LookSettings onClose={() => setLook(false)} />}
    </div>
  );
}
