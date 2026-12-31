import { SkeletonBlock } from "@/components/ui/Skeleton";
import { PageShell } from "@/components/ui/PageShell";

export default function MacroLoading() {
  return (
    <PageShell titleSlot={
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 md:mb-5">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">栄養分析</h1>
        <SkeletonBlock className="h-11 w-48" />
      </div>
    }>
      <div aria-busy="true" aria-label="栄養を読み込み中" role="status" className="space-y-3 md:space-y-4">
        <SkeletonBlock className="h-68 md:h-48" />
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(288px,1fr)] md:gap-4">
          <SkeletonBlock className="h-64 md:h-80" />
          <SkeletonBlock className="h-12 md:h-80" />
        </div>
        <SkeletonBlock className="h-12 md:h-14" />
      </div>
    </PageShell>
  );
}
