export type FoodUnit = "g" | "mL";

// 既存のmLを読み取れる状態のまま、容量入力と保存だけを停止できる。
export const VOLUME_ENABLED: boolean = true;

export function foodUnit(food: { unit?: FoodUnit }): FoodUnit {
  return food.unit ?? "g";
}

export type FoodSource = {
  kind: "mext" | "manufacturer" | "package" | "calculated" | "estimate" | "unset";
  name?: string;
  edition?: string;
  foodNumber?: string;
  url?: string;
  checkedAt?: string;
  note?: string;
  label?: {
    amount: number;
    unit: FoodUnit;
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
  };
};

const nutrients = ["calories", "protein", "fat", "carbs"] as const;
const textFields = ["name", "edition", "foodNumber", "url", "checkedAt", "note"] as const;
type FoodInput = Partial<Record<typeof nutrients[number], number | null>> & {
  name: string;
  unit?: FoodUnit;
  nutrition_source?: FoodSource | null;
};

export function foodInputError(food: FoodInput): string | null {
  if (typeof food.name !== "string" || !food.name.trim()) return "食品名を入力してください。";
  if (food.unit !== undefined && food.unit !== "g" && food.unit !== "mL") return "単位が不正です。";
  if (!VOLUME_ENABLED && food.unit === "mL") return "容量での登録は準備中です。";
  const valid = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!nutrients.every(key => valid(food[key]))) return "栄養値には0以上の数値を入力してください。";
  const src = food.nutrition_source;
  if (src == null) return null;
  const message = "出典情報を確認してください。";
  if (!["mext", "manufacturer", "package", "calculated", "estimate", "unset"].includes(src.kind)
    || textFields.some(k => src[k] !== undefined && typeof src[k] !== "string")
    || Object.keys(src).some(k => ![...textFields, "kind", "label"].includes(k))) return message;
  if (src.foodNumber !== undefined && !/^\d{5}$/.test(src.foodNumber)) return message;
  if (src.checkedAt !== undefined) {
    const date = new Date(src.checkedAt);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== src.checkedAt) return message;
  }
  if (src.url !== undefined) {
    try {
      if (!["http:", "https:"].includes(new URL(src.url).protocol)) return message;
    } catch { return message; }
  }
  const label = src.label;
  if (label === undefined) return null;
  if (!label || !Number.isFinite(label.amount) || label.amount <= 0 || label.unit !== foodUnit(food)
    || Object.keys(label).some(k => ![...nutrients, "amount", "unit"].includes(k))
    || !nutrients.every(k => valid(label[k]) && Math.abs(label[k] * 100 / label.amount - food[k]!) < 1e-8)) {
    return "元の栄養表示と換算後の値が一致しません。";
  }
  return null;
}
