import { SkeletonBlock } from "@/components/ui/Skeleton";

export default function TdeeLoading() {
  return (
    <main className="space-y-4 py-4 md:py-6" aria-label="TDEEを読み込み中" aria-busy="true">
      <SkeletonBlock className="h-10 w-full" />
      <SkeletonBlock className="h-56 md:h-40" />
      <SkeletonBlock className="h-72 md:h-80" />
    </main>
  );
}
