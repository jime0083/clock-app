import ActivityKit
import AlarmKit
import AppIntents
import ExpoModulesCore
import SwiftUI

// MARK: - Records

struct ScheduleAlarmOptions: Record {
  /// 省略時は新しい UUID を振る
  @Field var id: String?
  /// 鳴らす日時(UNIX ミリ秒)
  @Field var epochMillis: Double = 0
  @Field var title: String = ""
  /// アプリのメインバンドル内の音ファイル名(例: "alarm.caf")。省略時はシステムの既定音
  @Field var soundName: String?
  /// 「停止」でアプリを開かせるか
  @Field var openAppOnStop: Bool = true
}

/// 本体アラームの予約オプション(requirements.md 3-1)。
/// Schedule.relative(時・分 + 曜日の毎週の繰り返し)で1回予約する
struct ScheduleMainAlarmOptions: Record {
  @Field var hour: Int = 0
  @Field var minute: Int = 0
  /// 0=日曜〜6=土曜(JS の Date.getDay() と同じ)。空配列は毎日
  @Field var weekdays: [Int] = []
  @Field var title: String = ""
  /// アプリのメインバンドル内の音ファイル名(例: "alarm.caf")。省略時はシステムの既定音
  @Field var soundName: String?
}

/// 予備アラーム(30秒おき9件)の予約オプション(requirements.md 3-1)。
/// baseDate を1件目として、intervalSec おきに count 件を Schedule.fixed(1回限り)で予約する
struct ScheduleBackupAlarmsOptions: Record {
  /// 1件目を鳴らす日時(UNIX ミリ秒)
  @Field var baseDate: Double = 0
  @Field var count: Int = 9
  @Field var intervalSec: Int = 30
  @Field var title: String = ""
  /// アプリのメインバンドル内の音ファイル名(例: "alarm.caf")。省略時はシステムの既定音
  @Field var soundName: String?
}

// MARK: - Exceptions

final class AlarmKitUnavailableException: Exception {
  override var reason: String {
    "AlarmKit is available on iOS 26.0 or later"
  }
}

final class InvalidAlarmOptionsException: GenericException<String> {
  override var reason: String {
    "Invalid alarm options: \(param)"
  }
}

final class AlarmScheduleFailedException: GenericException<String> {
  override var reason: String {
    "Failed to schedule alarm: \(param)"
  }
}

// MARK: - 本体・予備の id の保存(UserDefaults)

/// 本体・予備のアラーム id を UserDefaults に持ち、アプリを開き直しても区別して取り消せるようにする(requirements.md 3-1)
enum OkiroyaAlarmIdStore {
  private static let mainKey = "okiroya.alarmkit.mainAlarmId"
  private static let backupKey = "okiroya.alarmkit.backupAlarmIds"
  private static let defaults = UserDefaults.standard

  static var mainId: String? {
    get { defaults.string(forKey: mainKey) }
    set { defaults.set(newValue, forKey: mainKey) }
  }

  static var backupIds: [String] {
    get { (defaults.array(forKey: backupKey) as? [String]) ?? [] }
    set { defaults.set(newValue, forKey: backupKey) }
  }
}

// MARK: - AlarmKit (iOS 26+)

@available(iOS 26.0, *)
struct OkiroyaAlarmMetadata: AlarmMetadata {}

@available(iOS 26.0, *)
enum OkiroyaAlarmScheduler {
  // アプリのテーマカラー(src/constants/colors.ts の primary #3478F6)
  private static let tintColor = Color(red: 0x34 / 255, green: 0x78 / 255, blue: 0xF6 / 255)

  /// 0=日曜〜6=土曜(JS の Date.getDay() と同じ)の全曜日
  static let allWeekdays: [Locale.Weekday] = [
    .sunday, .monday, .tuesday, .wednesday, .thursday, .friday, .saturday,
  ]

