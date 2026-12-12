import { useState, useEffect } from "react";

export function useSlowServerNotice(isLoading, timeoutMs = 4000) {
  const [slowTriggered, setSlowTriggered] = useState(false);

  useEffect(() => {
    if (!isLoading) return undefined;

    const timer = setTimeout(() => {
      setSlowTriggered(true);
    }, timeoutMs);

    return () => {
      clearTimeout(timer);
      setSlowTriggered(false);
    };
  }, [isLoading, timeoutMs]);

  return Boolean(isLoading && slowTriggered);
}
