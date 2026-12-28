"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { feedbackAccept, feedbackMaxBytes, feedbackMaxFiles, feedbackMaxRecordingMs, recordingExtension, recordingTypes } from "./reviewer-feedback-contract";
import styles from "./reviewer-feedback.module.css";

const options = [
  ["approved", "Approve"],
  ["changes_requested", "Request changes"],
  ["rejected", "Reject"],
] as const;

type Decision = typeof options[number][0];
type DraftFile = { id: string; file: File; preview?: string; video?: boolean };

function timeLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function ReviewActions({ id, canDecide }: { id: string; canDecide: boolean }) {
  const router = useRouter();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [recording, setRecording] = useState(false);
  const [asking, setAsking] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const retry = useRef<string | null>(null);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    mounted.current = true;
    const previews = urls.current;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current); clearInterval(ticker.current);
      if (recorder.current) recorder.current.onstop = null;
      if (recorder.current?.state === "recording") recorder.current.stop();
      streamRef.current?.getTracks().forEach(track => track.stop());
      previews.forEach(url => URL.revokeObjectURL(url));
      previews.clear();
    };
  }, []);

  function stopRecording() {
    clearTimeout(timer.current); clearInterval(ticker.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  function removeFile(file: DraftFile) {
    if (file.preview) { URL.revokeObjectURL(file.preview); urls.current.delete(file.preview); }
    setFiles(current => current.filter(item => item.id !== file.id));
    setMessage(null);
  }

  function addFiles(incoming: File[]) {
    if (!incoming.length) return;
    if (files.length + incoming.length > feedbackMaxFiles || [...files.map(item => item.file), ...incoming].reduce((sum, file) => sum + file.size, 0) > feedbackMaxBytes || incoming.some(file => !file.size)) {
      setMessage("Choose up to five non-empty files within 3.5 MB total."); return;
    }
    const additions = incoming.map(file => {
      const video = file.type.startsWith("video/") || (!file.type && /\.mp4$/i.test(file.name));
      const audio = file.type.startsWith("audio/") || /\.(m4a|mp3|wav|oga|ogg|webm)$/i.test(file.name);
      const preview = audio || video ? URL.createObjectURL(file) : undefined;
      if (preview) urls.current.add(preview);
      return { id: crypto.randomUUID(), file, preview, video };
    });
    setFiles(current => [...current, ...additions]);
    setMessage(null);
  }

  async function record() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMessage("Microphone recording is unavailable here. Attach an existing audio file instead."); return;
    }
    const mime = recordingTypes.find(type => MediaRecorder.isTypeSupported(type));
    if (!mime) { setMessage("Your browser does not support voice recording. Attach an audio file instead."); return; }
    setAsking(true); setMessage(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { media.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = media;
      const active = new MediaRecorder(media, { mimeType: mime, audioBitsPerSecond: 48_000 });
      recorder.current = active;
      const chunks: Blob[] = [];
      const start = performance.now();
      active.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      active.onstop = () => {
        clearTimeout(timer.current); clearInterval(ticker.current);
        media.getTracks().forEach(track => track.stop());
        if (!mounted.current) return;
        setRecording(false);
        const actualMime = active.mimeType || mime;
        const clip = new File(chunks, `voice-note-${Date.now()}.${recordingExtension(actualMime)}`, { type: actualMime });
        addFiles([clip]);
      };
      active.onerror = () => {
        active.onstop = null;
        stopRecording(); media.getTracks().forEach(track => track.stop());
        if (mounted.current) { setRecording(false); setMessage("Recording failed. Please try again."); }
      };
      active.start(); setElapsed(0); setRecording(true);
      ticker.current = setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 250);
      timer.current = setTimeout(stopRecording, feedbackMaxRecordingMs);
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (mounted.current) setMessage("Microphone access failed. Check permission or attach an existing recording.");
    } finally {
      if (mounted.current) setAsking(false);
    }
  }

  function cancel() {
    files.forEach(file => { if (file.preview) { URL.revokeObjectURL(file.preview); urls.current.delete(file.preview); } });
    setFiles([]); setNote(""); setDecision(null); setMessage(null); retry.current = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || inFlight.current || asking || recording) return;
    if (decision === "changes_requested" && !note.trim() && !files.some(file => Boolean(file.preview))) { setMessage("Explain the changes in writing or attach a voice or video recording."); return; }
    const form = new FormData();
    retry.current ??= crypto.randomUUID();
    form.set("id", id); form.set("submissionId", retry.current);
    form.set("decision", decision); form.set("note", note.trim());
    files.forEach(({ file }) => form.append("files", file, file.name));
    inFlight.current = true; setPending(true); setMessage(null);
    try {
      const response = await fetch("/dashboard/approvals/feedback/api", { method: "POST", body: form });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        setMessage(typeof result?.error === "string" ? result.error : "The decision could not be confirmed. Your draft is unchanged; retry safely.");
        return;
      }
      setSaved(true);
      setMessage("Decision saved.");
      router.refresh();
    } catch {
      setMessage("The save result could not be confirmed. Your text and files are still here; retry safely.");
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  const locked = pending || saved || asking || recording;
  return (
    <div className="eba-approvals__review">
      {message && <p role="status" aria-live="polite">{message}</p>}
      {canDecide && !saved && (decision ? (
        <form onSubmit={submit} className="eba-approvals__confirmation">
          <strong>{options.find(([key]) => key === decision)?.[1]} this request?</strong>
          {decision !== "approved" && (
            <label>
              {decision === "rejected" ? "Reason (optional)" : "What should the sender revise? (Write here or attach a recording.)"}
              <textarea name="note" maxLength={2000} required={decision === "changes_requested" && !files.some(file => Boolean(file.preview))} rows={3} value={note} onChange={event => setNote(event.target.value)} disabled={locked} />
            </label>
          )}
          <fieldset className={styles.editor} disabled={pending || saved}>
            <legend>Private reviewer feedback (optional)</legend>
            <p>Record a voice note or attach supporting files to your decision. Only people allowed to view this request can see them.</p>
            <div className={styles.controls}>
              {recording ? <button type="button" onClick={stopRecording}>Stop recording · {timeLabel(elapsed)}</button>
                : <button type="button" onClick={record} disabled={asking || files.length >= feedbackMaxFiles}>{asking ? "Waiting for microphone…" : "Record voice note"}</button>}
              <label className={styles.picker}>Attach files or existing recordings
                <input type="file" multiple accept={feedbackAccept} disabled={locked || files.length >= feedbackMaxFiles} onChange={event => {
                  addFiles(Array.from(event.target.files ?? [])); event.target.value = "";
                }} />
              </label>
            </div>
            <small>Voice notes up to 2 minutes; up to 5 files, 3.5 MB total.</small>
            {files.length > 0 && <ul className={styles.assets} aria-label="Selected reviewer feedback">
              {files.map(file => <li key={file.id}>
                <span>{file.file.name}</span>
                {file.preview && (file.video ? <video className={styles.audio} src={file.preview} controls preload="metadata" aria-label={`Preview ${file.file.name}`} /> : <audio className={styles.audio} src={file.preview} controls preload="metadata" aria-label={`Preview ${file.file.name}`} />)}
                <button type="button" onClick={() => removeFile(file)} disabled={locked} aria-label={`Remove ${file.file.name}`}>Remove</button>
              </li>)}
            </ul>}
          </fieldset>
          <div className="eba-approvals__actions">
            <button type="submit" data-action={decision} disabled={locked}>{pending ? "Saving…" : "Confirm decision"}</button>
            <button type="button" onClick={cancel} disabled={locked}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="eba-approvals__actions">
          {options.map(([key, label]) => (
            <button type="button" key={key} data-action={key} onClick={() => setDecision(key)}>{label}</button>
          ))}
        </div>
      ))}
    </div>
  );
}
