// scop-dictate [locale]
//
// Streams dictation from the default microphone, transcribed on this Mac by
// Apple's SpeechAnalyzer (macOS 26+; the older SFSpeechRecognizer where it isn't
// available). Writes one JSON object per line to stdout: {"type":"ready"},
// {"type":"partial","text":…}, {"type":"final","text":…},
// {"type":"level","value":…} (microphone loudness 0…1, about 25 times a
// second), {"type":"error","message":…}. Closing stdin or SIGTERM stops it; the last
// words arrive as a final before it exits.
// Built by scripts/build-dictate.mjs; Scop's main process runs it (src/main/voice).

import AVFoundation
import Foundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)

func emit(_ fields: [String: String]) {
  guard let data = try? JSONSerialization.data(withJSONObject: fields),
        let line = String(data: data, encoding: .utf8) else { return }
  print(line)
}

/**
 * Reports how loud the microphone is, at most every 40 ms: the RMS of the
 * buffer on a decibel scale from -55 dB (silence) to -10 dB (loud speech).
 * Called on the audio thread only.
 */
final class Meter {
  private var last = Date.distantPast

  func measure(_ buffer: AVAudioPCMBuffer) {
    let now = Date()
    guard now.timeIntervalSince(last) >= 0.04, let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
    last = now
    var sum: Float = 0
    for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }
    let rms = (sum / Float(buffer.frameLength)).squareRoot()
    let decibels = 20 * log10(max(rms, 1e-6))
    let level = min(1, max(0, (decibels + 55) / 45))
    emit(["type": "level", "value": String(format: "%.3f", level)])
  }
}

func fail(_ message: String) -> Never {
  emit(["type": "error", "message": message])
  exit(1)
}

final class Dictation {
  private let recognizer: SFSpeechRecognizer
  private let engine = AVAudioEngine()
  private let meter = Meter()
  private let lock = NSLock()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var stopping = false

  init(recognizer: SFSpeechRecognizer) {
    self.recognizer = recognizer
  }

  func start() {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { fail("No microphone is available.") }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      guard let self else { return }
      self.meter.measure(buffer)
      self.lock.lock()
      let request = self.request
      self.lock.unlock()
      request?.append(buffer)
    }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      fail("The microphone couldn’t start: \(error.localizedDescription)")
    }
    begin()
    emit(["type": "ready"])
  }

  /** One recognition request per utterance; a new one follows each final while listening. */
  private func begin() {
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
    if #available(macOS 13, *) { request.addsPunctuation = true }
    lock.lock()
    self.request = request
    lock.unlock()
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      self?.handle(result, error)
    }
  }

  private func handle(_ result: SFSpeechRecognitionResult?, _ error: Error?) {
    if let result {
      let text = result.bestTranscription.formattedString
      if result.isFinal {
        emit(["type": "final", "text": text])
        if stopping { exit(0) }
        begin()
        return
      }
      emit(["type": "partial", "text": text])
    }
    guard let error else { return }
    if stopping { exit(0) }
    let code = (error as NSError).code
    // 1110: no speech heard, 216/301: request cancelled. Keep listening.
    if [1110, 216, 301].contains(code) { return begin() }
    fail(error.localizedDescription)
  }

  func stop() {
    guard !stopping else { return }
    stopping = true
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    lock.lock()
    let request = self.request
    lock.unlock()
    request?.endAudio()
    // The final result normally arrives within a moment; don't wait on it forever.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { exit(0) }
  }
}

/** Microphone buffers converted to `format`, one converter per session. */
final class Resampler {
  private let converter: AVAudioConverter
  private let format: AVAudioFormat
  private let ratio: Double

  init?(from source: AVAudioFormat, to format: AVAudioFormat) {
    guard let converter = AVAudioConverter(from: source, to: format) else { return nil }
    self.converter = converter
    self.format = format
    ratio = format.sampleRate / source.sampleRate
  }

  func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
    guard let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: converted, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return buffer
    }
    return error == nil && converted.frameLength > 0 ? converted : nil
  }
}

/**
 * Dictation through SpeechAnalyzer: one long-form session, so later words can
 * still correct earlier ones. Volatile results stream in as partials and are
 * replaced until a stretch is finalized, which arrives as a final.
 */
