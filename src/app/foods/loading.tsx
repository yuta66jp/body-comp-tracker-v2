import { SkeletonBlock } from "@/components/ui/Skeleton";

export default function FoodsLoading() {
  return (
    <main className="py-4 md:py-6">
      <div className="mx-auto max-w-screen-xl px-4 flex flex-col gap-6">
        {/* Page title */}
        <SkeletonBlock className="h-8 w-48" />
        <SkeletonBlock className="h-10" />
        <SkeletonBlock className="h-72" />
      </div>
    </main>
  );
}
