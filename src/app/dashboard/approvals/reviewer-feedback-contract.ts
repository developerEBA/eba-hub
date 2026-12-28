export const feedbackBucket = "approval-review-feedback";
export const feedbackMaxBytes = 3_500_000;
export const feedbackMaxFiles = 5;
export const feedbackMaxRecordingMs = 120_000;
export const recordingTypes = ["audio/webm", "audio/ogg", "audio/mp4"] as const;
export const feedbackAccept = ".png,.jpg,.jpeg,.webp,.pdf,.txt,.doc,.docx,.webm,.ogg,.oga,.m4a,.mp4,.mp3,.wav";
export const feedbackAudioTypes = [...recordingTypes, "audio/mpeg", "audio/wav"] as const;
export const recordingExplanation = "Please listen to the attached reviewer recording for the requested changes.";
export const feedbackVideoTypes = ["video/mp4", "video/webm"] as const;
export type FeedbackAsset = {
  id: string;
  path: string;
  name: string;
  mime: string;
  bytes: number;
  sha256: string;
};

export function isFeedbackAudio(mime: string) {
  return (feedbackAudioTypes as readonly string[]).includes(mime);
}

export function isFeedbackVideo(mime: string) {
  return (feedbackVideoTypes as readonly string[]).includes(mime);
}

export function recordingExtension(mime: string) {
  return mime.startsWith("audio/mp4") ? "m4a" : mime.startsWith("audio/ogg") ? "ogg" : "webm";
}
