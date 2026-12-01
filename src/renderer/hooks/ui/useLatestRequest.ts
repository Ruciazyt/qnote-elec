import { useCallback, useRef } from "react";

export interface LatestRequest {
  begin: () => number;
  isCurrent: (token: number) => boolean;
  invalidate: () => void;
}

export function useLatestRequest(): LatestRequest {
  const seqRef = useRef(0);

  const begin = useCallback(() => ++seqRef.current, []);

  const isCurrent = useCallback((token: number) => token === seqRef.current, []);

  const invalidate = useCallback(() => {
    seqRef.current += 1;
  }, []);

  return { begin, isCurrent, invalidate };
}
