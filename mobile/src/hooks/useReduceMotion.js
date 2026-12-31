import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** True when the phone's "Reduce Motion" / "Remove animations" setting is on. */
export const useReduceMotion = () => {
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      ?.then((on) => { if (alive) setReduce(!!on); })
      ?.catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (on) => setReduce(!!on));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);

  return reduce;
};
