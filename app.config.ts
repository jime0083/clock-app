import 'dotenv/config';
import { ConfigContext } from 'expo/config';

interface ExtendedExpoConfig {
  name: string;
  slug: string;
  version: string;
  orientation: 'portrait' | 'landscape' | 'default';
  icon: string;
  userInterfaceStyle: 'light' | 'dark' | 'automatic';
  newArchEnabled?: boolean;
  splash: {
    image: string;
    resizeMode: 'contain' | 'cover' | 'native';
    backgroundColor: string;
  };
  ios: {
    supportsTablet: boolean;
    bundleIdentifier: string;
    buildNumber: string;
    googleServicesFile: string;
    entitlements?: Record<string, unknown>;
    infoPlist?: Record<string, unknown>;
    usesAppleSignIn?: boolean;
  };
  android: {
    adaptiveIcon: {
      backgroundColor: string;
      foregroundImage: string;
    };
    package: string;
    permissions?: string[];
  };
  web: {
    favicon: string;
  };
  // 許可ダイアログの説明文(Info.plist の Purpose String)の英語版(requirements.md 8・Problem 66-1)
  // 日本語は development language としてそのまま ios.infoPlist に残し、英語のみ locales で上書きする
  locales: Record<string, string>;
  plugins: (string | [string, Record<string, unknown>])[];
  extra: {
    eas: {
      projectId: string;
    };
    firebase: {
      apiKey: string | undefined;
      authDomain: string | undefined;
      projectId: string | undefined;
      storageBucket: string | undefined;
      messagingSenderId: string | undefined;
      appId: string | undefined;
    };
    x: {
      clientId: string | undefined;
    };
  };
}

export default ({ config }: ConfigContext): ExtendedExpoConfig => ({
  ...config,
  name: 'オキロヤ',
  slug: 'okiroya',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/okiroya-icon.png',
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  splash: {
    image: './assets/images/okiroya-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#ffffff',
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.okiroya.app',
    // ビルド番号(28-1・ユーザー決定 2027-01-01): version は 1.0.0 のまま、前回提出(4)より大きい値にする
    buildNumber: '5',
    googleServicesFile: './GoogleService-Info.plist',
    entitlements: {
      'aps-environment': 'production',
      'com.apple.developer.healthkit': true,
      // HealthKit のバックグラウンド更新・推定値の再計算(prebuild 差分 problem.txt Problem 57 #1)
      'com.apple.developer.healthkit.background-delivery': true,
      'com.apple.developer.healthkit.recalibrate-estimates': true,
    },
    infoPlist: {
      // SDK 55 は新アーキテクチャが既定だが、prebuild --clean で消えるため明示する(problem.txt Problem 57 #2)
      RCTNewArchEnabled: true,
      UIBackgroundModes: ['remote-notification', 'audio'],
      NSHealthShareUsageDescription:
        'スクワット運動の履歴を表示するために、ヘルスケアデータへのアクセスを許可してください。',
      NSHealthUpdateUsageDescription:
        'スクワット運動をワークアウトとして記録するために、ヘルスケアデータへの書き込みを許可してください。',
      NSMotionUsageDescription:
        'アラーム停止のためのスクワット運動を検知するために、モーションセンサー（加速度センサー）を使用します。例: アラーム鳴動中に体の上下動を計測し、規定回数のスクワット完了を判定してアラームを止めます。',
      // AlarmKit（iOS 26+）でロック画面・マナーモード中もアラームを鳴らす。キーが無いと予約できない（Problem 56）
      NSAlarmKitUsageDescription:
        '設定した起床時刻に目覚ましアラームを鳴らすために使用します。画面ロック中やマナーモード中でも、設定した時刻にアラーム音を鳴らし、ロック画面にアラームを表示します。',
      // オキロヤは独自の暗号化を使わない（requirements.md 8・2026-12-30）
      ITSAppUsesNonExemptEncryption: false,
      // 許可ダイアログの説明文を日英で出し分けるため(locales)、複数ロケールの文字列リソースの混在を許可する(Problem 66-1)
      CFBundleAllowMixedLocalizations: true,
    },
  },
  android: {
    adaptiveIcon: {
      backgroundColor: '#ffffff',
      foregroundImage: './assets/images/okiroya-icon.png',
    },
    package: 'com.okiroya.app',
    permissions: [
      'RECEIVE_BOOT_COMPLETED',
      'VIBRATE',
      'WAKE_LOCK',
      'USE_FULL_SCREEN_INTENT',
      'SCHEDULE_EXACT_ALARM',
      'USE_EXACT_ALARM',
      'POST_NOTIFICATIONS',
    ],
  },
  web: {
    favicon: './assets/images/okiroya-icon.png',
  },
  // 許可ダイアログの説明文の英語版(requirements.md 8・Problem 66-1)。日本語は ios.infoPlist の値をそのまま使う
  locales: {
    en: './languages/en.json',
  },
  plugins: [
    'expo-localization',
    'expo-web-browser',
    // 生体認証は未使用のため NSFaceIDUsageDescription を付与しない（App Store審査 Problem 47）
    ['expo-secure-store', { faceIDPermission: false }],
    // マイク/録音は未使用（アラーム音の再生のみ）のため NSMicrophoneUsageDescription を付与しない（Problem 47）
    ['expo-audio', { microphonePermission: false }],
    // スクワット検知で加速度センサーを使用。NSMotionUsageDescription に具体的な目的を明記（Problem 47）
    [
      'expo-sensors',
      {
        motionPermission:
          'アラーム停止のためのスクワット運動を検知するために、モーションセンサー（加速度センサー）を使用します。例: アラーム鳴動中に体の上下動を計測し、規定回数のスクワット完了を判定してアラームを止めます。',
      },
    ],
    '@react-native-firebase/app',
    '@react-native-firebase/messaging',
    [
      '@react-native-google-signin/google-signin',
      {
        iosUrlScheme: 'com.googleusercontent.apps.385341847803-kj8ofskj97uaer269k1kfq4tn88ngf8r',
      },
    ],
    [
      '@kingstinct/react-native-healthkit',
      {
        NSHealthShareUsageDescription:
          'スクワット運動の履歴を表示するために、ヘルスケアデータへのアクセスを許可してください。',
        NSHealthUpdateUsageDescription:
          'スクワット運動をワークアウトとして記録するために、ヘルスケアデータへの書き込みを許可してください。',
        background: false,
      },
    ],
    './plugins/withAlarmSound',
    './plugins/withPrivacyInfo',
    './plugins/withSceneLifecycle',
    './plugins/withPodfileModularHeaders',
    './plugins/withPodfileDeploymentTarget',
    [
      'expo-build-properties',
      {
        ios: {
          deploymentTarget: '17.0',
        },
      },
    ],
  ],
  extra: {
    eas: {
      projectId: 'baa23eed-1153-482c-b0c3-6775b7b15d94',
    },
    firebase: {
      apiKey: process.env.FIREBASE_API_KEY,
      authDomain: process.env.FIREBASE_AUTH_DOMAIN,
      projectId: process.env.FIREBASE_PROJECT_ID,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.FIREBASE_APP_ID,
    },
    x: {
      clientId: process.env.X_CLIENT_ID,
    },
  },
});
