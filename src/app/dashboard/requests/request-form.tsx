"use client";

import {useRouter} from "next/navigation";
import {useRef, useState} from "react";
import type {ChangeEvent, FormEvent} from "react";

type Department = {id: string; label: string};

export function EmployeeRequestForm({
  departments,
  onSubmitted,
}: {
  departments: Department[];
  onSubmitted?: () => void;
}) {
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [type, setType] = useState("graphics");
  const [department, setDepartment] = useState("");
  const [reviewers, setReviewers] = useState<{ user_id: string; display_name: string }[]>([]);

  async function updateReviewers(nextDepartment: string) {
    setDepartment(nextDepartment);
    setReviewers([]);
    if (!nextDepartment) return;
    try {
      const response = await fetch(`/dashboard/requests/reviewers?department=${encodeURIComponent(nextDepartment)}`, { cache: "no-store" });
      if (response.ok) setReviewers((await response.json() as { reviewers: { user_id: string; display_name: string }[] }).reviewers);
    } catch { setReviewers([]); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const formElement = event.currentTarget;
    setBusy(true);
    setError("");

    try {
      requestId.current ??= crypto.randomUUID();

      const form = new FormData(formElement);
      form.set("requestId", requestId.current);

      const response = await fetch("/dashboard/requests/api", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });

      const result = await response.json();

      if (!response.ok) {
        throw Error(result.error ?? "Request could not be submitted.");
      }

      formElement.reset();
      setType("graphics");
      setDepartment("");
      requestId.current = null;
      onSubmitted?.();
      router.push("/dashboard/requests?request=" + result.id);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Request could not be submitted. Retry.",
      );
    } finally {
      setBusy(false);
    }
  }

  function changeType(event: ChangeEvent<HTMLSelectElement>) {
    setType(event.target.value);
  }

  return (
    <form className="eba-hod-request" onSubmit={submit}>
      <label>
        Request type
        <select name="requestType" value={type} onChange={changeType}>
          <option value="graphics">Graphics review</option>
          <option value="marketing">Marketing request</option>
          <option value="website">Website review</option>
          <option value="leave">Leave request</option>
          <option value="sick">Sick notice</option>
          <option value="absence">Absence notice</option>
        </select>
      </label>

      <label>
        Department
        <select name="department" required value={department} onChange={event => void updateReviewers(event.target.value)}>
          <option value="" disabled>Select a department</option>
          {departments.map(d => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
      </label>

      {["leave", "sick", "absence"].includes(type) && department && <label>
        Assigned reviewer (optional)
        <select name="assignedReviewerId" defaultValue="">
          <option value="">CEO/Admin review</option>
          {reviewers.map(reviewer => <option key={reviewer.user_id} value={reviewer.user_id}>{reviewer.display_name}</option>)}
        </select>
      </label>}

      <label>
        Title
        <input name="title" maxLength={160} required />
      </label>

      <label>
        Details
        <textarea name="message" maxLength={5000} rows={5} required />
      </label>

      {type === "website" || type === "marketing" ? (
        <label>
          Supporting HTTPS link (optional)
          <input
            name="externalUrl"
            type="url"
            inputMode="url"
            placeholder="https://…"
          />
        </label>
      ) : (
        <input type="hidden" name="externalUrl" value="" />
      )}

      {["leave", "sick", "absence"].includes(type) && (
        <div className="eba-hod-request__dates">
          <label>
            Start date
            <input name="startDate" type="date" required />
          </label>
          <label>
            End date
            <input name="endDate" type="date" required />
          </label>
        </div>
      )}

      {type === "leave" && (
        <p>
          Leave requests require a supporting document. Only you and
          authorized reviewers can access it.
        </p>
      )}

      <label>
        Supporting files
        {type === "leave" && <span> · Required</span>}
        <input
          type="file"
          name="files"
          multiple
          accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        />
      </label>

      {error && <p role="alert">{error}</p>}

      <button
        type="submit"
        disabled={busy || departments.length === 0}
      >
        {busy ? "Submitting…" : "Submit request"}
      </button>
    </form>
  );
}
