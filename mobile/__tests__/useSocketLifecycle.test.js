/**
 * useSocket must not create (and leak) a socket when the component unmounts while the
 * auth token is still being read from storage.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockSockets = [];
jest.mock('socket.io-client', () => ({
  io: jest.fn(() => {
    const s = { connected: false, on: jest.fn(), emit: jest.fn(), disconnect: jest.fn() };
    mockSockets.push(s);
    return s;
  }),
}));

let mockResolveToken;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(() => new Promise((res) => { mockResolveToken = res; })),
    setItem: jest.fn(), removeItem: jest.fn(), multiRemove: jest.fn(() => Promise.resolve()),
  },
}));

const { io } = require('socket.io-client');
const { useSocket } = require('../src/hooks/useSocket');

const Probe = () => { useSocket({ role: 'CUSTOMER', userId: 'u1' }); return null; };

beforeEach(() => { mockSockets.length = 0; io.mockClear(); });

it('does not open a socket if unmounted before the token resolves', async () => {
  let r;
  await ReactTestRenderer.act(async () => { r = ReactTestRenderer.create(<Probe />); });
  await ReactTestRenderer.act(async () => { r.unmount(); });
  await ReactTestRenderer.act(async () => { mockResolveToken('tok'); await Promise.resolve(); });
  expect(io).not.toHaveBeenCalled();
});

it('opens exactly one socket when mounted normally, and disconnects it on unmount', async () => {
  let r;
  await ReactTestRenderer.act(async () => { r = ReactTestRenderer.create(<Probe />); });
  await ReactTestRenderer.act(async () => { mockResolveToken('tok'); await Promise.resolve(); });
  expect(io).toHaveBeenCalledTimes(1);
  expect(io.mock.calls[0][1].auth).toEqual({ token: 'tok' });
  await ReactTestRenderer.act(async () => { r.unmount(); });
  expect(mockSockets[0].disconnect).toHaveBeenCalled();
});