  /// JS の曜日表現(0=日曜〜6=土曜)を Locale.Weekday に変換する。範囲外は nil
  static func weekday(for value: Int) -> Locale.Weekday? {
    switch value {
    case 0: return .sunday
    case 1: return .monday
    case 2: return .tuesday
    case 3: return .wednesday
    case 4: return .thursday
    case 5: return .friday
    case 6: return .saturday
    default: return nil
    }
  }

  static func describe(_ state: AlarmManager.AuthorizationState) -> String {
    switch state {
    case .authorized: return "authorized"
    case .denied: return "denied"
    case .notDetermined: return "notDetermined"
    @unknown default: return "notDetermined"
    }
  }

  static func describe(_ state: Alarm.State) -> String {
    switch state {
    case .scheduled: return "scheduled"
    case .countdown: return "countdown"
    case .paused: return "paused"
    case .alerting: return "alerting"
    @unknown default: return "unknown"
    }
  }

  static func schedule(
    id: UUID,
    schedule: Alarm.Schedule,
    title: String,
    soundName: String?,
    openAppOnStop: Bool
  ) async throws {
    let alert: AlarmPresentation.Alert
    if #available(iOS 26.1, *) {
      // 26.1 以降は停止ボタンをシステムが出す(stopButton は廃止)
      alert = AlarmPresentation.Alert(title: LocalizedStringResource(stringLiteral: title))
    } else {
      alert = AlarmPresentation.Alert(
        title: LocalizedStringResource(stringLiteral: title),
        stopButton: AlarmButton(text: "止める", textColor: .white, systemImageName: "stop.circle")
      )
    }

    let attributes = AlarmAttributes<OkiroyaAlarmMetadata>(
      presentation: AlarmPresentation(alert: alert),
      metadata: OkiroyaAlarmMetadata(),
      tintColor: tintColor
    )

    let sound: AlertConfiguration.AlertSound
    if let soundName, !soundName.isEmpty {
      sound = .named(soundName)
    } else {
      sound = .default
    }

    let stopIntent: (any LiveActivityIntent)? =
      openAppOnStop ? OkiroyaAlarmStopIntent(alarmID: id.uuidString) : nil

    let configuration = AlarmManager.AlarmConfiguration<OkiroyaAlarmMetadata>.alarm(
      schedule: schedule,
      attributes: attributes,
      stopIntent: stopIntent,
      sound: sound
    )

    _ = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
  }
}

// MARK: - Module

/// AlarmKit の JS ブリッジ(Problem 56 / Phase 26.18 試作)。
/// iOS 26 未満では isAvailable() が false を返し、それ以外の呼び出しは AlarmKitUnavailableException になる
public class OkiroyaAlarmKitModule: Module {
  private var stopObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("OkiroyaAlarmKit")

    Events("onAlarmStopped")

    OnStartObserving {
      self.stopObserver = NotificationCenter.default.addObserver(
        forName: OkiroyaAlarmStopEventStore.didAppendNotification,
        object: nil,
        queue: .main
      ) { [weak self] notification in
        guard let event = notification.userInfo as? [String: Any] else { return }
        self?.sendEvent("onAlarmStopped", event)
      }
    }

    OnStopObserving {
      if let observer = self.stopObserver {
        NotificationCenter.default.removeObserver(observer)
        self.stopObserver = nil
      }
    }

