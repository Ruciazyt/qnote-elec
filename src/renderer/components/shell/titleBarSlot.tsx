import { createContext, useCallback, useContext, useState, type ReactNode, type RefCallback } from "react";

interface TitleBarSlotContextValue {
  element: HTMLDivElement | null;
  setElement: RefCallback<HTMLDivElement>;
}

const TitleBarSlotContext = createContext<TitleBarSlotContextValue>({
  element: null,
  setElement: () => {},
});

export function TitleBarSlotProvider({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const ref = useCallback((node: HTMLDivElement | null) => setElement(node), []);
  return <TitleBarSlotContext.Provider value={{ element, setElement: ref }}>{children}</TitleBarSlotContext.Provider>;
}

export function useTitleBarSlotElement() {
  return useContext(TitleBarSlotContext).element;
}

export function useTitleBarSlotRef() {
  return useContext(TitleBarSlotContext).setElement;
}
