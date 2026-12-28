import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.includes("/approvals/reviewer-feedback-validation.ts") && specifier.startsWith("./")) return nextResolve(specifier + ".ts", context);
  return nextResolve(specifier, context);
} });
const { validatedFeedbackFiles, feedbackFingerprint, stageFeedbackAssets } = await import("../src/app/dashboard/approvals/reviewer-feedback-validation.ts");
const { audioByteRange } = await import("../src/app/dashboard/approvals/reviewer-feedback-range.ts");
const { feedbackMaxBytes } = await import("../src/app/dashboard/approvals/reviewer-feedback-contract.ts");
const textFile = () => new File(["Reviewer evidence"],"evidence.txt",{type:"text/plain"});
const file = (name, bytes, type = "") => new File([bytes],name,{type});
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");

test("reviewer evidence preserves document MIME and rejects unsupported files/limits", async () => {
  const accepted = await validatedFeedbackFiles([textFile(),file("evidence.pdf","%PDF-1.7\nFixture\n%%EOF\n","application/octet-stream")]);
  assert.deepEqual(accepted.map(v=>v.file.type), ["text/plain","application/pdf"]);
  assert.equal(await validatedFeedbackFiles([file("example.svg","<svg/>","image/svg+xml")]),null);
  assert.equal(await validatedFeedbackFiles([file("evil.pdf","not a PDF","application/pdf")]),null);
  assert.equal(await validatedFeedbackFiles([file("evil.webm","not audio","audio/webm")]),null);
  assert.equal(await validatedFeedbackFiles([file("fake.m4a","not audio","audio/mp4")]),null);
  assert.equal(await validatedFeedbackFiles([file("../unsafe.txt","bad path","text/plain")]),null);
  assert.equal(await validatedFeedbackFiles([file("empty.txt","","text/plain")]),null);
  assert.equal(await validatedFeedbackFiles([file("large.txt",new Uint8Array(feedbackMaxBytes+1),"text/plain")]),null);
  assert.equal(await validatedFeedbackFiles(Array.from({length:6},textFile)),null);
  assert.deepEqual(await validatedFeedbackFiles([]),[]);
});

test("feedback fingerprints are byte-stable, path staging attempts independent", async () => {
  const first = await validatedFeedbackFiles([textFile()]);
  const next = await validatedFeedbackFiles([textFile()]);
  assert.equal(feedbackFingerprint("approved","",first),feedbackFingerprint("approved","",next));
  assert.notEqual(feedbackFingerprint("approved","",first),feedbackFingerprint("rejected","",next));
  assert.notEqual(feedbackFingerprint("rejected","A",first),feedbackFingerprint("rejected","B",next));
  const a=stageFeedbackAssets("request","reviewer",first)[0].metadata;
  const b=stageFeedbackAssets("request","reviewer",next)[0].metadata;
  assert.notEqual(a.path,b.path);
  assert.equal(a.sha256,b.sha256);
  assert.ok(a.path.startsWith("request/reviewer/"));
});

test("auth-scoped playback supports bounded byte ranges", () => {
  assert.deepEqual(audioByteRange("bytes=0-1",100),{start:0,end:1});
  assert.deepEqual(audioByteRange("bytes=10-",100),{start:10,end:99});
  assert.deepEqual(audioByteRange("bytes=-10",100),{start:90,end:99});
  assert.deepEqual(audioByteRange("bytes=10-1000",100),{start:10,end:99});
  for (const range of ["bytes=100-","bytes=10-2","bytes=-0","bytes=-","bytes=0-1,3-4","bytes=9999999999999999999999-"]) assert.equal(audioByteRange(range,100),null);
});

test("real recorded media codecs are accepted; truncated and mislabeled media rejected", {skip: spawnSync("ffmpeg",["-version"]).status!==0 && "ffmpeg not installed"}, async () => {
  const temp=mkdtempSync(join(tmpdir(),"approval-reviewer-test-"));
  try {
    const cases=[
      ["a.webm","audio/webm",["-c:a","libopus"]],
      ["a.ogg","audio/ogg",["-c:a","libopus"]],
      ["a.m4a","audio/mp4",["-c:a","aac"]],
      ["a.mp3","audio/mpeg",["-c:a","libmp3lame"]],
      ["a.wav","audio/wav",["-c:a","pcm_s16le"]],
      ["v.webm","video/webm",["-c:v","libvpx-vp9"]],
      ["v.mp4","video/mp4",["-c:v","libx264","-pix_fmt","yuv420p"]],
    ];
    for(const [name,mime,codec] of cases) {
      const input = mime.startsWith("video/") ? "color=black:size=160x120:rate=5" : "anullsrc=r=48000:cl=mono";
      const path=join(temp,name);
      const r=spawnSync("ffmpeg",["-loglevel","error","-f","lavfi","-i",input,"-t","1",...codec,path],{encoding:"utf8"});
      assert.equal(r.status,0,r.stderr);
      const bytes=readFileSync(path);
      const accepted=await validatedFeedbackFiles([file(name,bytes,mime)]);
      assert.ok(accepted,name);
      assert.equal(accepted[0].file.type,mime);
      assert.equal(await validatedFeedbackFiles([file(name,bytes.subarray(0,16),mime)]),null,name+" truncated");
      if (mime.startsWith("video/")) assert.equal(await validatedFeedbackFiles([file(name,bytes,"audio/"+mime.slice(6))]),null,name+" mislabeled audio");
    }
  } finally {rmSync(temp,{recursive:true,force:true});}
});

test("decision UI includes optional files, recording, retained retry and HOD-authorized API", () => {
  const ui=read("../src/app/dashboard/approvals/review-actions.tsx");
  const route=read("../src/app/dashboard/approvals/feedback/api/route.ts");
  const details=read("../src/app/dashboard/approvals/approval-detail.tsx");
  const download=read("../src/app/dashboard/approvals/feedback/[id]/route.ts");
  assert.match(ui,/MediaRecorder/);
  assert.match(ui,/Private reviewer feedback \(optional\)/);
  assert.match(ui,/recordingTypes\.find/);
  assert.match(ui,/retry\.current \?\?= crypto\.randomUUID/);
  assert.match(ui,/disabled=\{locked\}/);
  assert.match(route,/await requireHodDashboardAccess\(\)/);
  assert.match(route,/client\.rpc\("approval_can_decide"/);
  assert.ok(route.indexOf("validatedFeedbackFiles(entries")<route.indexOf("bucket.upload"));
  assert.ok(route.indexOf("bucket.upload")<route.indexOf('client.rpc("decide_approval_with_feedback"'));
  assert.match(route,/staged objects retained/);
  assert.match(details,/Reviewer feedback/);
  assert.match(details,/Play \$\{asset\.name\}/);
  assert.match(download,/await requireOverviewAccess\(\)/);
  assert.match(download,/client\.storage\.from\(feedbackBucket\)/);
  assert.match(download,/private, no-store/);
});
