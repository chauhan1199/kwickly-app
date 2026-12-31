import React, { memo } from 'react';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { getIsoArt } from './isoArt';

/** A small isometric 3D icon. Decorative: the text beside it carries the meaning. */
const IsoIcon = ({ name, size = 32, style }) => {
  const { shapes, viewBox } = getIsoArt(name);

  return (
    <Svg width={size} height={size} viewBox={viewBox} style={style} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shapes.map(({ type, matrix, round, ...shape }, i) => (type === 'ellipse' ? (
        <Ellipse key={i} {...shape} />
      ) : (
        <Path
          key={i}
          strokeLinejoin="round"
          strokeLinecap="round"
          {...(round ? { stroke: shape.fill, strokeWidth: round } : null)}
          {...shape}
          {...(matrix ? { transform: `matrix(${matrix.join(' ')})` } : null)}
        />
      )))}
    </Svg>
  );
};

export default memo(IsoIcon);
