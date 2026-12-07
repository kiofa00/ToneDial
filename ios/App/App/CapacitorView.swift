import SwiftUI
import UIKit
import AVFoundation
import MediaPlayer
import AuthenticationServices
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        ToneDialBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

public class ToneDialBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(ToneDialNativePlugin())
    }
}

@objc(ToneDialNativePlugin)
public class ToneDialNativePlugin: CAPInstancePlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "ToneDialNativePlugin"
    public let jsName = "ToneDialNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startOAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateNowPlaying", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadOfflineFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteOfflineFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listOfflineFiles", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearOfflineFiles", returnType: CAPPluginReturnPromise)
    ]

    private var player: AVPlayer?
    private var timeObserver: Any?
    private var statusObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var failObserver: NSObjectProtocol?
    private var interruptionObserver: NSObjectProtocol?
    private var authSession: ASWebAuthenticationSession?
    private var remoteConfigured = false

    private var currentTitle: String = "ToneDial"
    private var currentArtist: String = ""
    private var currentAlbum: String = ""
    private var currentArtwork: MPMediaItemArtwork?
    private var desiredRate: Float = 1.0
    private var desiredVolume: Float = 0.85

    private func offlineRootDir() -> URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dir = docs.appendingPathComponent("tonedial_offline_mp3", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func safeRelativeTarget(_ relativePath: String) -> URL? {
        let clean = relativePath
            .replacingOccurrences(of: "\\", with: "/")
            .split(separator: "/")
            .filter { !$0.isEmpty && $0 != "." && $0 != ".." }
            .joined(separator: "/")
        guard !clean.isEmpty else { return nil }
        return offlineRootDir().appendingPathComponent(clean)
    }

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            // Keep running even if session activation logs an error in simulator
        }
        setupRemoteCommandsIfNeeded()
        if interruptionObserver == nil {
            interruptionObserver = NotificationCenter.default.addObserver(
                forName: AVAudioSession.interruptionNotification,
                object: session,
                queue: .main
            ) { [weak self] notif in
                guard let self = self,
                      let info = notif.userInfo,
                      let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
                      let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
                if type == .began {
                    self.notifyListeners("playbackState", data: ["isPlaying": false])
                } else if type == .ended {
                    let optVal = info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
                    let opts = AVAudioSession.InterruptionOptions(rawValue: optVal)
                    if opts.contains(.shouldResume) {
                        self.player?.play()
                        self.player?.rate = self.desiredRate
                        self.notifyListeners("playbackState", data: ["isPlaying": true])
                    }
                }
            }
        }
    }

    private func setupRemoteCommandsIfNeeded() {
        if remoteConfigured { return }
        remoteConfigured = true

        DispatchQueue.main.async {
            UIApplication.shared.beginReceivingRemoteControlEvents()
            let center = MPRemoteCommandCenter.shared()

            center.playCommand.isEnabled = true
            center.playCommand.addTarget { [weak self] _ in
                self?.notifyListeners("remoteCommand", data: ["command": "play"])
                return .success
            }

            center.pauseCommand.isEnabled = true
            center.pauseCommand.addTarget { [weak self] _ in
                self?.notifyListeners("remoteCommand", data: ["command": "pause"])
                return .success
            }

            center.togglePlayPauseCommand.isEnabled = true
            center.togglePlayPauseCommand.addTarget { [weak self] _ in
                self?.notifyListeners("remoteCommand", data: ["command": "toggle"])
                return .success
            }

            center.nextTrackCommand.isEnabled = true
            center.nextTrackCommand.addTarget { [weak self] _ in
                self?.notifyListeners("remoteCommand", data: ["command": "next"])
                return .success
            }

            center.previousTrackCommand.isEnabled = true
            center.previousTrackCommand.addTarget { [weak self] _ in
                self?.notifyListeners("remoteCommand", data: ["command": "prev"])
                return .success
            }

            center.changePlaybackPositionCommand.isEnabled = true
            center.changePlaybackPositionCommand.addTarget { [weak self] event in
                if let posEvent = event as? MPChangePlaybackPositionCommandEvent {
                    self?.notifyListeners("remoteCommand", data: [
                        "command": "seek",
                        "time": posEvent.positionTime
                    ])
                    return .success
                }
                return .commandFailed
            }
        }
    }

    private func refreshNowPlaying(timeOverride: Double? = nil, durationOverride: Double? = nil) {
        let elapsed = timeOverride ?? (player.map { CMTimeGetSeconds($0.currentTime()) } ?? 0)
        let itemDur = durationOverride ?? (player?.currentItem.map { CMTimeGetSeconds($0.duration) } ?? 0)
        let safeElapsed = elapsed.isFinite && elapsed >= 0 ? elapsed : 0
        let safeDur = itemDur.isFinite && itemDur > 0 ? itemDur : 0
        let isPlaying = (player?.rate ?? 0) > 0.01

        var info: [String: Any] = [
            MPMediaItemPropertyTitle: currentTitle,
            MPMediaItemPropertyArtist: currentArtist,
            MPMediaItemPropertyAlbumTitle: currentAlbum,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: safeElapsed,
            MPMediaItemPropertyPlaybackDuration: safeDur,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? Double(desiredRate) : 0.0
        ]
        if let art = currentArtwork {
            info[MPMediaItemPropertyArtwork] = art
        }
        DispatchQueue.main.async {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        }
    }

    private func fetchCoverArtwork(coverUrl: String?) {
        currentArtwork = nil
        guard let raw = coverUrl, !raw.isEmpty, let url = URL(string: raw) else {
            refreshNowPlaying()
            return
        }
        if url.isFileURL, let img = UIImage(contentsOfFile: url.path) {
            currentArtwork = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
            refreshNowPlaying()
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let self = self, let data = data, let img = UIImage(data: data) else { return }
            self.currentArtwork = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
            self.refreshNowPlaying()
        }.resume()
    }

    private func cleanupCurrentItemObservers() {
        if let obs = endObserver {
            NotificationCenter.default.removeObserver(obs)
            endObserver = nil
        }
        if let obs = failObserver {
            NotificationCenter.default.removeObserver(obs)
            failObserver = nil
        }
        statusObservation?.invalidate()
        statusObservation = nil
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    @objc func startOAuth(_ call: CAPPluginCall) {
        guard let authUrlStr = call.getString("authUrl"),
              let authUrl = URL(string: authUrlStr) else {
            call.reject("Missing authUrl")
            return
        }
        let scheme = call.getString("callbackScheme") ?? "com.tonedial.mobile"

        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(
                url: authUrl,
                callbackURLScheme: scheme
            ) { [weak self] callbackURL, error in
                self?.authSession = nil
                if let error = error {
                    let nsErr = error as NSError
                    if nsErr.code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
                        call.reject("OAUTH_CANCELLED")
                    } else {
                        call.reject(error.localizedDescription)
                    }
                    return
                }
                guard let url = callbackURL else {
                    call.reject("No callback URL returned")
                    return
                }
                call.resolve(["url": url.absoluteString])
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.authSession = session
            session.start()
        }
    }

    @objc func loadAudio(_ call: CAPPluginCall) {
        let localFile = call.getString("localRelativePath")
        let remoteUrlStr = call.getString("url") ?? ""
        let authHeader = call.getString("authHeader")
        let autoPlay = call.getBool("autoPlay") ?? true
        desiredRate = Float(call.getDouble("rate") ?? 1.0)
        desiredVolume = Float(call.getDouble("volume") ?? 0.85)
        currentTitle = call.getString("title") ?? "ToneDial"
        currentArtist = call.getString("artist") ?? ""
        currentAlbum = call.getString("album") ?? ""

        configureAudioSession()

        let asset: AVURLAsset
        if let rel = localFile,
           let target = safeRelativeTarget(rel),
           FileManager.default.fileExists(atPath: target.path) {
            asset = AVURLAsset(url: target)
        } else if let remoteUrl = URL(string: remoteUrlStr) {
            if let auth = authHeader, !auth.isEmpty {
                asset = AVURLAsset(
                    url: remoteUrl,
                    options: ["AVURLAssetHTTPHeaderFieldsKey": ["Authorization": auth]]
                )
            } else {
                asset = AVURLAsset(url: remoteUrl)
            }
        } else {
            call.reject("Invalid audio source")
            return
        }

        DispatchQueue.main.async {
            self.cleanupCurrentItemObservers()

            let item = AVPlayerItem(asset: asset)
            if self.player == nil {
                let avp = AVPlayer(playerItem: item)
                self.player = avp
                let interval = CMTime(seconds: 0.25, preferredTimescale: 600)
                self.timeObserver = avp.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] cmTime in
                    guard let self = self, let curItem = self.player?.currentItem else { return }
                    let t = CMTimeGetSeconds(cmTime)
                    let d = CMTimeGetSeconds(curItem.duration)
                    let safeT = t.isFinite && t >= 0 ? t : 0
                    let safeD = d.isFinite && d > 0 ? d : 0
                    let playing = (self.player?.rate ?? 0) > 0.01
                    self.notifyListeners("time", data: [
                        "time": safeT,
                        "duration": safeD,
                        "isPlaying": playing
                    ])
                    self.refreshNowPlaying(timeOverride: safeT, durationOverride: safeD)
                }
            } else {
                self.player?.replaceCurrentItem(with: item)
            }

            self.player?.volume = self.desiredVolume
            self.statusObservation = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
                guard let self = self else { return }
                if observed.status == .readyToPlay {
                    let dur = CMTimeGetSeconds(observed.duration)
                    let safeDur = dur.isFinite && dur > 0 ? dur : 0
                    self.notifyListeners("metadata", data: ["duration": safeDur])
                    self.refreshNowPlaying(timeOverride: 0, durationOverride: safeDur)
                } else if observed.status == .failed {
                    self.notifyListeners("error", data: [
                        "message": observed.error?.localizedDescription ?? "Không thể phát tệp âm thanh."
                    ])
                    self.notifyListeners("playbackState", data: ["isPlaying": false])
                }
            }

            self.endObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                self?.notifyListeners("ended", data: [:])
            }

            self.failObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemFailedToPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                self?.notifyListeners("error", data: [
                    "message": "Lỗi kết nối khi phát nhạc từ Google Drive."
                ])
            }

            self.fetchCoverArtwork(coverUrl: call.getString("coverUrl"))

            if autoPlay {
                self.player?.play()
                self.player?.rate = self.desiredRate
                self.notifyListeners("playbackState", data: ["isPlaying": true])
            } else {
                self.player?.pause()
                self.notifyListeners("playbackState", data: ["isPlaying": false])
            }
            call.resolve(["ok": true])
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.configureAudioSession()
            self.player?.play()
            self.player?.rate = self.desiredRate
            self.notifyListeners("playbackState", data: ["isPlaying": true])
            self.refreshNowPlaying()
            call.resolve(["ok": true])
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player?.pause()
            self.notifyListeners("playbackState", data: ["isPlaying": false])
            self.refreshNowPlaying()
            call.resolve(["ok": true])
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let targetSec = max(0, call.getDouble("time") ?? 0)
        DispatchQueue.main.async {
            let cm = CMTime(seconds: targetSec, preferredTimescale: 600)
            self.player?.seek(to: cm, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                self?.refreshNowPlaying(timeOverride: targetSec)
                call.resolve(["ok": true])
            }
        }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        desiredRate = Float(call.getDouble("rate") ?? 1.0)
        DispatchQueue.main.async {
            if (self.player?.rate ?? 0) > 0.01 {
                self.player?.rate = self.desiredRate
            }
            self.refreshNowPlaying()
            call.resolve(["ok": true])
        }
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        desiredVolume = Float(call.getDouble("volume") ?? 0.85)
        DispatchQueue.main.async {
            self.player?.volume = self.desiredVolume
            call.resolve(["ok": true])
        }
    }

    @objc func updateNowPlaying(_ call: CAPPluginCall) {
        if let t = call.getString("title") { currentTitle = t }
        if let a = call.getString("artist") { currentArtist = a }
        if let al = call.getString("album") { currentAlbum = al }
        fetchCoverArtwork(coverUrl: call.getString("coverUrl"))
        call.resolve(["ok": true])
    }

    @objc func downloadOfflineFile(_ call: CAPPluginCall) {
        guard let urlStr = call.getString("url"),
              let url = URL(string: urlStr),
              let rel = call.getString("relativePath"),
              let destUrl = safeRelativeTarget(rel) else {
            call.reject("Invalid download arguments")
            return
        }

        if FileManager.default.fileExists(atPath: destUrl.path) {
            let attrs = try? FileManager.default.attributesOfItem(atPath: destUrl.path)
            let size = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
            if size > 1024 {
                call.resolve(["ok": true, "bytes": size, "cached": true])
                return
            }
        }

        var req = URLRequest(url: url)
        req.timeoutInterval = 120
        if let auth = call.getString("authHeader"), !auth.isEmpty {
            req.setValue(auth, forHTTPHeaderField: "Authorization")
        }

        let task = URLSession.shared.downloadTask(with: req) { tmpUrl, response, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            guard let http = response as? HTTPURLResponse,
                  (200...299).contains(http.statusCode),
                  let tmpUrl = tmpUrl else {
                let code = (response as? HTTPURLResponse)?.statusCode ?? 0
                call.reject("HTTP \(code) khi tải tệp từ Google Drive")
                return
            }
            do {
                let parent = destUrl.deletingLastPathComponent()
                try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
                if FileManager.default.fileExists(atPath: destUrl.path) {
                    try FileManager.default.removeItem(at: destUrl)
                }
                try FileManager.default.moveItem(at: tmpUrl, to: destUrl)
                let attrs = try FileManager.default.attributesOfItem(atPath: destUrl.path)
                let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
                call.resolve(["ok": true, "bytes": size, "cached": false])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
        task.resume()
    }

    @objc func deleteOfflineFile(_ call: CAPPluginCall) {
        guard let rel = call.getString("relativePath"),
              let target = safeRelativeTarget(rel) else {
            call.resolve(["ok": false])
            return
        }
        try? FileManager.default.removeItem(at: target)
        call.resolve(["ok": true])
    }

    @objc func listOfflineFiles(_ call: CAPPluginCall) {
        let root = offlineRootDir()
        var files: [String] = []
        var totalBytes: Int64 = 0
        if let enumerator = FileManager.default.enumerator(
            at: root,
            includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey],
            options: [.skipsHiddenFiles]
        ) {
            let rootPath = root.standardizedFileURL.path
            for case let fileUrl as URL in enumerator {
                let res = try? fileUrl.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
                if res?.isRegularFile == true {
                    let full = fileUrl.standardizedFileURL.path
                    if full.hasPrefix(rootPath + "/") {
                        files.append(String(full.dropFirst(rootPath.count + 1)))
                        totalBytes += Int64(res?.fileSize ?? 0)
                    }
                }
            }
        }
        call.resolve(["files": files, "totalBytes": totalBytes])
    }

    @objc func clearOfflineFiles(_ call: CAPPluginCall) {
        let root = offlineRootDir()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        call.resolve(["ok": true])
    }
}
