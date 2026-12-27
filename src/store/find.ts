import { create } from 'zustand';

/** نص البحث مشترك بين المتابعة والسوفت وملفات القنوات: تكتبه مرة وتنتقل به. */
export const useFind = create<{ q: string; setQ(q: string): void }>((set) => ({ q: '', setQ: (q) => set({ q }) }));
