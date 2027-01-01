import { planText } from '../src/utils/storeStatus';

const now = new Date('2027-01-01T10:00:00Z');

it('shows the plan line by the same rule the server uses for going online', () => {
  expect(planText(null, now)).toBe('Tap to manage plans');
  expect(planText({ status: 'NONE', isTrial: true }, now)).toMatch(/^Subscription expired/);
  expect(planText({ status: 'EXPIRED', expiryDate: '2027-02-01' }, now)).toMatch(/^Subscription expired/);
  expect(planText({ isTrial: true, expiryDate: '2027-01-10' }, now)).toMatch(/^Free trial active/);
  expect(planText({ isTrial: true, expiryDate: '2026-12-10' }, now)).toMatch(/^Subscription expired/);
  expect(planText({ isTrial: false, expiryDate: '2027-03-05T00:00:00Z' }, now)).toMatch(/^Plan active until 5 Mar/);
});
