/**
 * Covers progress.txt 32-2 completion condition (3): purchasing/restoring
 * from the subscription-expired screen calls through to
 * SubscriptionContext.purchase()/restore() (which flip isSubscribed to
 * true on success). App.tsx's screen decision (src/utils/appScreen.ts,
 * covered separately by appScreen.test.ts) is what then switches the app to
 * home once isSubscribed becomes true — this test only exercises the
 * screen's own interaction with the context.
 *
 * Condition (1) ("課金切れで課金画面だけが出る") is covered by this screen
 * rendering the same ⑤ SubscriptionStep UI used during initial setup
 * (requirements.md 4-2: "⑤と同じ画面").
 */
import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import '../../locales';

jest.mock('lottie-react-native', () => 'LottieView');

jest.mock('react-native-purchases', () => ({
  PACKAGE_TYPE: { MONTHLY: 'MONTHLY', ANNUAL: 'ANNUAL' },
}));

const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const monthlyPkg = { identifier: '$rc_monthly', packageType: 'MONTHLY' };
const annualPkg = { identifier: '$rc_annual', packageType: 'ANNUAL' };

jest.mock('../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({
    offerings: { availablePackages: [monthlyPkg, annualPkg] },
    purchase: (...args: unknown[]) => mockPurchase(...args),
    restore: (...args: unknown[]) => mockRestore(...args),
  }),
}));

import SubscriptionExpiredScreen from '../../screens/SubscriptionExpiredScreen';

describe('SubscriptionExpiredScreen (progress.txt 32-2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the same subscription UI as the initial-setup ⑤ step', async () => {
    render(<SubscriptionExpiredScreen />);

    expect(await screen.findByText('サブスクリプションで使えるようになること')).toBeTruthy();
    expect(screen.getByText('今すぐ購読')).toBeTruthy();
    expect(screen.getByText('購入を復元')).toBeTruthy();
  });

  it('selecting a plan and pressing purchase calls SubscriptionContext.purchase() with the matching package', async () => {
    mockPurchase.mockResolvedValue(true);
    render(<SubscriptionExpiredScreen />);

    fireEvent.press(await screen.findByText('1ヶ月'));
    fireEvent.press(screen.getByText('今すぐ購読'));

    await waitFor(() => expect(mockPurchase).toHaveBeenCalledWith(monthlyPkg));
  });

  it('pressing restore calls SubscriptionContext.restore()', async () => {
    mockRestore.mockResolvedValue(true);
    render(<SubscriptionExpiredScreen />);

    fireEvent.press(await screen.findByText('購入を復元'));

    await waitFor(() => expect(mockRestore).toHaveBeenCalled());
  });
});
