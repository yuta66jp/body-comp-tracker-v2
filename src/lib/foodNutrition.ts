export type FoodUnit = "g" | "mL";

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
