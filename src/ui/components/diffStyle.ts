import type { RowState } from '../../core/ops/pair';

/** ألوان حالات المقارنة، واحدة في جدول المقارنة وفي محرر القنوات. */
export const DOT: Record<RowState, string> = { new: 'bg-good', gone: 'bg-bad', moved: 'bg-warn', changed: 'bg-info', same: '' };
export const ROW_TINT: Record<RowState, string> = { new: 'bg-good-soft/60', gone: 'bg-bad-soft/60', moved: 'bg-warn-soft/60', changed: 'bg-info-soft/60', same: '' };
export const BAR: Record<RowState, string> = { new: 'border-s-good', gone: 'border-s-bad', moved: 'border-s-warn', changed: 'border-s-info', same: 'border-s-transparent' };
export const CHANNEL_STATE: Record<RowState, string> = { new: 'جديدة', gone: 'ناقصة من الجديد', moved: 'تغيّر ترددها', changed: 'اسمها مختلف', same: 'متطابقة' };
