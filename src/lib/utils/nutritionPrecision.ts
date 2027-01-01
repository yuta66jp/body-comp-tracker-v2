import type { RecipeNutrition } from "@/lib/recipes";
import type { FoodMaster } from "@/lib/supabase/types";

// 数量・100あたりの栄養量・食数の積を、入力の十進桁を保ったまま合算する。
// Number に戻す前に桁をそろえ、計算順による差や 0.5 境界の誤差を防ぐ。
export function sumProducts(terms: number[][], digits?: number, divisor = 1): number {
  const ten = BigInt(10);
  let total = BigInt(0);
  let scale = 0;
  for (const factors of terms) {
    let value = BigInt(1);
    let places = 0;
    for (const factor of factors) {
      if (!Number.isFinite(factor)) return Number.NaN;
      const [mantissa, exponent] = String(factor).split("e");
      const [integer, fraction = ""] = mantissa!.split(".");
      value *= BigInt(integer + fraction);
      places += fraction.length - Number(exponent ?? 0);
    }
    const nextScale = Math.max(scale, places);
    total = total * ten ** BigInt(nextScale - scale) + value * ten ** BigInt(nextScale - places);
    scale = nextScale;
  }
  if (divisor > 1) {
    // 0.3 / 3 のような平均も、Number 化は除算の後。循環小数は倍精度の有効桁に余裕を持たせる。
    total = total * ten ** BigInt(20) / BigInt(divisor);
    scale += 20;
  }
  if (digits !== undefined && scale > digits) {
    const step = ten ** BigInt(scale - digits);
    const half = step / BigInt(2);
    total = (total + (total < 0 ? -half : half)) / step;
    scale = digits;
  }
  return Number(`${total}e-${scale}`);
}

export function addDecimal(a: number, b: number): number {
  return sumProducts([[a], [b]]);
}

export function averageNutrition(values: (number | null)[]): number | null {
  const present = values.filter(v => v !== null);
  return present.length ? sumProducts(present.map(v => [v]), undefined, present.length) : null;
}

export type NutritionPortion = {
  food: Pick<FoodMaster, keyof RecipeNutrition>;
  grams?: number;
  servings?: number;
};

export function nutritionTotals(portions: NutritionPortion[], digits?: number): RecipeNutrition {
  const sum = (key: keyof RecipeNutrition) => sumProducts(portions.map(({ food, grams, servings }) => {
    const value = food[key] ?? Number.NaN;
    // 一時食品の入力値は今回分そのもの。表示用の重量は掛けない。
    return grams === undefined ? [value] : [value, grams, 0.01, servings ?? 1];
  }), digits);
  return { calories: sum("calories"), protein: sum("protein"), fat: sum("fat"), carbs: sum("carbs") };
}

const formats = [0, 1, 2].map(maximumFractionDigits =>
  new Intl.NumberFormat("ja-JP", { maximumFractionDigits }));

/** 表示専用。正の微量を 0、負の微量を -0 と表示しない。 */
export function formatNutrient(value: number | null | undefined, digits: 0 | 1 | 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const amount = Math.abs(value);
  // 100単位への換算で 27.5 が 27.499999999999996 になることがある。
  // 四捨五入の境界までが浮動小数点の誤差内のときだけ、表示する値を境界に戻す。
  const scale = 10 ** digits;
  const boundary = (Math.floor(amount * scale) + 0.5) / scale;
  const atBoundary = boundary > amount && boundary - amount <= Number.EPSILON * amount;
  const magnitude = formats[digits]!.format(atBoundary ? boundary : amount);
  const text = value !== 0 && magnitude === "0" ? "<" + [1, 0.1, 0.01][digits] : magnitude;
  return value < 0 ? "−" + text : text;
}

export function signedNutrient(value: number, digits: 0 | 1): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const amount = formatNutrient(Math.abs(value), digits);
  return sign + (amount.startsWith("<") ? `(${amount})` : amount);
}
