"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Apple, CookingPot, Layers } from "lucide-react";
import { PageShell } from "@/components/ui/PageShell";
import { StatusNotice } from "@/components/ui/StatusNotice";
import type { FoodMaster } from "@/lib/supabase/types";
import type { Recipe } from "@/lib/recipes";
import type { MenuEntry } from "@/lib/hooks/useMenuList";
import type { QueryResult } from "@/lib/queries/queryResult";
import { FoodTable } from "./FoodTable";
import { MenuTable } from "./MenuTable";
import { RecipeTable } from "./RecipeTable";
import { mutate } from "swr";
import { FoodEditor } from "./FoodEditor";
import { RegisterIngredient, DraftContext, type CloseDraft } from "./FoodsControls";

const tabs = [
  { id: "single", label: "単品", Icon: Apple },
  { id: "recipes", label: "料理", Icon: CookingPot },
  { id: "sets", label: "セット", Icon: Layers },
];

interface WorkspaceProps {
  foods: QueryResult<FoodMaster[]>;
  recipes: QueryResult<Recipe[]>;
  menus: QueryResult<MenuEntry[]>;
}

export function FoodsWorkspace({ foods, recipes, menus }: WorkspaceProps) {
  const [tab, setTab] = useState(0);
  const [child, setChild] = useState<{ name: string; select: (saved: string) => void } | null>(null);
  const [updatedFoods, setUpdatedFoods] = useState<FoodMaster[]>();
  const [updatedMenus, setUpdatedMenus] = useState<MenuEntry[]>();
  const sets = updatedMenus ?? (menus.kind === "ok" ? menus.data : null);
  const editor = useRef<(name: string) => void>(null);
  const [retrying, retry] = useTransition();
  const router = useRouter();
  const activeDraft = useRef<CloseDraft | null>(null);
  const tabBar = useRef<HTMLDivElement>(null);
  const list = updatedFoods ?? (foods.kind === "ok" ? foods.data : null);

  function select(index: number) {
    if (child) return;
    if (index === tab) return;
    function move() {
      setTab(index);
      tabBar.current?.querySelectorAll("button")[index]?.focus();
    }
    if (activeDraft.current) activeDraft.current(move);
    else move();
  }

  useEffect(() => {
    if (child) return;
    const followHash = () => {
      if (window.location.hash === "#recipes") {
        const move = () => setTab(1);
        if (activeDraft.current) activeDraft.current(move);
        else move();
      }
    };
    if (window.location.hash === "#recipes" && !activeDraft.current) followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, [child]);

  function failure(label: string) {
    return (
      <StatusNotice status="error">
        {label}を取得できませんでした。
        <button type="button" disabled={retrying} onClick={() => retry(() => router.refresh())}
          className="min-h-11 px-2 underline">{retrying ? "読み込み中…" : "再試行"}</button>
      </StatusNotice>
    );
  }

  return (
    <PageShell>
      <div className="relative">
        <h1 className="flex min-h-11 items-center pr-24 text-lg font-bold tracking-tight text-slate-900 md:pr-44 md:text-2xl dark:text-slate-100">食品データベース</h1>
        <div ref={tabBar} role="tablist" aria-label="登録の種類" className="mb-3 mt-2 flex border-b border-slate-200 md:mb-4 md:gap-3 dark:border-slate-700">
          {tabs.map(({ id, label, Icon }, index) => (
            <button key={id} role="tab" type="button" id={id + "-tab"} aria-controls={id + "-panel"}
              aria-selected={tab === index} tabIndex={tab === index ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={e => {
                const target = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[e.key];
                if (target !== undefined) { e.preventDefault(); select(target); }
              }}
              className={`-mb-px flex min-h-11 flex-1 items-center justify-center gap-2 border-b-2 text-sm font-medium md:flex-none md:px-6 ${tab === index
                ? "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300"
                : "border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
              <Icon size={17} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        <RegisterIngredient.Provider value={list ? (name, select) => setChild({ name, select }) : null}>
          <DraftContext.Provider value={activeDraft}>
            <div id="single-panel" role="tabpanel" aria-labelledby="single-tab" hidden={tab !== 0}>
              {list ? <FoodTable initialFoods={list} onFoodsChange={setUpdatedFoods} menus={sets}
                onEditSet={name => { select(2); editor.current?.(name); }} /> : failure("単品")}
            </div>
            <div id="recipes-panel" role="tabpanel" aria-labelledby="recipes-tab" hidden={tab !== 1}>
              {!list && failure("材料の候補")}
              {recipes.kind === "ok" ? <RecipeTable initialRecipes={recipes.data} foods={list ?? []} unavailable={!list} /> : failure("料理")}
            </div>
            <div id="sets-panel" role="tabpanel" aria-labelledby="sets-tab" hidden={tab !== 2}>
              {!sets ? failure("セット") : list
                ? <MenuTable initialMenus={sets} editor={editor} onMenusChange={setUpdatedMenus} foods={list} />
                : <>{failure("セットの栄養計算に使う単品")}<ul>{sets.map(menu => <li key={menu.name}>{menu.name}・合計 —</li>)}</ul></>}
            </div>
          </DraftContext.Provider>
        </RegisterIngredient.Provider>
        {child && list && <FoodEditor draft={{ name: child.name }} foods={list} menus={sets} nested
          onClose={() => setChild(null)} onSaved={food => {
            const next = [...list, food];
            setUpdatedFoods(next);
            void mutate("food_master", next, { revalidate: true });
            child.select(food.name);
            setChild(null);
          }} />}
      </div>
    </PageShell>
  );
}
