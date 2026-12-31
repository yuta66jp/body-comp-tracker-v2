"use client";

import { DraftContext } from "./FoodsControls";
import { useEffect, useContext, useState, type KeyboardEvent } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

export function useDraftGuard(dirty: boolean, busy: boolean, close: () => void, open = true) {
  const [discard, setDiscard] = useState<(() => void) | null>(null);

  function request(next = close) {
    if (busy || discard) return;
    if (dirty) setDiscard(() => next);
    else next();
  }

  const activeRef = useContext(DraftContext);
  useEffect(() => {
    if (!activeRef || !open) return;
    activeRef.current = afterClose => request(() => { close(); afterClose(); });
    return () => { activeRef.current = null; };
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    request();
  }

  const dialog = discard && (
    <ConfirmDialog
      label="未保存の変更があります"
      message="入力を破棄して編集を閉じますか？"
      cancelLabel="入力を続ける"
      confirmLabel="破棄して閉じる"
      onCancel={() => setDiscard(null)}
      onConfirm={() => { setDiscard(null); discard(); }}
    />
  );
  return { request, onKeyDown, dialog };
}
