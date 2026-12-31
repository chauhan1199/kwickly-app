import React, { useEffect, useRef, useState } from 'react';
import { Text } from './Text';
import { useReduceMotion } from '../../hooks/useReduceMotion';

const DURATION_MS = 700;

/** An amount that counts to its value and always ends on exactly `format(value)`. */
const CountUp = ({ value, format, ...textProps }) => {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    const start = from.current;
    from.current = target;
    if (reduceMotion || start === target) {
      setShown(target);
      return undefined;
    }
    const began = Date.now();
    let frame;
    const tick = () => {
      const t = Math.min((Date.now() - began) / DURATION_MS, 1);
      setShown(t === 1 ? target : Math.round(start + (target - start) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [target, reduceMotion]);

  return <Text {...textProps} accessibilityLabel={format(target)}>{format(shown)}</Text>;
};

export default CountUp;
