import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../src/services/api';

// A server that can be switched off
let online = true;
const calls = [];
beforeAll(() => {
  api.defaults.adapter = async (config) => {
    calls.push(config.url);
    if (!online) throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', config, request: {} });
    return { data: { status: 'success', data: [`${config.url} for ${config.headers.Authorization}`] }, status: 200, headers: {}, config };
  };
});
beforeEach(async () => {
  online = true;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await AsyncStorage.setItem('userToken', 'first');
});

test('a list that was loaded before stays readable without internet', async () => {
  const before = (await api.get('/jobs/my')).data;
  online = false;
  expect((await api.get('/jobs/my')).data).toEqual(before);
  await expect(api.get('/jobs/my', { params: { page: 2 } })).rejects.toThrow('Network Error');
});

test('payments and single jobs never come from last time', async () => {
  await api.get('/wallet/balance');
  await api.get('/jobs/65f0c0ffee0000000000abcd');
  online = false;
  await expect(api.get('/wallet/balance')).rejects.toThrow('Network Error');
  await expect(api.get('/jobs/65f0c0ffee0000000000abcd')).rejects.toThrow('Network Error');
});

test('another user never sees the list of the one before', async () => {
  await api.get('/jobs/my');
  await AsyncStorage.setItem('userToken', 'second');
  online = false;
  await expect(api.get('/jobs/my')).rejects.toThrow('Network Error');
});

test('a write that fails is an error and is sent only once', async () => {
  online = false;
  calls.length = 0;
  await expect(api.post('/jobs/my', {})).rejects.toThrow('Network Error');
  expect(calls).toEqual(['/jobs/my']);
});
