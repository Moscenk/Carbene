import { useCallback, useRef, useState } from 'react';
import type React from 'react';

export interface ImeSearchQueryState {
  /** 输入框当前展示文本（包含输入法拼写中的临时字符） */
  inputValue: string;
  /** 已确认提交的检索词（仅在非 IME 组合态或选字结束后更新） */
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
 * 在中文/日文/韩文输入法拼写未选字（composition）期间，仅更新输入框展示值，
 * 不触发实时过滤、SQLite 查询或远程检索；待选字上屏（compositionEnd）后再提交检索词。
 */
export function useImeSearchQuery(initial = ''): ImeSearchQueryState {
  const [inputValue, setInputValue] = useState(initial);
  const [committedQuery, setCommittedQuery] = useState(initial);
  const [isComposing, setIsComposing] = useState(false);
  const composingRef = useRef(false);

  const onChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setInputValue(next);
    const nativeComposing = Boolean(
      (e.nativeEvent as InputEvent | undefined)?.isComposing
    );
    if (!composingRef.current && !nativeComposing) {
      setCommittedQuery(next);
    }
  }, []);

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
    setIsComposing(true);
  }, []);

  const onCompositionEnd = useCallback(
    (e: React.CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      setIsComposing(false);
      const next = e.currentTarget.value;
      setInputValue(next);
      setCommittedQuery(next);
    },
    []
  );

  const setQuery = useCallback((next: string) => {
    composingRef.current = false;
    setIsComposing(false);
    setInputValue(next);
    setCommittedQuery(next);
  }, []);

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
