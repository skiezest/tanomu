import type { ScopBridge, VoiceEvent, VoiceStart } from '@shared/bridge'

/** The slice of the Web Speech API that dictation uses (not in TypeScript's DOM lib). */
interface Recognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type RecognitionConstructor = new () => Recognition

const problems: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked for this page. Allow it in the browser’s site settings.',
  'service-not-allowed': 'Speech recognition is turned off in this browser.',
  'audio-capture': 'No microphone was found.',
  network: 'This browser’s speech recognition needs a network connection.',
  'language-not-supported': 'Dictation doesn’t support this language.',
}
/** Errors that just mean the session ended: nothing to tell the user. */
const quiet = new Set(['aborted', 'no-speech'])

/**
 * Microphone loudness for the wave and caret, which the Web Speech API doesn't
 * give: a separate capture read through an AnalyserNode, on the same decibel
 * scale as the desktop helper. Resolves to a stop function; does nothing if the
 * microphone can't be opened.
 */
async function meterMicrophone(report: (level: number) => void): Promise<() => void> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    return () => undefined
  }
  const context = new AudioContext()
  void context.resume()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const value of samples) sum += value * value
    const decibels = 20 * Math.log10(Math.max(Math.sqrt(sum / samples.length), 1e-6))
    report(Math.min(1, Math.max(0, (decibels + 55) / 45)))
  }, 40)
  return () => {
    window.clearInterval(timer)
    stream.getTracks().forEach((track) => track.stop())
    void context.close()
  }
}

/** Dictation in the browser preview, through the Web Speech API where the browser has it. */
export function createWebVoice(): ScopBridge['voice'] {
  const listeners = new Set<(event: VoiceEvent) => void>()
  const emit = (event: VoiceEvent) => listeners.forEach((listener) => listener(event))
  let current: { session: number; recognition: Recognition; stopMeter?: () => void } | undefined
  let nextSession = 1

  const end = () => {
    if (!current) return
    const { session, recognition, stopMeter } = current
    current = undefined
    stopMeter?.()
    recognition.abort()
    emit({ type: 'end', session })
  }

  return {
    start(options) {
      const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
      const Constructor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
      if (!Constructor) return Promise.resolve({ ok: false, problem: 'This browser can’t dictate. Use the Tanomu desktop app.' })
      end()

      const session = nextSession++
      const recognition = new Constructor()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = options?.locale ?? navigator.language
      current = { session, recognition }
      const live = () => current?.recognition === recognition

      return new Promise<VoiceStart>((resolve) => {
        let started = false
        recognition.onstart = () => {
          started = true
          const entry = current
          void meterMicrophone((level) => live() && emit({ type: 'level', session, level })).then((stop) => {
            if (entry && current === entry) entry.stopMeter = stop
            else stop()
          })
          resolve({ ok: true, session })
        }
        recognition.onresult = ({ resultIndex, results }) => {
          if (!live()) return
          let interim = ''
          for (let i = resultIndex; i < results.length; i++) {
            const transcript = results[i][0]?.transcript.trim() ?? ''
            if (results[i].isFinal) emit({ type: 'final', session, text: transcript })
            else interim = `${interim} ${transcript}`.trim()
          }
          if (interim) emit({ type: 'partial', session, text: interim })
        }
        recognition.onerror = ({ error }) => {
          if (quiet.has(error)) return
          const message = problems[error] ?? `Dictation stopped (${error}).`
          if (!started) resolve({ ok: false, problem: message })
          else if (live()) emit({ type: 'error', session, message })
        }
        recognition.onend = () => {
          if (!started) resolve({ ok: false, problem: 'The microphone didn’t start.' })
          if (live()) {
            current?.stopMeter?.()
            current = undefined
            emit({ type: 'end', session })
          }
        }
        try {
          recognition.start()
        } catch (error) {
          current = undefined
          resolve({ ok: false, problem: error instanceof Error ? error.message : String(error) })
        }
      })
    },
    async stop() {
      // stop() (not abort) lets the browser deliver the last words before `end`.
      current?.recognition.stop()
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
