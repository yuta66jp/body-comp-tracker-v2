import {
  Amphora, Bean, Beef, Carrot, CupSoda, Fish, Grape, Milk, Nut, Package, Tag, Wheat, type LucideIcon,
} from "lucide-react";

interface FoodCategory {
  id: string;
  label: string;
  icon: LucideIcon;
  colors: string;
}

export const foodCategories: readonly FoodCategory[] = [
  { id: "Meat (Chicken/Beef)", label: "肉類", icon: Beef, colors: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200" },
  { id: "Fish (Seafood)", label: "魚介類", icon: Fish, colors: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  { id: "Vegetables", label: "野菜・きのこ・海藻", icon: Carrot, colors: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" },
  { id: "Fruits", label: "果物", icon: Grape, colors: "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200" },
  { id: "Egg / Dairy", label: "卵・乳製品", icon: Milk, colors: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" },
  { id: "Carbs (Rice/Noodle)", label: "主食", icon: Wheat, colors: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  { id: "Supplements", label: "サプリ", icon: CupSoda, colors: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200" },
  { id: "調味料・ふりかけ", label: "調味料・ふりかけ", icon: Amphora, colors: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" },
  { id: "ナッツ・種子", label: "ナッツ・種子", icon: Nut, colors: "bg-[#f5e6d3] text-[#734323] dark:bg-[#482c19] dark:text-[#f7d8b0]" },
  { id: "豆類・大豆製品", label: "豆類・大豆製品", icon: Bean, colors: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200" },
];

const neutral = "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200";
const other: FoodCategory = { id: "General", label: "その他", icon: Package, colors: neutral };
const unclassified: FoodCategory = { id: "", label: "未分類", icon: Tag, colors: neutral };
const choices = [...foodCategories, other];
const aliases = new Map<string, FoodCategory>();
for (const item of choices) {
  aliases.set(item.id, item);
  aliases.set(item.label, item);
}

// 既存の自由入力は部分一致でまとめず、食品名からも推測しない。
export function foodCategory(raw?: string | null): FoodCategory {
  if (!raw?.trim()) return unclassified;
  return aliases.get(raw) ?? { id: raw, label: raw, icon: Tag, colors: neutral };
}

// 空文字の「すべて」と、未分類、同名の自由入力を別々に選択できるようにする。
export function categoryFilter(raw?: string | null) {
  return ":" + foodCategory(raw).id;
}

export function categoryLabel(category: FoodCategory) {
  return category.id === "すべて" || category.id === "未分類"
    ? category.label + "（独自）" : category.label;
}

const compare = new Intl.Collator("ja", { numeric: true }).compare;

export function categoryOptions(foods: readonly { category?: string | null }[], editing = false) {
  const used = new Map<string, FoodCategory>();
  for (const food of foods) {
    const item = foodCategory(food.category);
    used.set(item.id, item);
  }
  const standard = choices.filter(item => editing || used.has(item.id));
  const custom = [...used.values()].filter(item => item.id && !aliases.has(item.id));
  return [
    ...standard,
    ...custom.sort((a, b) => compare(a.label, b.label)),
    ...(!editing && used.has("") ? [unclassified] : []),
  ];
}

export function FoodCategoryMark({ category, className = "" }: { category?: string | null; className?: string }) {
  const { icon: Icon, colors } = foodCategory(category);
  return <span aria-hidden="true" className={"grid size-7 shrink-0 place-items-center rounded-lg " + colors + " " + className}>
    <Icon size={16} />
  </span>;
}
