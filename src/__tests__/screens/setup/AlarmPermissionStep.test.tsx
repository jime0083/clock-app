/**
 * Unit test: AlarmPermissionStep (初回③ アラームの許可/マナーモードの案内・progress.txt 33-6)
 *
 * Covers progress.txt 33-6 completion conditions:
 * (1) iOS 26 以上で許可するまで④(onNext)へ進めない。拒否されたら設定アプリへの
 *     案内を出し、許可されるまで進めない
 * (2) iOS 17〜25 でマナーモードの案内と「次へ」が出る(押すと onNext)
 * (3) 「戻る」で②(onBack)へ
 */
import React from 'react';
import { Linking, AppState } from 'react-native';
import { render, fireEvent, waitFor, screen, act } from '@testing-library/react-native';
import '../../../locales';
import { AlarmPermissionStep } from '../../../screens/setup/AlarmPermissionStep';

const mockIsAlarmKitAvailable = jest.fn();
const mockGetAuthorizationState = jest.fn();
const mockRequestAuthorization = jest.fn();

jest.mock('../../../../modules/alarm-kit/src', () => ({
  isAlarmKitAvailable: () => mockIsAlarmKitAvailable(),
  getAuthorizationState: () => mockGetAuthorizationState(),
  requestAuthorization: () => mockRequestAuthorization(),
}));

describe('AlarmPermissionStep (progress.txt 33-6)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('iOS 17〜25 (AlarmKit unavailable)', () => {
    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(false);
      mockGetAuthorizationState.mockReturnValue('unsupported');
    });

    it('(2) shows the Silent Mode notice and a "次へ" button that calls onNext', () => {
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(
        screen.getByText(
          'マナーモード中はアラームが鳴りません。寝る前にマナーモードを解除してください'
        )
      ).toBeTruthy();

      fireEvent.press(screen.getByText('次へ'));
      expect(onNext).toHaveBeenCalledTimes(1);
    });

    it('(3) "戻る" calls onBack', () => {
      const onBack = jest.fn();
      render(<AlarmPermissionStep onNext={jest.fn()} onBack={onBack} />);

      fireEvent.press(screen.getByText('戻る'));
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('never calls onNext automatically (no auto-advance without pressing 次へ)', () => {
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);
      expect(onNext).not.toHaveBeenCalled();
    });
  });

  describe('iOS 26 以上 (AlarmKit available)', () => {
    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
    });

    it('(1) shows the AlarmKit explanation and "許可する" when not yet determined', () => {
      mockGetAuthorizationState.mockReturnValue('notDetermined');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(
        screen.getByText(
          '設定した起床時刻に目覚ましアラームを鳴らすために使用します。画面ロック中やマナーモード中でも、設定した時刻にアラーム音を鳴らし、ロック画面にアラームを表示します。'
        )
      ).toBeTruthy();
      expect(screen.getByText('許可する')).toBeTruthy();
      // ④ へ進む onNext はまだ呼ばれない
      expect(onNext).not.toHaveBeenCalled();
    });

    it('(1) pressing "許可する" and getting authorized calls onNext (allowed to proceed to ④)', async () => {
      mockGetAuthorizationState.mockReturnValue('notDetermined');
      mockRequestAuthorization.mockResolvedValue('authorized');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      fireEvent.press(screen.getByText('許可する'));

      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    });

    it('(1) pressing "許可する" and getting denied shows the Settings guidance and does NOT call onNext (blocked from ④)', async () => {
      mockGetAuthorizationState.mockReturnValue('notDetermined');
      mockRequestAuthorization.mockResolvedValue('denied');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      fireEvent.press(screen.getByText('許可する'));

      await waitFor(() =>
        expect(screen.getByText('アラームを鳴らすには許可が必要です')).toBeTruthy()
      );
      expect(screen.getByText('設定アプリを開く')).toBeTruthy();
      expect(onNext).not.toHaveBeenCalled();
    });

    it('(1) already denied on mount shows the Settings guidance immediately (without requesting again)', () => {
      mockGetAuthorizationState.mockReturnValue('denied');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(screen.getByText('アラームを鳴らすには許可が必要です')).toBeTruthy();
      expect(onNext).not.toHaveBeenCalled();
    });

    it('(1) pressing "設定アプリを開く" opens the Settings app', async () => {
      mockGetAuthorizationState.mockReturnValue('denied');
      const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

      render(<AlarmPermissionStep onNext={jest.fn()} onBack={jest.fn()} />);
      fireEvent.press(screen.getByText('設定アプリを開く'));

      expect(openSettingsSpy).toHaveBeenCalledTimes(1);
      openSettingsSpy.mockRestore();
    });

    it('(1) already authorized on mount calls onNext right away (skips this screen)', () => {
      mockGetAuthorizationState.mockReturnValue('authorized');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(onNext).toHaveBeenCalledTimes(1);
    });

    it('(1) re-checks authorization on app resume (returning from the Settings app) and calls onNext once authorized', () => {
      (AppState as unknown as { currentState: string }).currentState = 'background';
      mockGetAuthorizationState.mockReturnValue('denied');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(screen.getByText('アラームを鳴らすには許可が必要です')).toBeTruthy();

      // Simulate: user granted permission in Settings, then returned to the app
      mockGetAuthorizationState.mockReturnValue('authorized');
      const addEventListenerMock = AppState.addEventListener as jest.Mock;
      const changeCall = addEventListenerMock.mock.calls.find(call => call[0] === 'change');
      expect(changeCall).toBeTruthy();
      const handler = changeCall?.[1] as (state: string) => void;

      act(() => {
        handler('active');
      });

      expect(onNext).toHaveBeenCalledTimes(1);
    });

    it('(3) "戻る" calls onBack from the notDetermined screen', () => {
      mockGetAuthorizationState.mockReturnValue('notDetermined');
      const onBack = jest.fn();
      render(<AlarmPermissionStep onNext={jest.fn()} onBack={onBack} />);

      fireEvent.press(screen.getByText('戻る'));
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('(3) "戻る" calls onBack from the denied screen', () => {
      mockGetAuthorizationState.mockReturnValue('denied');
      const onBack = jest.fn();
      render(<AlarmPermissionStep onNext={jest.fn()} onBack={onBack} />);

      fireEvent.press(screen.getByText('戻る'));
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('pressing "許可する" and requestAuthorization() throwing shows the Settings guidance (no unhandled rejection) and does NOT call onNext', async () => {
      mockGetAuthorizationState.mockReturnValue('notDetermined');
      mockRequestAuthorization.mockRejectedValue(new Error('native error'));
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      fireEvent.press(screen.getByText('許可する'));

      await waitFor(() =>
        expect(screen.getByText('アラームを鳴らすには許可が必要です')).toBeTruthy()
      );
      expect(screen.getByText('設定アプリを開く')).toBeTruthy();
      expect(onNext).not.toHaveBeenCalled();
    });

    it("falls back to the Silent Mode notice and 次へ when AlarmKit reports 'unsupported' despite iOS 26 (does not block forever)", () => {
      mockGetAuthorizationState.mockReturnValue('unsupported');
      const onNext = jest.fn();
      render(<AlarmPermissionStep onNext={onNext} onBack={jest.fn()} />);

      expect(
        screen.getByText(
          'マナーモード中はアラームが鳴りません。寝る前にマナーモードを解除してください'
        )
      ).toBeTruthy();
      expect(onNext).not.toHaveBeenCalled();

      fireEvent.press(screen.getByText('次へ'));
      expect(onNext).toHaveBeenCalledTimes(1);
    });
  });
});
