import { fetchPast } from "@/lib/queries/backtest";
import { fetchWeekHistory } from "@/lib/queries/weeklyForecasts";
import { PageShell } from "@/components/ui/PageShell";
import { Accuracy } from "./Accuracy";

export default async function ForecastAccuracyPage({ searchParams }: {
  searchParams: Promise<{ forecast?: string | string[] }>;
}) {
  const [weekly, past, { forecast }] = await Promise.all([fetchWeekHistory(), fetchPast(), searchParams]);
  const target = Array.isArray(forecast) ? "" : forecast;
  return <PageShell><Accuracy key={target ?? "home"} target={target} weekly={weekly} past={past} /></PageShell>;
}