    Function("isAvailable") { () -> Bool in
      if #available(iOS 26.0, *) {
        return true
      }
      return false
    }

    Function("getAuthorizationState") { () -> String in
      guard #available(iOS 26.0, *) else {
        return "unsupported"
      }
      return OkiroyaAlarmScheduler.describe(AlarmManager.shared.authorizationState)
    }

    AsyncFunction("requestAuthorization") { () async -> String in
      guard #available(iOS 26.0, *) else {
        return "unsupported"
      }
      do {
        let state = try await AlarmManager.shared.requestAuthorization()
        return OkiroyaAlarmScheduler.describe(state)
      } catch {
        return OkiroyaAlarmScheduler.describe(AlarmManager.shared.authorizationState)
      }
    }

    AsyncFunction("scheduleAlarm") { (options: ScheduleAlarmOptions) async throws -> String in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }

      let id: UUID
      if let rawId = options.id {
        guard let parsed = UUID(uuidString: rawId) else {
          throw InvalidAlarmOptionsException("id must be a UUID string")
        }
        id = parsed
      } else {
        id = UUID()
      }

      let date = Date(timeIntervalSince1970: options.epochMillis / 1000)
      guard date > Date() else {
        throw InvalidAlarmOptionsException("epochMillis must be in the future")
      }
      guard !options.title.isEmpty else {
        throw InvalidAlarmOptionsException("title must not be empty")
      }

      do {
        try await OkiroyaAlarmScheduler.schedule(
          id: id,
          schedule: .fixed(date),
          title: options.title,
          soundName: options.soundName,
          openAppOnStop: options.openAppOnStop
        )
      } catch {
        throw AlarmScheduleFailedException(String(describing: error))
      }
      return id.uuidString
    }

    Function("cancelAlarm") { (rawId: String) throws in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }
      guard let id = UUID(uuidString: rawId) else {
        throw InvalidAlarmOptionsException("id must be a UUID string")
      }
      try AlarmManager.shared.cancel(id: id)
    }

    /// 予約中・鳴動中の全アラームを取り消し、取り消した件数を返す
    Function("cancelAllAlarms") { () throws -> Int in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }
      let alarms = try AlarmManager.shared.alarms
      for alarm in alarms {
        try AlarmManager.shared.cancel(id: alarm.id)
      }
      OkiroyaAlarmIdStore.mainId = nil
      OkiroyaAlarmIdStore.backupIds = []
      return alarms.count
    }

    Function("getAlarms") { () throws -> [[String: Any]] in
      guard #available(iOS 26.0, *) else {
        return []
      }
      return try AlarmManager.shared.alarms.map { alarm in
        ["id": alarm.id.uuidString, "state": OkiroyaAlarmScheduler.describe(alarm.state)]
      }
    }

    /// 本体アラームを予約する(requirements.md 3-1)。
    /// 既存の本体があれば先に取り消してから予約し直し、UserDefaults の id を入れ替える
    AsyncFunction("scheduleMainAlarm") { (options: ScheduleMainAlarmOptions) async throws -> String in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }
      guard (0...23).contains(options.hour) else {
        throw InvalidAlarmOptionsException("hour must be 0-23")
      }
      guard (0...59).contains(options.minute) else {
        throw InvalidAlarmOptionsException("minute must be 0-59")
      }
      guard !options.title.isEmpty else {
        throw InvalidAlarmOptionsException("title must not be empty")
      }

      var weekdays: [Locale.Weekday] = []
      for day in options.weekdays {
        guard let weekday = OkiroyaAlarmScheduler.weekday(for: day) else {
          throw InvalidAlarmOptionsException("weekdays must be 0-6 (0 = Sunday)")
        }
        weekdays.append(weekday)
      }
      // 空配列は毎日(settings.alarmDays の決まりと同じ。requirements.md 3-1)
      if weekdays.isEmpty {
        weekdays = OkiroyaAlarmScheduler.allWeekdays
      }

      // 既存の本体があれば先に取り消してから予約し直す(requirements.md 3-1)
      if let existingId = OkiroyaAlarmIdStore.mainId, let existingUUID = UUID(uuidString: existingId) {
        try? AlarmManager.shared.cancel(id: existingUUID)
        OkiroyaAlarmIdStore.mainId = nil
      }

      let id = UUID()
      let time = Alarm.Schedule.Relative.Time(hour: options.hour, minute: options.minute)
      let relative = Alarm.Schedule.Relative(time: time, repeats: .weekly(weekdays))

      do {
        try await OkiroyaAlarmScheduler.schedule(
          id: id,
          schedule: .relative(relative),
          title: options.title,
          soundName: options.soundName,
          openAppOnStop: true
        )
      } catch {
        throw AlarmScheduleFailedException(String(describing: error))
      }
      OkiroyaAlarmIdStore.mainId = id.uuidString
      return id.uuidString
    }

    /// 予備アラーム(30秒おき9件)を予約する(requirements.md 3-1)。
    /// 残りの予備をまず取り消してから、次の回の分を Schedule.fixed で予約し直す
    AsyncFunction("scheduleBackupAlarms") { (options: ScheduleBackupAlarmsOptions) async throws -> [String] in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }
      guard options.count >= 0 else {
        throw InvalidAlarmOptionsException("count must be >= 0")
      }
      guard options.intervalSec > 0 else {
        throw InvalidAlarmOptionsException("intervalSec must be > 0")
      }
      guard !options.title.isEmpty else {
        throw InvalidAlarmOptionsException("title must not be empty")
      }

      // 残りの予備を取り消してから次の回の分を予約し直す(requirements.md 3-1)
      for existingId in OkiroyaAlarmIdStore.backupIds {
        if let existingUUID = UUID(uuidString: existingId) {
          try? AlarmManager.shared.cancel(id: existingUUID)
        }
      }
      OkiroyaAlarmIdStore.backupIds = []

      guard options.count > 0 else {
        return []
      }

      let baseDate = Date(timeIntervalSince1970: options.baseDate / 1000)
      var scheduledIds: [String] = []
      for i in 0..<options.count {
        let fireDate = baseDate.addingTimeInterval(Double(i * options.intervalSec))
        let id = UUID()
        do {
          try await OkiroyaAlarmScheduler.schedule(
            id: id,
            schedule: .fixed(fireDate),
            title: options.title,
            soundName: options.soundName,
            openAppOnStop: true
          )
          scheduledIds.append(id.uuidString)
        } catch {
          // 失敗したら途中まで予約した分も取り消し、予備なしに揃えてから例外を投げる
          for scheduledId in scheduledIds {
            if let scheduledUUID = UUID(uuidString: scheduledId) {
              try? AlarmManager.shared.cancel(id: scheduledUUID)
            }
          }
          OkiroyaAlarmIdStore.backupIds = []
          throw AlarmScheduleFailedException(String(describing: error))
        }
      }
      OkiroyaAlarmIdStore.backupIds = scheduledIds
      return scheduledIds
    }

    /// 予備アラームだけを一括取り消しし、取り消した件数を返す
    Function("cancelBackupAlarms") { () throws -> Int in
      guard #available(iOS 26.0, *) else {
        throw AlarmKitUnavailableException()
      }
      let ids = OkiroyaAlarmIdStore.backupIds
      for existingId in ids {
        if let existingUUID = UUID(uuidString: existingId) {
          try? AlarmManager.shared.cancel(id: existingUUID)
        }
      }
      OkiroyaAlarmIdStore.backupIds = []
      return ids.count
    }

    /// 予約中・鳴動中の全アラームを、本体・予備・その他の区別付きで返す
    Function("listAlarms") { () throws -> [[String: Any]] in
      guard #available(iOS 26.0, *) else {
        return []
      }
      let alarms = try AlarmManager.shared.alarms
      let mainId = OkiroyaAlarmIdStore.mainId
      let backupIds = Set(OkiroyaAlarmIdStore.backupIds)
      return alarms.map { alarm in
        let idString = alarm.id.uuidString
        let kind: String
        if idString == mainId {
          kind = "main"
        } else if backupIds.contains(idString) {
          kind = "backup"
        } else {
          kind = "other"
        }
        return [
          "id": idString,
          "state": OkiroyaAlarmScheduler.describe(alarm.state),
          "kind": kind,
        ]
      }
    }

    /// 「停止」で止められた記録を取り出す(取り出した記録は消える)
    Function("consumeStopEvents") { () -> [[String: Any]] in
      OkiroyaAlarmStopEventStore.consume()
    }
  }
}
