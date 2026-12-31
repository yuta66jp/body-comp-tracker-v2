import { BarChart2 } from "lucide-react";
import { ForecastAccuracyRefreshButton } from "@/components/charts/ForecastAccuracyRefreshButton";
import { PageShell } from "@/components/ui/PageShell";
import { fetchPast } from "@/lib/queries/backtest";
import { PastResults } from "./PastResults";

export default async function ForecastAccuracyPage() {
  const past = await fetchPast();
  return <PageShell titleSlot={<div className="mb-5 flex items-center gap-2">
    <BarChart2 size={20} className="text-blue-600" />
    <h1 className="text-xl font-bold">予測精度評価</h1>
    <ForecastAccuracyRefreshButton />
  </div>}>
    <PastResults data={past} />
  </PageShell>;
}
