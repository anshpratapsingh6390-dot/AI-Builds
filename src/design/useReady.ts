import { useEffect, useState } from 'react';

/** false on the first paint, true one frame later. Lets CSS transitions run on mount. */
export function useReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, []);
  return ready;
}
