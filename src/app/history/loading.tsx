import { SkeletonBlock } from "@/components/ui/Skeleton";

export default function HistoryLoading() {
  return (
    <main className="space-y-4 py-4 md:py-6" aria-busy="true" aria-label="シーズンを読み込み中">
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-8 w-32" />
        <SkeletonBlock className="h-11 w-40" />
      </div>
      <SkeletonBlock className="h-24 md:h-12" />
      <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
        <SkeletonBlock className="h-12" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_36%]">
          <SkeletonBlock className="h-60 lg:h-80" />
          <SkeletonBlock className="h-48 lg:h-64" />
        </div>
      </div>
      <SkeletonBlock className="h-14" />
      <SkeletonBlock className="h-20" />
    </main>
  );
}
