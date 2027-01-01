/** The translator takes about 300 MB: it may never close the app, and never twice. */
const KEY = '@kwickly_translator_starting';

const load = () => {
  jest.resetModules();
  const AsyncStorage = require('@react-native-async-storage/async-storage').default
    || require('@react-native-async-storage/async-storage');
  return { AsyncStorage, ...require('../src/i18n/translator') };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('translator memory', () => {
  it('leaves no mark after it worked', async () => {
    const { AsyncStorage, runTranslator, translatorHost } = load();
    await AsyncStorage.removeItem(KEY);
    const answer = runTranslator('gu', ['The tap is broken.']);
    await tick();
    const page = { injectJavaScript: jest.fn() };
    translatorHost.receive('{"ready":true}', page);
    expect(page.injectJavaScript).toHaveBeenCalledTimes(1);
    translatorHost.receive('{"starting":true}', page);
    expect(await AsyncStorage.getItem(KEY)).toBeTruthy();
    const id = Number(/translate\((\d+)/.exec(page.injectJavaScript.mock.calls[0][0])[1]);
    translatorHost.receive(JSON.stringify({ id, result: ['ok'] }), page);
    await expect(answer).resolves.toEqual(['ok']);
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  it('stays off for a week when the app was closed while it started', async () => {
    const { AsyncStorage, runTranslator, translatorHost } = load();
    await AsyncStorage.setItem(KEY, String(Date.now() - 60000));
    await expect(runTranslator('gu', ['The tap is broken.'])).rejects.toThrow();
    expect(translatorHost.isOpen()).toBe(false);

    const later = load();
    await later.AsyncStorage.setItem(KEY, String(Date.now() - 8 * 24 * 60 * 60 * 1000));
    const answer = later.runTranslator('gu', ['The tap is broken.']);
    await tick();
    expect(later.translatorHost.isOpen()).toBe(true);
    later.translatorHost.close();
    await expect(answer).rejects.toThrow();
  });

  it('is not opened again after the phone ended its page', async () => {
    const { AsyncStorage, runTranslator, translatorHost } = load();
    await AsyncStorage.removeItem(KEY);
    const first = runTranslator('hi', ['The tap is broken.']);
    await tick();
    translatorHost.crashed();
    await expect(first).rejects.toThrow('crashed');
    await expect(runTranslator('hi', ['Again.'])).rejects.toThrow();
    expect(translatorHost.isOpen()).toBe(false);
    expect(await AsyncStorage.getItem(KEY)).toBeTruthy();
  });
});
