/**
 * Unit test: XAccountConfirmStep (初回⑦ アカウントの確認画面・Phase 31-3)
 *
 * This component is designed to be reusable for 31-5 (SNS再連携の確認画面) as
 * well, so it receives every value and callback via props and never reads
 * Firestore itself. These tests cover progress.txt 31-3's completion
 * conditions that are testable at the component level:
 * (1) icon shown when a profileImageUrl is present / person placeholder when
 *     absent
 * (2) "このアカウントで連携" calls onConfirm
 * (3) "別のアカウントにする" calls onChangeAccount
 * (4) isBusy disables both buttons
 */
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import '../../../locales';
import { XAccountConfirmStep } from '../../../screens/setup/XAccountConfirmStep';

describe('XAccountConfirmStep', () => {
  it('shows the account avatar when profileImageUrl is present', () => {
    render(
      <XAccountConfirmStep
        username="okiroya_user"
        profileImageUrl="https://example.com/avatar.png"
        onConfirm={jest.fn()}
        onChangeAccount={jest.fn()}
      />
    );

    expect(screen.getByTestId('x-account-confirm-avatar')).toBeTruthy();
    expect(screen.queryByTestId('x-account-confirm-avatar-placeholder')).toBeNull();
    expect(screen.getByText('@okiroya_user')).toBeTruthy();
  });

  it('shows a person placeholder icon when profileImageUrl is null', () => {
    render(
      <XAccountConfirmStep
        username="okiroya_user"
        profileImageUrl={null}
        onConfirm={jest.fn()}
        onChangeAccount={jest.fn()}
      />
    );

    expect(screen.getByTestId('x-account-confirm-avatar-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('x-account-confirm-avatar')).toBeNull();
  });

  it('calls onConfirm when "このアカウントで連携" is pressed', () => {
    const onConfirm = jest.fn();
    render(
      <XAccountConfirmStep
        username="okiroya_user"
        profileImageUrl={null}
        onConfirm={onConfirm}
        onChangeAccount={jest.fn()}
      />
    );

    fireEvent.press(screen.getByText('このアカウントで連携'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('calls onChangeAccount when "別のアカウントにする" is pressed', () => {
    const onChangeAccount = jest.fn();
    render(
      <XAccountConfirmStep
        username="okiroya_user"
        profileImageUrl={null}
        onConfirm={jest.fn()}
        onChangeAccount={onChangeAccount}
      />
    );

    fireEvent.press(screen.getByText('別のアカウントにする'));
    expect(onChangeAccount).toHaveBeenCalledTimes(1);
  });

  it('disables both buttons while isBusy is true', () => {
    const onConfirm = jest.fn();
    const onChangeAccount = jest.fn();
    render(
      <XAccountConfirmStep
        username="okiroya_user"
        profileImageUrl={null}
        isBusy
        onConfirm={onConfirm}
        onChangeAccount={onChangeAccount}
      />
    );

    fireEvent.press(screen.getByText('このアカウントで連携'));
    fireEvent.press(screen.getByText('別のアカウントにする'));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onChangeAccount).not.toHaveBeenCalled();
  });

  it('does not render a username line when username is null', () => {
    render(
      <XAccountConfirmStep
        username={null}
        profileImageUrl={null}
        onConfirm={jest.fn()}
        onChangeAccount={jest.fn()}
      />
    );

    expect(screen.queryByText(/^@/)).toBeNull();
  });
});
