import type { MenuEntry } from "@/lib/hooks/useMenuList";

export function usedBy(menus: MenuEntry[] | null, name: string) {
  return menus?.filter(menu => menu.recipe.some(item => item.name === name)) ?? null;
}

export function FoodUsage({ references, open }: {
  references: MenuEntry[] | null;
  open?: (name: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p>{references ? "使用中のセット " + references.length + "件" : "使用先を確認できません。セットのタブで再試行してください。"}</p>
      <ul>
        {references?.map(menu => <li key={menu.name}>
          <button type="button" disabled={!open} className="min-h-11 text-left text-blue-700 underline [overflow-wrap:anywhere] dark:text-blue-300"
            onClick={() => open?.(menu.name)}>{menu.name}を編集</button>
        </li>)}
      </ul>
      <p>登録済みの料理と過去の食事記録は変わりません。</p>
    </div>
  );
}