@available(macOS 26, *)
final class Analysis {
  private let engine = AVAudioEngine()
  private let transcriber: SpeechTranscriber
  private let analyzer: SpeechAnalyzer
  private var input: AsyncStream<AnalyzerInput>.Continuation?
  private var results: Task<Void, Never>?
  private var stopping = false

  init(locale: Locale) {
    transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
    analyzer = SpeechAnalyzer(modules: [transcriber])
  }

  func start() async {
    do {
      if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        try await request.downloadAndInstall()
      }
      guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
        fail("Speech recognition isn’t available right now.")
      }
      let mic = engine.inputNode.outputFormat(forBus: 0)
      guard mic.sampleRate > 0, mic.channelCount > 0 else { fail("No microphone is available.") }
      guard let resampler = Resampler(from: mic, to: format) else { fail("The microphone’s format isn’t supported.") }

      let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
      input = continuation
      let transcriber = self.transcriber
      results = Task {
        do {
          for try await result in transcriber.results {
            emit(["type": result.isFinal ? "final" : "partial", "text": String(result.text.characters)])
          }
        } catch {
          if !self.stopping { fail(error.localizedDescription) }
        }
      }
      try await analyzer.start(inputSequence: stream)

      let meter = Meter()
      engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: mic) { buffer, _ in
        meter.measure(buffer)
        if let converted = resampler.convert(buffer) { continuation.yield(AnalyzerInput(buffer: converted)) }
      }
      engine.prepare()
      try engine.start()
      emit(["type": "ready"])
    } catch {
      fail("Dictation couldn’t start: \(error.localizedDescription)")
    }
  }

  func stop() {
    guard !stopping else { return }
    stopping = true
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    input?.finish()
    Task {
      try? await analyzer.finalizeAndFinishThroughEndOfInput()
      await results?.value
      exit(0)
    }
    // The last words normally arrive within a moment; don't wait on them forever.
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { exit(0) }
  }
}

func requestMicrophone(then proceed: @escaping () -> Void) {
  AVCaptureDevice.requestAccess(for: .audio) { granted in
    DispatchQueue.main.async {
      guard granted else {
        fail("Microphone access is off for Tanomu. Turn it on in System Settings › Privacy & Security › Microphone.")
      }
      proceed()
    }
  }
}

func authorize(then proceed: @escaping () -> Void) {
  SFSpeechRecognizer.requestAuthorization { status in
    DispatchQueue.main.async {
      switch status {
      case .authorized: break
      case .denied:
        fail("Speech Recognition is off for Tanomu. Turn it on in System Settings › Privacy & Security › Speech Recognition.")
      case .restricted:
        fail("Speech recognition is restricted on this Mac.")
      default:
        fail("Tanomu wasn’t allowed to use speech recognition.")
      }
      requestMicrophone(then: proceed)
    }
  }
}

/** Stops on SIGTERM/SIGINT or when Scop closes our stdin. */
var signalSources: [DispatchSourceSignal] = []
func stopOnRequest(_ stop: @escaping () -> Void) {
  for sig in [SIGTERM, SIGINT] {
    signal(sig, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
    source.setEventHandler(handler: stop)
    source.resume()
    signalSources.append(source)
  }
  Thread.detachNewThread {
    while readLine() != nil {}
    DispatchQueue.main.async(execute: stop)
  }
}

let requested = CommandLine.arguments.count > 1 ? Locale(identifier: CommandLine.arguments[1]) : Locale.current

/** The older recognizer, for Macs or languages SpeechAnalyzer doesn't cover. */
func startLegacy() {
  guard let recognizer = SFSpeechRecognizer(locale: requested) else {
    fail("Dictation doesn’t support \(requested.identifier).")
  }
  recognizer.queue = OperationQueue.main
  let dictation = Dictation(recognizer: recognizer)
  stopOnRequest { dictation.stop() }
  authorize {
    guard recognizer.isAvailable else { fail("Speech recognition isn’t available right now.") }
    dictation.start()
  }
}

if #available(macOS 26, *) {
  Task { @MainActor in
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested) else { return startLegacy() }
    let analysis = Analysis(locale: locale)
    stopOnRequest { analysis.stop() }
    requestMicrophone { Task { await analysis.start() } }
  }
} else {
  startLegacy()
}

RunLoop.main.run()
