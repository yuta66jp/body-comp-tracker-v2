import { fetchPast } from "@/lib/queries/backtest";
import { fetchWeekHistory } from "@/lib/queries/weeklyForecasts";
import { PageShell } from "@/components/ui/PageShell";
import { Accuracy } from "./Accuracy";

export default async function ForecastAccuracyPage() {
  const [weekly, past] = await Promise.all([fetchWeekHistory(), fetchPast()]);
  return <PageShell><Accuracy weekly={weekly} past={past} /></PageShell>;
}
