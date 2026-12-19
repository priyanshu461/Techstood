import { Platform } from 'react-native';

export interface RecordedStageResult {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
}

interface ActiveTrackContainer {
  trackPublications?: Map<
    string,
    {
      kind?: string;
      track?: {
        mediaStreamTrack?: MediaStreamTrack;
      };
    }
  >;
}

/**
 * Lightweight browser / Electron Desktop stage recorder for teachers running LiveKit live classes.
 * Combines the host's published LiveKit video + audio MediaStreamTracks using standard Web MediaRecorder
 * so ended live sessions become immediately watchable as recorded lectures.
 */
export class WebStageRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private mimeType = 'video/webm';

  isSupported(): boolean {
    return (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaStream !== 'undefined'
    );
  }

  startFromParticipant(participant: unknown): boolean {
    if (!this.isSupported() || this.recorder) return false;
    const lp = participant as ActiveTrackContainer | null;
    if (!lp?.trackPublications) return false;

    const tracks: MediaStreamTrack[] = [];
    for (const pub of lp.trackPublications.values()) {
      const mediaTrack = pub?.track?.mediaStreamTrack;
      if (mediaTrack && mediaTrack.readyState === 'live') {
        tracks.push(mediaTrack);
      }
    }

    if (tracks.length === 0) return false;

    try {
      const stream = new MediaStream(tracks);
      const preferredTypes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const chosenType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

      this.chunks = [];
      this.mimeType = chosenType || 'video/webm';
      const mr = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      mr.start(2000);
      this.startedAt = Date.now();
      this.recorder = mr;
      return true;
    } catch {
      this.recorder = null;
      this.chunks = [];
      return false;
    }
  }

  isRecording(): boolean {
    return Boolean(this.recorder && this.recorder.state === 'recording');
  }

  async stop(): Promise<RecordedStageResult | null> {
    const mr = this.recorder;
    if (!mr) return null;

    const durationSeconds = Math.max(
      1,
      Math.round((Date.now() - this.startedAt) / 1000),
    );

    return await new Promise<RecordedStageResult | null>((resolve) => {
      const finalize = () => {
        this.recorder = null;
        if (this.chunks.length === 0) {
          resolve(null);
          return;
        }
        const blob = new Blob(this.chunks, { type: this.mimeType });
        this.chunks = [];
        if (blob.size < 2048) {
          resolve(null);
          return;
        }
        resolve({ blob, mimeType: this.mimeType, durationSeconds });
      };

      if (mr.state === 'inactive') {
        finalize();
        return;
      }

      mr.onstop = finalize;
      mr.onerror = finalize;
      try {
        mr.stop();
      } catch {
        finalize();
      }
    });
  }
}

/**
 * Triggers a local file download on Web / Electron Desktop so the teacher's
 * recorded class is always saved safely on their device first before/alongside uploading.
 */
export const downloadRecordedBlobLocally = (
  blob: Blob,
  fileName: string,
): boolean => {
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return false;
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
};
