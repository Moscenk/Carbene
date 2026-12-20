import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export interface ImeSearchQueryState {
  /** 输入框当前展示文本（包含输入法拼写中的临时字符） */
  inputValue: string;
  /** 已确认提交的检索词（仅在非 IME 组合态或选字结束后防抖更新，并包裹 startTransition 不阻塞输入） */
  query: string;
  /** 是否正处于输入法组合选字过程中 */
  isComposing: boolean;
  /** 以代码方式同时同步输入框与检索词（如清空、预设填充） */
  setQuery: (next: string) => void;
  /** 直接展开到 <input {...inputProps} /> */
  inputProps: {
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onCompositionStart: () => void;
    onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement>) => void;
  };
}

/**
 * 通用 IME 友好的实时搜索状态 Hook：
 * 1. 在中文/日文/韩文输入法拼写未选字（composition）期间，仅更新输入框展示值，
 *    完全不触发本地过滤、SQLite 查询或远程检索；
 * 2. 非组合态输入与选字上屏后，经轻量防抖（默认 120ms）并通过 `startTransition` 提交检索词，
 *    避免搜索计算阻塞输入法候选窗与键盘响应。
 */
export function useImeSearchQuery(initial = '', debounceMs = 120): ImeSearchQueryState {
  const [inputValue, setInputValue] = useState(initial);
  const [committedQuery, setCommittedQuery] = useState(initial);
  const [isComposing, setIsComposing] = useState(false);
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const cancelPending = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleCommit = useCallback(
    (next: string, immediate = false) => {
      cancelPending();
      if (immediate || debounceMs <= 0 || typeof window === 'undefined') {
        startTransition(() => {
          setCommittedQuery(next);
        });
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        startTransition(() => {
          setCommittedQuery(next);
        });
      }, debounceMs);
    },
    [cancelPending, debounceMs]
  );

  useEffect(() => cancelPending, [cancelPending]);

  const onChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      setInputValue(next);
      const nativeComposing = Boolean(
        (e.nativeEvent as InputEvent | undefined)?.isComposing
      );
      if (composingRef.current || nativeComposing) {
        cancelPending();
        return;
      }
      scheduleCommit(next, next.length === 0);
    },
    [cancelPending, scheduleCommit]
  );

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
    cancelPending();
    setIsComposing(true);
  }, [cancelPending]);

  const onCompositionEnd = useCallback(
    (e: React.CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      setIsComposing(false);
      const next = e.currentTarget.value;
      setInputValue(next);
      scheduleCommit(next, false);
    },
    [scheduleCommit]
  );

  const setQuery = useCallback(
    (next: string) => {
      composingRef.current = false;
      cancelPending();
      setIsComposing(false);
      setInputValue(next);
      startTransition(() => {
        setCommittedQuery(next);
      });
    },
    [cancelPending]
  );

  return {
    inputValue,
    query: committedQuery,
    isComposing,
    setQuery,
    inputProps: {
      value: inputValue,
      onChange,
      onCompositionStart,
      onCompositionEnd,
    },
  };
}
