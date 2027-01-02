import { version } from '../../package.json';

/** The same number as versionName (Android) and MARKETING_VERSION (iPhone); a test keeps the three equal */
export const APP_VERSION = version;

/** "1.9.9" is older than "1.10" */
export const isOlder = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  const i = [0, 1, 2].find((n) => (x[n] || 0) !== (y[n] || 0));
  return i !== undefined && (x[i] || 0) < (y[i] || 0);
};
