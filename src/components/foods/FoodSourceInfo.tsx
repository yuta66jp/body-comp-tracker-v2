import type { FoodSource } from "@/lib/foodNutrition";

const kinds = {
  unset: "未設定", mext: "文科省", manufacturer: "メーカー公式", package: "商品パッケージ",
  calculated: "自作・計算値", estimate: "推定値",
};
const control = "mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-600 dark:bg-slate-800";

export function validSourceUrl(value: string) {
  try {
    const url = new URL(value);
    return /^https?:\/\//i.test(value) && (url.protocol === "https:" || url.protocol === "http:");
  } catch {
    return false;
  }
}

interface FieldsProps {
  source: FoodSource | null;
  change: (value: FoodSource | null) => void;
  invalid: string;
}

export function FoodSourceFields({ source, change, invalid }: FieldsProps) {
  const kind = source?.kind ?? "unset";
  function input(key: "name" | "edition" | "foodNumber" | "url" | "checkedAt" | "note", title: string) {
    const id = "source-" + key;
    return <label className={"block min-w-0 text-xs" + (key === "note" || key === "url" ? " sm:col-span-2" : "")}>
      {title}
      <input id={"food-" + id} className={control} value={source?.[key] ?? ""}
        type={key === "checkedAt" ? "date" : key === "url" ? "url" : "text"}
        inputMode={key === "foodNumber" ? "numeric" : undefined}
        aria-invalid={invalid === id} aria-describedby={invalid === id ? "food-error" : undefined}
        onChange={event => {
          const next: FoodSource = { ...source, kind };
          if (event.target.value) next[key] = event.target.value;
          else delete next[key];
          change(next);
        }} />
    </label>;
  }
  return <details className="mt-4 border-t border-slate-200 text-sm dark:border-slate-700">
    <summary className="cursor-pointer py-3 font-semibold">出典・補足情報（任意）</summary>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-xs">出典の種類
        <select className={control} value={kind} onChange={event => {
          const value = event.target.value as FoodSource["kind"];
          change(value === "unset" ? null : { kind: value });
        }}>
          {Object.entries(kinds).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
        </select>
      </label>
      {kind !== "unset" && <>
        {input("name", "出典名")}
        {(kind === "mext" || kind === "manufacturer" || kind === "package") && input("edition", "版・規格")}
        {kind === "mext" && input("foodNumber", "食品番号（5桁）")}
        {input("url", "参照URL")}
        {input("checkedAt", "確認日")}
        {input("note", "補足")}
        <button type="button" className="min-h-11 text-left underline" onClick={() => change(null)}>出典を解除</button>
      </>}
    </div>
  </details>;
}

export function FoodSourceDetail({ source }: { source?: FoodSource | null }) {
  const label = source?.label;
  return <div className="space-y-1 text-sm">
    {label && <p>元の栄養表示（{label.amount}{label.unit}あたり）<br />
      {label.calories} kcal ・ P {label.protein}g F {label.fat}g C {label.carbs}g</p>}
    <p className="font-medium">出典　{kinds[source?.kind ?? "unset"]}</p>
    {source?.name && <p>{source.name}</p>}
    {source?.edition && <p>版・規格　{source.edition}</p>}
    {source?.foodNumber && <p>食品番号　{source.foodNumber}</p>}
    {source?.url && validSourceUrl(source.url) &&
      <a href={source.url} target="_blank" rel="noopener noreferrer" className="block text-blue-700 underline dark:text-blue-300">参照先を開く（別タブ）</a>}
    {source?.checkedAt && <p>確認日　{source.checkedAt}</p>}
    {source?.note && <p className="whitespace-pre-wrap">{source.note}</p>}
  </div>;
}
